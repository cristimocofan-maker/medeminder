import axios from "axios";
import type { DatabaseClient } from "../../../shared/types/database.types";
import {
  GOOGLE_CALENDAR_TIMEZONE,
  GOOGLE_EVENT_TYPE_FINAL,
  GOOGLE_FINAL_EVENT_SUMMARY,
} from "../constants/google-calendar.constants";
import {
  GOOGLE_OAUTH_CONFIG_ENV,
  GOOGLE_OAUTH_DEFAULT_TOKEN_URL,
  GOOGLE_OAUTH_REQUEST_TIMEOUT_MS,
  GOOGLE_OAUTH_TOKEN_URL_ENV,
} from "../constants/google-calendar-oauth.constants";
import { DoctorGoogleCalendarConnectionRepository } from "../repositories/doctor-google-calendar-connection.repository";
import type { GoogleCalendarConnectionRecord } from "../repositories/doctor-google-calendar-connection.repository";
import { AppointmentGoogleSyncRepository } from "../repositories/appointment-google-sync.repository";

/**
 * GCAL-WIRE-1: scrierea programarilor in Google Calendar (calendarul medicului).
 *
 * Reguli:
 *   - evenimentul contine EXCLUSIV date operationale: titlu generic + interval + proprietati
 *     private de corelare; ZERO date de pacient (nume, telefon, email, note);
 *   - sincronizarea este best-effort: o eroare Google NU blocheaza salvarea programarii;
 *   - tokenul de acces se reimprospateaza automat din refresh token (criptat in baza);
 *   - fiecare incercare este inregistrata in appointment_google_sync (fara date de pacient).
 */

export const GOOGLE_CALENDAR_API_BASE_URL_ENV = "GOOGLE_CALENDAR_API_BASE_URL";
export const GOOGLE_CALENDAR_API_DEFAULT_BASE_URL = "https://www.googleapis.com";

export interface GoogleCalendarAppointmentSyncInput {
  appointment_id: number;
  clinic_id: number;
  doctor_id: number;
  start_date_time: string;
  end_date_time: string;
  cancelled: boolean;
}

export interface GoogleCalendarBusyInterval {
  startMs: number;
  endMs: number;
}

/**
 * PROCTOHELP-011: rezultatul citirii intervalelor ocupate, cu stare explicita.
 * - not_connected: medicul nu foloseste Google Calendar (conexiune absenta/inactiva);
 * - ok: calendarul a fost citit si intervalele sunt cele reale;
 * - unavailable: calendarul ESTE conectat, dar nu a putut fi citit -> nu se poate afirma ca e liber.
 */
export interface GoogleCalendarBusyResult {
  status: "ok" | "not_connected" | "unavailable";
  connected: boolean;
  intervals: GoogleCalendarBusyInterval[];
  error: string | null;
}

interface TokenRefreshResult {
  access_token: string;
  expires_at: string | null;
}

const readConfig = (): { clientId: string; clientSecret: string; tokenUrl: string; apiBaseUrl: string } | null => {
  const clientId = (process.env[GOOGLE_OAUTH_CONFIG_ENV.clientId] ?? "").trim();
  const clientSecret = (process.env[GOOGLE_OAUTH_CONFIG_ENV.clientSecret] ?? "").trim();

  if (clientId === "" || clientSecret === "") {
    return null;
  }

  return {
    clientId,
    clientSecret,
    tokenUrl: (process.env[GOOGLE_OAUTH_TOKEN_URL_ENV] ?? "").trim() || GOOGLE_OAUTH_DEFAULT_TOKEN_URL,
    apiBaseUrl: (process.env[GOOGLE_CALENDAR_API_BASE_URL_ENV] ?? "").trim() || GOOGLE_CALENDAR_API_DEFAULT_BASE_URL,
  };
};

const toIso = (value: string): string => {
  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
};

const isExpired = (expiresAt: string | null): boolean => {
  if (expiresAt === null) {
    return true;
  }

  const parsed = new Date(expiresAt).getTime();

  return Number.isNaN(parsed) || parsed - 60_000 <= Date.now();
};

/**
 * MED-GCAL-WARM-001: calendarul se citeste in FUNDAL, nu la cererea agentului.
 *
 * Arhitectura ceruta: agentul vorbeste doar cu backendul; backendul se sincronizeaza cu Google.
 * Asa ca Google nu are voie sa fie in calea unui apel vocal.
 *
 * - o singura citire freeBusy per medic, pentru urmatoarele 15 zile (nu 15 citiri pe cerere);
 * - rezultatul sta in memorie: `fresh` 45 s (se foloseste direct), `stale` pana la 10 min
 *   (se foloseste tot, dar se lanseaza reimprospatarea in fundal - stale-while-revalidate);
 * - un timer reimprospateaza conexiunile active la fiecare 45 s, deci prima cerere din apel
 *   gaseste deja datele calde;
 * - daca un medic are calendarul picat, starea "unavailable" NU se cacheaza (se reincearca).
 */
const BUSY_RANGE_DAYS = 15;
const BUSY_RANGE_FRESH_MS = 45_000;
const BUSY_RANGE_STALE_MS = 10 * 60_000;
// MED-GCAL-WARM-002: sincronizarea principala se face la identificarea medicului (warmDoctor),
// iar o cerere mai veche de 45 s isi reimprospateaza datele in fundal. Timer-ul ramane doar o
// plasa de siguranta pentru medicii fara apeluri: la 5 minute consuma de ~7 ori mai putina cota
// Google decat la 45 s (864 citiri/zi pentru 3 medici, fata de 5760).
const BUSY_RANGE_REFRESH_INTERVAL_MS = 5 * 60_000;

interface BusyRangeEntry {
  at: number;
  untilMs: number;
  result: GoogleCalendarBusyResult;
}

const busyRangeCache = new Map<string, BusyRangeEntry>();
// MED-GCAL-WARM-002: cererile simultane impartasesc ACEEASI citire Google, in loc sa primeasca
// "calendar indisponibil" doar pentru ca o sincronizare este deja in curs.
const busyRangeInFlight = new Map<string, Promise<GoogleCalendarBusyResult>>();
// MED-GCAL-WARM-002: sincronizarea la identificarea medicului nu se repeta mai des de 20 s
// (altfel fiecare tura a agentului ar consuma o citire Google).
const WARM_ON_IDENTIFY_MIN_AGE_MS = 20_000;

const busyRangeKey = (clinicId: number, doctorId: number): string => `${clinicId}:${doctorId}`;

const filterIntervals = (
  intervals: GoogleCalendarBusyInterval[],
  timeMinIso: string,
  timeMaxIso: string,
): GoogleCalendarBusyInterval[] => {
  const min = new Date(timeMinIso).getTime();
  const max = new Date(timeMaxIso).getTime();

  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return intervals;
  }

  return intervals.filter((interval) => interval.endMs > min && interval.startMs < max);
};

const readRange = (key: string): { entry: BusyRangeEntry; fresh: boolean } | null => {
  const entry = busyRangeCache.get(key);

  if (entry === undefined) {
    return null;
  }

  const varsta = Date.now() - entry.at;

  if (varsta > BUSY_RANGE_STALE_MS) {
    busyRangeCache.delete(key);

    return null;
  }

  return { entry, fresh: varsta <= BUSY_RANGE_FRESH_MS };
};

const writeRange = (key: string, untilMs: number, result: GoogleCalendarBusyResult): void => {
  if (result.status === "unavailable") {
    return;
  }

  busyRangeCache.set(key, { at: Date.now(), untilMs, result });
};

const sanitizeError = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    const detail = error.response?.data?.error?.message ?? error.response?.data?.error ?? error.code ?? "HTTP";
    const status = error.response?.status;

    return `GOOGLE_HTTP_${status ?? "?"}: ${String(detail)}`.slice(0, 300);
  }

  return (error instanceof Error ? error.message : "EROARE_NECUNOSCUTA").slice(0, 300);
};

export class GoogleCalendarEventService {
  constructor(
    private readonly databaseClient: DatabaseClient,
    private readonly connectionRepository: DoctorGoogleCalendarConnectionRepository,
    private readonly syncRepository: AppointmentGoogleSyncRepository,
  ) {
    // MED-GCAL-WARM-001: calendarul medicilor conectati se citeste in fundal, ca o cerere de
    // disponibilitate sa nu astepte niciodata Google. Prima incalzire dupa pornire, apoi la 45 s.
    const pornire = setTimeout(() => {
      void this.warmBusyRanges();
    }, 3_000);
    const recurent = setInterval(() => {
      void this.warmBusyRanges();
    }, BUSY_RANGE_REFRESH_INTERVAL_MS);

    pornire.unref?.();
    recurent.unref?.();
  }

  /** Sincronizeaza o programare (creare/actualizare sau stergere daca e anulata). */
  async syncAppointment(input: GoogleCalendarAppointmentSyncInput): Promise<void> {
    const connection = await this.connectionRepository.getConnection(input.clinic_id, input.doctor_id);

    if (connection === null || connection.status !== "active" || connection.refresh_token === null) {
      return;
    }

    const config = readConfig();

    if (config === null) {
      return;
    }

    try {
      const existing = await this.syncRepository.getByAppointmentId(input.appointment_id, input.clinic_id);
      const accessToken = await this.ensureAccessToken(connection, config);
      const calendarId = connection.google_calendar_id || "primary";

      if (input.cancelled) {
        if (existing?.google_event_id) {
          await this.deleteEvent(config, accessToken, calendarId, existing.google_event_id);
        }

        await this.syncRepository.saveState({
          appointment_id: input.appointment_id,
          clinic_id: input.clinic_id,
          doctor_id: input.doctor_id,
          calendar_id: calendarId,
          google_event_id: existing?.google_event_id ?? null,
          sync_state: "DELETED",
          last_error: null,
          last_synced_at: new Date().toISOString(),
        });

        return;
      }

      const payload = this.buildEventPayload(input, await this.resolveLabels(input.appointment_id, input.clinic_id));

      if (existing?.google_event_id) {
        await axios.patch(
          `${config.apiBaseUrl}/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(existing.google_event_id)}`,
          payload,
          {
            headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
            timeout: GOOGLE_OAUTH_REQUEST_TIMEOUT_MS,
          },
        );

        await this.syncRepository.saveState({
          appointment_id: input.appointment_id,
          clinic_id: input.clinic_id,
          doctor_id: input.doctor_id,
          calendar_id: calendarId,
          google_event_id: existing.google_event_id,
          sync_state: "SYNCED",
          last_error: null,
          last_synced_at: new Date().toISOString(),
        });

        return;
      }

      const created = await axios.post(
        `${config.apiBaseUrl}/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?sendUpdates=none`,
        payload,
        {
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          timeout: GOOGLE_OAUTH_REQUEST_TIMEOUT_MS,
        },
      );

      const eventId = typeof created.data?.id === "string" ? created.data.id : null;

      await this.syncRepository.saveState({
        appointment_id: input.appointment_id,
        clinic_id: input.clinic_id,
        doctor_id: input.doctor_id,
        calendar_id: calendarId,
        google_event_id: eventId,
        sync_state: eventId === null ? "FAILED" : "SYNCED",
        last_error: eventId === null ? "GOOGLE_EVENT_ID_MISSING" : null,
        last_synced_at: eventId === null ? null : new Date().toISOString(),
      });
    } catch (error) {
      try {
        await this.syncRepository.saveState({
          appointment_id: input.appointment_id,
          clinic_id: input.clinic_id,
          doctor_id: input.doctor_id,
          calendar_id: connection.google_calendar_id || "primary",
          google_event_id: null,
          sync_state: "FAILED",
          last_error: sanitizeError(error),
          last_synced_at: null,
        });
      } catch {
        // a doua eroare nu trebuie sa ajunga la apelant
      }
    }
  }

  /** Reimprospateaza tokenul de acces daca a expirat si il salveaza criptat. */
  private async ensureAccessToken(
    connection: GoogleCalendarConnectionRecord,
    config: { clientId: string; clientSecret: string; tokenUrl: string },
  ): Promise<string> {
    if (connection.access_token !== null && !isExpired(connection.access_token_expires_at)) {
      return connection.access_token;
    }

    const body = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: String(connection.refresh_token),
      grant_type: "refresh_token",
    }).toString();

    const response = await axios.post(config.tokenUrl, body, {
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      timeout: GOOGLE_OAUTH_REQUEST_TIMEOUT_MS,
    });

    const accessToken = typeof response.data?.access_token === "string" ? response.data.access_token : "";
    const expiresIn = typeof response.data?.expires_in === "number" ? response.data.expires_in : null;

    if (accessToken === "") {
      throw new Error("GOOGLE_REFRESH_WITHOUT_ACCESS_TOKEN");
    }

    const expiresAt = expiresIn === null ? null : new Date(Date.now() + expiresIn * 1000).toISOString();

    await this.connectionRepository.saveConnection({
      clinic_id: connection.clinic_id,
      doctor_id: connection.doctor_id,
      google_account_email: connection.google_account_email,
      google_calendar_id: connection.google_calendar_id,
      granted_scope: connection.granted_scope,
      refresh_token: String(connection.refresh_token),
      access_token: accessToken,
      access_token_expires_at: expiresAt,
    });

    return accessToken;
  }

  private async deleteEvent(
    config: { apiBaseUrl: string },
    accessToken: string,
    calendarId: string,
    eventId: string,
  ): Promise<void> {
    try {
      await axios.delete(
        `${config.apiBaseUrl}/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=none`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: GOOGLE_OAUTH_REQUEST_TIMEOUT_MS,
        },
      );
    } catch (error) {
      // 404/410 = evenimentul nu mai exista; orice altceva este raportat de apelant
      if (!axios.isAxiosError(error) || ![404, 410].includes(error.response?.status ?? 0)) {
        throw error;
      }
    }
  }

  /** Payload: titlu "<clinică>: <pacient>" (decizie de business) + interval + corelare.
   *  Restul datelor de pacient (telefon, email, note, diagnostic) rămân interzise. */
  private buildEventPayload(
    input: GoogleCalendarAppointmentSyncInput,
    labels: { clinic_name: string; patient_name: string } | null,
  ): Record<string, unknown> {
    const summary = labels === null
      ? GOOGLE_FINAL_EVENT_SUMMARY
      : `${labels.clinic_name}: ${labels.patient_name}`;

    return {
      summary,
      description: "",
      start: { dateTime: toIso(input.start_date_time), timeZone: GOOGLE_CALENDAR_TIMEZONE },
      end: { dateTime: toIso(input.end_date_time), timeZone: GOOGLE_CALENDAR_TIMEZONE },
      visibility: "private",
      extendedProperties: {
        private: {
          agentok_appointment_id: String(input.appointment_id),
          agentok_clinic_id: String(input.clinic_id),
          agentok_doctor_id: String(input.doctor_id),
          agentok_event_type: GOOGLE_EVENT_TYPE_FINAL,
        },
      },
    };
  }

  /** Numele clinicii si al pacientului pentru titlul evenimentului (nimic altceva). */
  private async resolveLabels(
    appointmentId: number,
    clinicId: number,
  ): Promise<{ clinic_name: string; patient_name: string } | null> {
    const result = await this.databaseClient.query<{ clinic_name: string; patient_name: string }>(
      `SELECT c.display_name AS clinic_name, p.display_name AS patient_name
         FROM appointments a
         JOIN clinics c ON c.clinic_id = a.clinic_id
         JOIN patients p ON p.patient_id = a.patient_id
        WHERE a.appointment_id = $1 AND a.clinic_id = $2`,
      [appointmentId, clinicId],
    );

    return result.rowCount === 0 ? null : result.rows[0];
  }

  /**
   * Intervalele ocupate din calendarul medicului (evenimente adaugate manual de medic).
   * Fail-open: orice eroare => lista goala (disponibilitatea nu trebuie sa cada).
   */
  /**
   * PROCTOHELP-011: citirea intervalelor ocupate cu stare explicita (sursa de adevar pentru
   * disponibilitate). Fail-open a fost eliminat: o eroare de citire nu mai produce "calendar liber".
   *
   * MED-GCAL-CACHE-001: rezultatul reusit se tine 30 s, ca apelurile repetitive din acelasi apel
   * (calendarul de 15 zile + fiecare verificare de ora) sa nu mai loveasca Google de fiecare data.
   */
  async getBusyIntervalsStatus(
    clinicId: number,
    doctorId: number,
    timeMinIso: string,
    timeMaxIso: string,
    cache?: { getOrLoad<TResult>(key: string, loader: () => Promise<TResult>): Promise<TResult> },
  ): Promise<GoogleCalendarBusyResult> {
    // MED-GCAL-WARM-001: agentul citeste din memoria backendului, nu din Google.
    const cheie = busyRangeKey(clinicId, doctorId);
    const dinMemorie = readRange(cheie);
    const cerutMaxMs = new Date(timeMaxIso).getTime();

    if (dinMemorie !== null && (!Number.isFinite(cerutMaxMs) || cerutMaxMs <= dinMemorie.entry.untilMs)) {
      if (!dinMemorie.fresh) {
        void this.refreshBusyRange(clinicId, doctorId, cache);
      }

      return {
        ...dinMemorie.entry.result,
        intervals: filterIntervals(dinMemorie.entry.result.intervals, timeMinIso, timeMaxIso),
      };
    }

    // Fereastra ceruta iese din intervalul preincalzit: se citeste direct, fara sa stricam cache-ul.
    if (dinMemorie !== null) {
      const direct = await this.computeBusyIntervalsStatus(clinicId, doctorId, timeMinIso, timeMaxIso, cache);

      return { ...direct, intervals: filterIntervals(direct.intervals, timeMinIso, timeMaxIso) };
    }

    const rezultat = await this.refreshBusyRange(clinicId, doctorId, cache);

    return { ...rezultat, intervals: filterIntervals(rezultat.intervals, timeMinIso, timeMaxIso) };
  }

  /**
   * MED-GCAL-WARM-001: o singura citire Google per medic pentru urmatoarele 15 zile.
   * Rezultatul se pastreaza in memorie si se serveste imediat la cererile de disponibilitate.
   *
   * MED-GCAL-WARM-002: daca o sincronizare este deja in curs, cererea se alatura aceleiasi
   * promisiuni. Inainte primea `unavailable` (\"calendar indisponibil\") doar pentru ca citirea
   * era in derulare - adica exact in momentul in care pacientul astepta un raspuns.
   */
  private async refreshBusyRange(
    clinicId: number,
    doctorId: number,
    cache?: { getOrLoad<TResult>(key: string, loader: () => Promise<TResult>): Promise<TResult> },
  ): Promise<GoogleCalendarBusyResult> {
    const cheie = busyRangeKey(clinicId, doctorId);
    const inCurs = busyRangeInFlight.get(cheie);

    if (inCurs !== undefined) {
      return inCurs;
    }

    const promisiune = this.citesteIntervalleSiCacheaza(clinicId, doctorId, cheie, cache);

    busyRangeInFlight.set(cheie, promisiune);

    try {
      return await promisiune;
    } finally {
      busyRangeInFlight.delete(cheie);
    }
  }

  private async citesteIntervalleSiCacheaza(
    clinicId: number,
    doctorId: number,
    cheie: string,
    cache?: { getOrLoad<TResult>(key: string, loader: () => Promise<TResult>): Promise<TResult> },
  ): Promise<GoogleCalendarBusyResult> {
    const timeMinIso = new Date(Date.now() - 60 * 60_000).toISOString();
    const untilMs = Date.now() + BUSY_RANGE_DAYS * 24 * 60 * 60_000;
    const timeMaxIso = new Date(untilMs).toISOString();
    const rezultat = await this.computeBusyIntervalsStatus(clinicId, doctorId, timeMinIso, timeMaxIso, cache);

    writeRange(cheie, untilMs, rezultat);

    return rezultat;
  }

  /**
   * MED-GCAL-WARM-002: sincronizare in momentul in care backendul a identificat medicul
   * (doctor_id primit sau nume rezolvat). Citirea merge in fundal, deci nu blocheaza raspunsul
   * catre agent, iar urmatoarea verificare de disponibilitate lucreaza pe date proaspete.
   * Se sare peste sincronizare daca datele au sub 20 s (nu irosim cota Google) sau daca o
   * citire este deja in curs.
   */
  warmDoctor(clinicId: number, doctorId: number): void {
    const cheie = busyRangeKey(clinicId, doctorId);
    const dinMemorie = readRange(cheie);

    if (dinMemorie !== null && Date.now() - dinMemorie.entry.at < WARM_ON_IDENTIFY_MIN_AGE_MS) {
      return;
    }

    if (busyRangeInFlight.has(cheie)) {
      return;
    }

    void this.refreshBusyRange(clinicId, doctorId).catch(() => undefined);
  }

  /**
   * MED-GCAL-WARM-001: reimprospateaza in fundal calendarul tuturor medicilor conectati.
   * Se apeleaza la pornire si apoi la fiecare 45 s, ca un apel vocal sa gaseasca datele calde.
   */
  async warmBusyRanges(): Promise<void> {
    let randuri: Array<{ clinic_id: number | string; doctor_id: number | string }> = [];

    try {
      const rezultat = await this.databaseClient.query<{ clinic_id: number | string; doctor_id: number | string }>(
        `SELECT clinic_id, doctor_id
           FROM doctor_google_calendar_connection
          WHERE status = 'active' AND revoked_at IS NULL`,
      );

      randuri = rezultat.rows;
    } catch {
      return;
    }

    for (const rand of randuri) {
      try {
        await this.refreshBusyRange(Number(rand.clinic_id), Number(rand.doctor_id));
      } catch {
        // un medic cu eroare nu blocheaza restul
      }
    }
  }

  private async computeBusyIntervalsStatus(
    clinicId: number,
    doctorId: number,
    timeMinIso: string,
    timeMaxIso: string,
    cache?: { getOrLoad<TResult>(key: string, loader: () => Promise<TResult>): Promise<TResult> },
  ): Promise<GoogleCalendarBusyResult> {
    // PROCTOHELP-010: conexiunea se citeste o singura data pe cerere.
    const connection =
      cache === undefined
        ? await this.connectionRepository.getConnection(clinicId, doctorId)
        : await cache.getOrLoad(`google-connection:${clinicId}:${doctorId}`, () =>
            this.connectionRepository.getConnection(clinicId, doctorId),
          );

    if (connection === null || connection.status !== "active" || connection.refresh_token === null) {
      return { status: "not_connected", connected: false, intervals: [], error: null };
    }

    const config = readConfig();

    if (config === null) {
      // Conectat, dar serverul nu are configuratia OAuth: nu se poate citi nimic.
      return { status: "unavailable", connected: true, intervals: [], error: "GOOGLE_CONFIG_MISSING" };
    }

    try {
      const accessToken = await this.ensureAccessToken(connection, config);
      const calendarId = connection.google_calendar_id || "primary";
      const response = await axios.post(
        `${config.apiBaseUrl}/calendar/v3/freeBusy`,
        { timeMin: timeMinIso, timeMax: timeMaxIso, items: [{ id: calendarId }] },
        {
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          timeout: 3000,
        },
      );
      const busyRaw = (response.data as { calendars?: Record<string, { busy?: unknown; errors?: unknown }> })?.calendars?.[
        calendarId
      ]?.busy;

      // PROCTOHELP-013: Google poate raspunde 200 cu `errors` (ex. calendar sters). Fara lista utila,
      // rezultatul este o eroare de citire, nu un calendar liber.
      const calendarErrors = (response.data as { calendars?: Record<string, { errors?: unknown }> })?.calendars?.[
        calendarId
      ]?.errors;

      if (Array.isArray(calendarErrors) && calendarErrors.length > 0) {
        return {
          status: "unavailable",
          connected: true,
          intervals: [],
          error: `GOOGLE_CALENDAR_ERROR: ${JSON.stringify(calendarErrors).slice(0, 200)}`,
        };
      }

      if (!Array.isArray(busyRaw)) {
        // Fara lista de intervale nu stim ce e ocupat: stare tehnica, nu "liber".
        return { status: "unavailable", connected: true, intervals: [], error: "GOOGLE_RESPONSE_WITHOUT_BUSY" };
      }

      const intervals = busyRaw
        .map((item: { start?: string; end?: string }) => ({
          startMs: new Date(String(item.start)).getTime(),
          endMs: new Date(String(item.end)).getTime(),
        }))
        .filter((item) => Number.isFinite(item.startMs) && Number.isFinite(item.endMs));

      return { status: "ok", connected: true, intervals, error: null };
    } catch (error) {
      const detalii = sanitizeError(error);

      // GCAL-AUTH-002: refresh token expirat/revocat (invalid_grant) => calendarul trebuie
      // RECONECTAT de medic; fara un cod distinct, clinica vede doar "eroare tehnica" la
      // fiecare apel, fara sa stie ce are de facut.
      if (/invalid_grant|invalid_request|unauthorized_client/i.test(detalii)) {
        return {
          status: "unavailable",
          connected: true,
          intervals: [],
          error: `GOOGLE_REAUTH_REQUIRED: ${detalii}`.slice(0, 300),
        };
      }

      return { status: "unavailable", connected: true, intervals: [], error: detalii };
    }
  }

  /** Compatibilitate: doar intervalele. Disponibilitatea foloseste varianta cu stare explicita. */
  async getBusyIntervals(
    clinicId: number,
    doctorId: number,
    timeMinIso: string,
    timeMaxIso: string,
    cache?: { getOrLoad<TResult>(key: string, loader: () => Promise<TResult>): Promise<TResult> },
  ): Promise<GoogleCalendarBusyInterval[]> {
    const result = await this.getBusyIntervalsStatus(clinicId, doctorId, timeMinIso, timeMaxIso, cache);

    return result.intervals;
  }

  /**
   * MED-GCAL-BUSY-001: intervalele ocupate + daca medicul are o conexiune activa.
   * `connected` este true si cand citirea esueaza (fail-open), ca UI-ul sa nu afiseze
   * un avertisment fals de "neconectat".
   */
  async getCalendarBusy(
    clinicId: number,
    doctorId: number,
    timeMinIso: string,
    timeMaxIso: string,
    cache?: { getOrLoad<TResult>(key: string, loader: () => Promise<TResult>): Promise<TResult> },
  ): Promise<{ connected: boolean; intervals: GoogleCalendarBusyInterval[] }> {
    // PROCTOHELP-010: conexiunea se citeste o singura data pe cerere; evenimentele raman per interval.
    const connection =
      cache === undefined
        ? await this.connectionRepository.getConnection(clinicId, doctorId)
        : await cache.getOrLoad(`google-connection:${clinicId}:${doctorId}`, () =>
            this.connectionRepository.getConnection(clinicId, doctorId),
          );

    if (connection === null || connection.status !== "active" || connection.refresh_token === null) {
      return { connected: false, intervals: [] };
    }

    const config = readConfig();

    if (config === null) {
      return { connected: false, intervals: [] };
    }

    try {
      const accessToken = await this.ensureAccessToken(connection, config);
      const calendarId = connection.google_calendar_id || "primary";
      const response = await axios.post(
        `${config.apiBaseUrl}/calendar/v3/freeBusy`,
        { timeMin: timeMinIso, timeMax: timeMaxIso, items: [{ id: calendarId }] },
        {
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          timeout: 3000,
        },
      );
      const busyRaw = response.data?.calendars?.[calendarId]?.busy;

      if (!Array.isArray(busyRaw)) {
        return { connected: true, intervals: [] };
      }

      const intervals = busyRaw
        .map((item: { start?: string; end?: string }) => ({
          startMs: new Date(String(item.start)).getTime(),
          endMs: new Date(String(item.end)).getTime(),
        }))
        .filter((item) => Number.isFinite(item.startMs) && Number.isFinite(item.endMs));

      return { connected: true, intervals };
    } catch {
      return { connected: true, intervals: [] };
    }
  }
}
