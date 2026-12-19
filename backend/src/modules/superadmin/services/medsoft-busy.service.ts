import { decrypt } from "../../../shared/crypto/encryption";
import { buildMedsoftClient } from "../clients/medsoft.client";
import type { ClinicIntegrationsRepository } from "../repositories/clinic-integrations.repository";
import { getLocalParts, localDateTimeToUtc } from "../../appointment-availability/utils/clinic-time.utils";

/**
 * MED-TZ-003: MedSoft trimite orele cu eticheta `+0000`, dar ele sînt ORELE LOCALE ale clinicii
 * (nu UTC). Verificat 19.12.2026 pe `doctorSchedule` pentru dr. Dudu: intervalele libere se
 * termină exact la ora de închidere (20:00) dacă sînt citite ca oră locală, iar citite ca UTC ar
 * însemna „liber” între 20:35 și 22:00 — după închidere. Le transformăm în UTC folosind fusul
 * clinicii, ca restul aplicației să compare mereu momente reale.
 */
const medsoftWallClockToMs = (value: string, timeZone: string): number => {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2}))?/.exec(value.trim());

  if (match === null) {
    return Number.NaN;
  }

  const ora = match[3] === undefined ? match[2] : `${match[2]}:${match[3]}`;
  const ms = localDateTimeToUtc(match[1], ora, timeZone);

  return ms === null ? Number.NaN : ms;
};

export interface MedsoftBusyInterval {
  start_ms: number;
  end_ms: number;
}

interface CacheEntry {
  expires_at: number;
  intervale: MedsoftBusyInterval[] | null;
}

const CACHE_TTL_MS = 5 * 60_000;
/** MED-SLOT-010: timpul maxim de asteptare pentru MedSoft pe calea de disponibilitate. */
const SOFT_TIMEOUT_MS = 2_500;

/** MED-VOICE-AVAIL-005: zilele (YYYY-MM-DD) dintr-un interval, inclusiv capetele. */
const zileDinInterval = (fromIso: string, toIso: string): string[] => {
  const zile: string[] = [];
  let cursor = Date.parse(`${fromIso}T00:00:00Z`);
  const limita = Date.parse(`${toIso}T00:00:00Z`);

  if (!Number.isFinite(cursor) || !Number.isFinite(limita) || limita < cursor) {
    return zile;
  }

  while (cursor <= limita) {
    zile.push(new Date(cursor).toISOString().slice(0, 10));
    cursor += 24 * 60 * 60 * 1000;
  }

  return zile;
};

/**
 * MED-SLOT-004: intervalele OCUPATE din MedSoft, pentru un medic si o zi.
 *
 * MedSoft nu expune lista programarilor, dar expune intervalele LIBERE ale medicului
 * (`doctorSchedule` = orar minus programari). Le intoarcem ca atare; complementul fata de
 * orarul nostru este timpul ocupat si este tratat ca indisponibil.
 *
 * Reguli:
 *  - fara conexiune activa sau fara legatura medicului -> null (nu blocam nimic);
 *  - eroare de retea/API -> null (fail-open: clinica rămâne utilizabila);
 *  - cache 60s, ca apelurile agentului vocal sa rămână rapide.
 */
export class MedsoftBusyService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly integrations: ClinicIntegrationsRepository) {}

  /**
   * MED-INTEG-005: intervalele libere declarate de MedSoft pentru medicul, ziua si LOCATIA cerute.
   * Fiecare locatie are propria conexiune API; daca locatia nu are MedSoft configurat (sau conexiunea
   * nu e activa), rezultatul este `null` -> locatia respectiva nu este blocata de MedSoft.
   */
  async freeIntervals(
    clinicId: number,
    medsoftDoctorId: number,
    dateIso: string,
    locationId: number,
    timeZone: string,
  ): Promise<MedsoftBusyInterval[] | null> {
    const cheie = `${clinicId}:${locationId}:${medsoftDoctorId}:${dateIso}`;
    const acum = Date.now();
    const dinCache = this.cache.get(cheie);

    if (dinCache !== undefined && dinCache.expires_at > acum) {
      return dinCache.intervale;
    }

    const intervale = await this.load(clinicId, locationId, medsoftDoctorId, dateIso, timeZone);
    this.cache.set(cheie, { expires_at: acum + CACHE_TTL_MS, intervale });

    return intervale;
  }

  /**
   * MED-VOICE-AVAIL-005: o SINGURA citire MedSoft pentru tot orizontul verificat.
   *
   * `doctorSchedule` primeste un interval de date (`date`, `dateEnd`), deci o scanare de 15 zile
   * costa un apel, nu 15. Rezultatul se pune in cache-ul pe zi folosit de `freeIntervals`, asa ca
   * restul codului nu se schimba: zilele fara intervale libere primesc lista goala (sunt pline),
   * iar daca apelul esueaza cache-ul NU se umple (fail-open, ca inainte).
   */
  async preloadRange(
    clinicId: number,
    medsoftDoctorId: number,
    fromIso: string,
    toIso: string,
    timezone: string,
  ): Promise<void> {
    const zile = zileDinInterval(fromIso, toIso);

    if (zile.length === 0) {
      return;
    }

    const acum = Date.now();
    const locatii = await this.integrations.listActiveLocations(clinicId, "medsoft");

    await Promise.all(
      locatii.map(async (locationId) => {
        const lipsa = zile.filter((zi) => {
          const dinCache = this.cache.get(`${clinicId}:${locationId}:${medsoftDoctorId}:${zi}`);

          return dinCache === undefined || dinCache.expires_at <= acum;
        });

        // Toate zilele sunt deja in cache: nu mai chemam MedSoft.
        if (lipsa.length === 0) {
          return;
        }

        try {
          const conexiune = await this.integrations.find(clinicId, locationId, "medsoft");

          if (conexiune === null || !conexiune.is_active || conexiune.api_key_encrypted === null) {
            return;
          }

          const apiKey = decrypt(conexiune.api_key_encrypted);

          if (apiKey === "" || (conexiune.client_path ?? "") === "") {
            return;
          }

          const client = buildMedsoftClient({
            base_url: conexiune.base_url,
            client_path: conexiune.client_path,
            api_key: apiKey,
            timeoutMs: SOFT_TIMEOUT_MS,
          });
          const libere = await client.doctorSchedule(medsoftDoctorId, fromIso, toIso);
          const peZi = new Map<string, MedsoftBusyInterval[]>();

          for (const zi of lipsa) {
            peZi.set(zi, []);
          }

          for (const interval of libere) {
            if (!interval.is_available) {
              continue;
            }

            // MED-TZ-003: orele MedSoft sînt orele locale ale clinicii, nu UTC.
            const startMs = medsoftWallClockToMs(interval.start_date_time, timezone);
            const endMs = medsoftWallClockToMs(interval.end_date_time, timezone);

            if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
              continue;
            }

            // MedSoft da orele in UTC; ziua noastra este cea locala a clinicii.
            const local = getLocalParts(startMs, timezone);
            const zi = `${local.year}-${String(local.month).padStart(2, "0")}-${String(local.day).padStart(2, "0")}`;
            const lista = peZi.get(zi);

            if (lista === undefined) {
              continue;
            }

            lista.push({ start_ms: startMs, end_ms: endMs });
          }

          for (const [zi, intervale] of peZi) {
            this.cache.set(`${clinicId}:${locationId}:${medsoftDoctorId}:${zi}`, {
              expires_at: acum + CACHE_TTL_MS,
              intervale,
            });
          }
        } catch {
          // Fail-open: fara MedSoft, fiecare zi isi face singura apelul (ca inainte).
        }
      }),
    );
  }

  private async load(
    clinicId: number,
    locationId: number,
    medsoftDoctorId: number,
    dateIso: string,
    timeZone: string,
  ): Promise<MedsoftBusyInterval[] | null> {
    try {
      const conexiune = await this.integrations.find(clinicId, locationId, "medsoft");

      if (conexiune === null || !conexiune.is_active || conexiune.api_key_encrypted === null) {
        return null;
      }

      const apiKey = decrypt(conexiune.api_key_encrypted);

      if (apiKey === "" || (conexiune.client_path ?? "") === "") {
        return null;
      }

      const client = buildMedsoftClient({
        base_url: conexiune.base_url,
        client_path: conexiune.client_path,
        api_key: apiKey,
        // MED-SLOT-010: nu blocam agenda clinicii daca MedSoft raspunde greu.
        timeoutMs: SOFT_TIMEOUT_MS,
      });
      const libere = await client.doctorSchedule(medsoftDoctorId, dateIso, dateIso);

      return libere
        .filter((interval) => interval.is_available)
        .map((interval) => ({
          // MED-TZ-003: orele MedSoft sînt orele locale ale clinicii, nu UTC.
          start_ms: medsoftWallClockToMs(interval.start_date_time, timeZone),
          end_ms: medsoftWallClockToMs(interval.end_date_time, timeZone),
        }))
        .filter((interval) => Number.isFinite(interval.start_ms) && Number.isFinite(interval.end_ms));
    } catch {
      // Fail-open: o problema la MedSoft nu trebuie sa blocheze agenda clinicii.
      return null;
    }
  }
}
