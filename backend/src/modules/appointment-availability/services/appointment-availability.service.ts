import { AppException } from "../../../shared/exceptions/app.exception";
import {
  daysBetweenLocalDates,
  relativeDayRo,
  spokenDateTimeRo,
  spokenDayRo,
  spokenTimeRo,
} from "../../../shared/text/ro-numbers";
import { DoctorSchedulesRepository } from "../../doctor-schedules/doctor-schedules.repository";
import { scheduleOccursOn } from "../../doctor-schedules/doctor-schedules.recurrence";
import type { DoctorDaysOffService } from "../../doctor-days-off/doctor-days-off.service";
import { DoctorsRepository } from "../../doctors/repositories/doctors.repository";
import { GoogleCalendarEventService } from "../../google-calendar/services/google-calendar-event.service";
import type { NonWorkingDaysService } from "../../non-working-days/non-working-days.service";
import type { MedsoftBusyService } from "../../superadmin/services/medsoft-busy.service";
import { AVAILABILITY_MAX_DAYS_AHEAD, AVAILABILITY_MAX_SLOTS, AVAILABILITY_MIN_LEAD_MINUTES } from "../constants/appointment-availability.constants";
import { AppointmentAvailabilityRepository } from "../repositories/appointment-availability.repository";
import type {
  AvailabilityResult,
  AvailabilityScheduleWindow,
  AvailabilitySlot,
} from "../types/appointment-availability.types";
import {
  getLocalParts,
  isoWeekdayOfDate,
  isValidTimeZone,
  localDateTimeToUtc,
  minutesOfTime,
  timeFromMinutes,
} from "../utils/clinic-time.utils";

export type AvailabilityRefusalReason =
  | "outside_schedule"
  | "duration_mismatch"
  | "occupied"
  | "past"
  | "unknown_doctor"
  // MED-SCHED-NWD-001: ziua e sărbătoare legală / închisă de clinică
  | "non_working_day"
  // MED-SCHED-OFF-001: medicul are zi liberă / concediu
  | "doctor_day_off";

export interface AvailabilityCheckResult {
  available: boolean;
  reason: AvailabilityRefusalReason | null;
}

const overlaps = (startA: number, endA: number, startB: number, endB: number): boolean =>
  startA < endB && endA > startB;

/** MED-TZ-002: etichete rostite de agentul vocal, ca sa nu converteasca el fusul orar. */
const SPOKEN_WEEKDAYS: Record<number, string> = {
  1: "luni",
  2: "marți",
  3: "miercuri",
  4: "joi",
  5: "vineri",
  6: "sâmbătă",
  7: "duminică",
};

const SPOKEN_MONTHS: Record<number, string> = {
  1: "ianuarie",
  2: "februarie",
  3: "martie",
  4: "aprilie",
  5: "mai",
  6: "iunie",
  7: "iulie",
  8: "august",
  9: "septembrie",
  10: "octombrie",
  11: "noiembrie",
  12: "decembrie",
};

/**
 * Sursa unica de calcul a sloturilor disponibile.
 * Rezultatul este o LISTA DE CANDIDATI: autoritatea finala de concurenta rămâne
 * HOLD-ul si bookingul canonic (lock + verificare de conflict).
 */
/**
 * PROCTOHELP-010: memoizare LOCALA, valabila doar cat timp dureaza o singura cerere.
 * Nu este cache persistent si nu este partajat intre cereri sau pacienti.
 */
export class AvailabilityRequestCache {
  private readonly store = new Map<string, Promise<unknown>>();

  /**
   * MED-VOICE-AVAIL-005: citiri valabile pe un INTERVAL de zile, facute o singura data pe
   * cerere (zile libere, zile nelucratoare, ocupare). Sunt chei separate de `store` pentru ca
   * valoarea este folosita doar daca ziua cerută se afla in intervalul citit.
   */
  readonly horizon = new Map<string, AvailabilityHorizonEntry<unknown>>();

  getOrLoad<TResult>(key: string, loader: () => Promise<TResult>): Promise<TResult> {
    const existent = this.store.get(key);

    if (existent !== undefined) {
      return existent as Promise<TResult>;
    }

    const promisiune = loader();
    this.store.set(key, promisiune);
    // O eroare nu se memoreaza: urmatorul apel din aceeasi cerere reincearca.
    promisiune.catch(() => this.store.delete(key));

    return promisiune;
  }
}

/** MED-VOICE-AVAIL-005: o valoare citita pentru intervalul [from, to] (ISO). */
export interface AvailabilityHorizonEntry<TValue> {
  /** Capătul din stânga, ISO (pentru zile: `YYYY-MM-DD`; pentru ocupare: ISO cu ora). */
  from: string;
  to: string;
  value: TValue;
}

export class AppointmentAvailabilityService {
  constructor(
    private readonly availabilityRepository: AppointmentAvailabilityRepository,
    private readonly doctorSchedulesRepository: DoctorSchedulesRepository,
    private readonly doctorsRepository: DoctorsRepository,
    private readonly googleCalendarEventService: GoogleCalendarEventService,
    private readonly medsoftBusyService: MedsoftBusyService,
    // MED-SCHED-NWD-001 / MED-SCHED-OFF-001: zile nelucratoare (sarbatori + inchideri) si zilele
    // libere / de concediu ale medicului.
    private readonly nonWorkingDaysService: NonWorkingDaysService,
    private readonly doctorDaysOffService: DoctorDaysOffService,
  ) {}

  /**
   * MED-SLOT-004: timpul ocupat din MedSoft, exprimat ca intervale in UTC.
   *
   * MedSoft da intervalele LIBERE; ocupat = fereastra de lucru minus ce e liber.
   * Fara conexiune/legatura -> lista goala (comportamentul de dinainte, nimic blocat).
   */
  private async medsoftBusyIntervals(
    clinicId: number,
    doctorId: number,
    date: string,
    timezone: string,
    windows: AvailabilityScheduleWindow[],
    cache: AvailabilityRequestCache | undefined,
  ): Promise<Array<{ startMs: number; endMs: number }>> {
    const cacheCerere = cache ?? new AvailabilityRequestCache();
    const profil = await this.cached(cacheCerere, `doctor-profile:${clinicId}:${doctorId}`, () =>
      this.availabilityRepository.getDoctorProfile(clinicId, doctorId),
    );

    if (profil.medsoft_doctor_id === null) {
      return [];
    }

    const ocupat: Array<{ startMs: number; endMs: number }> = [];

    // MED-INTEG-005: MedSoft se aplica DOAR ferestrelor din locatiile care au conexiune MedSoft
    // configurata (fiecare locatie are propriile date de conectare API). Pentru o locatie fara
    // MedSoft, `freeIntervals` intoarce null si fereastra ramane pe calendarul din aplicatie.
    for (const window of windows) {
      if (window.location_id === null) {
        continue;
      }

      const libere = await this.medsoftBusyService.freeIntervals(
        clinicId,
        profil.medsoft_doctor_id,
        date,
        window.location_id,
        timezone,
      );

      if (libere === null) {
        continue;
      }

      const startMs = localDateTimeToUtc(date, timeFromMinutes(window.start_minutes), timezone);
      const endMs = localDateTimeToUtc(date, timeFromMinutes(window.end_minutes), timezone);

      if (startMs === null || endMs === null || endMs <= startMs) {
        continue;
      }

      // Acoperirea libera din MedSoft, decupata la fereastra noastra.
      const acoperit = libere
        .map((interval) => ({
          startMs: Math.max(interval.start_ms, startMs),
          endMs: Math.min(interval.end_ms, endMs),
        }))
        .filter((interval) => interval.endMs > interval.startMs)
        .sort((left, right) => left.startMs - right.startMs);

      // MED-SLOT-012: ocupat = fereastra noastra MINUS intervalele libere din MedSoft.
      // Include si marginile, pentru ca o zi plina la ei sa apara ca ocupata in agenda.
      let cursor = startMs;

      for (const interval of acoperit) {
        if (interval.startMs > cursor) {
          ocupat.push({ startMs: Math.max(cursor, startMs), endMs: interval.startMs });
        }

        cursor = Math.max(cursor, interval.endMs);
      }

      if (cursor < endMs) {
        ocupat.push({ startMs: Math.max(cursor, startMs), endMs });
      }
    }

    return ocupat;
  }

  async listSlots(
    clinicId: number,
    doctorId: number,
    date: string,
    locationId: number | null = null,
    maxSlots: number = AVAILABILITY_MAX_SLOTS,
    minLeadMinutes: number = AVAILABILITY_MIN_LEAD_MINUTES,
    cache?: AvailabilityRequestCache,
  ): Promise<AvailabilityResult> {
    const doctor = await this.cached(cache, `doctor:${clinicId}:${doctorId}`, () =>
      this.doctorsRepository.getByDoctorIdAndClinicId(doctorId, clinicId),
    );

    if (doctor === null) {
      throw new AppException(404, "FK_NOT_FOUND", "Medicul nu apartine clinicii autentificate.", []);
    }

    const timezone = await this.resolveTimezone(clinicId, cache);
    const weekday = isoWeekdayOfDate(date);

    if (weekday === null) {
      throw new AppException(400, "VALIDATION_ERROR", "Data trebuie sa fie in format YYYY-MM-DD.", []);
    }

    this.ensureDateWithinWindow(date, timezone);

    // MED-SCHED-OFF-001: ziua libera / concediul medicului inchide toata ziua, in toate locatiile.
    const zileLibere = await this.cached(cache, `days-off:${clinicId}:${doctorId}:${date}`, () =>
      this.doctorDaysOffService.listDayDates(clinicId, doctorId, date, date),
    );

    if (zileLibere.has(date)) {
      return {
        clinic_id: clinicId,
        doctor_id: doctorId,
        date,
        timezone,
        weekday,
        duration_minutes: 0,
        location_id: locationId,
        slots: [],
        doctor_day_off: true,
        // MED-VOICE-AVAIL-004: zi liberă ≠ „nu sunt locuri libere”.
        day_state: "doctor_day_off",
        schedule_windows: [],
      };
    }

    // MED-LOC-003: programul se tine pe locatie, deci se filtreaza dupa locatia ceruta.
    const schedules = await this.cached(
      cache,
      `schedules:${clinicId}:${doctorId}:${locationId ?? "-"}`,
      () => this.doctorSchedulesRepository.getByDoctorIdAndClinicId(clinicId, doctorId, locationId ?? undefined),
    );
    // MED-SLOT-001/004: profilul medicului = pasul grilei (SlotDuration) + legatura MedSoft.
    const profilMedic = await this.cached(cache, `doctor-profile:${clinicId}:${doctorId}`, () =>
      this.availabilityRepository.getDoctorProfile(clinicId, doctorId),
    );
    const slotStepMinutes = profilMedic.slot_duration_minutes;
    // MED-SCHED-REC-001: fereastra se ia doar daca programul chiar are loc in ziua cerută
    // (săptămânal / din N în N săptămâni / lunar).
    const windowsProgram = this.buildWindows(schedules, weekday, slotStepMinutes, date);
    // MED-SCHED-NWD-001: zilele nelucratoare scot fereastra locatiei respective din calcul.
    const nonWorking = await this.cached(cache, `nwd:${clinicId}:${date}`, () =>
      this.nonWorkingDaysService.getCalendar(clinicId, date, date),
    );
    const windows = windowsProgram.filter((window) => !nonWorking.isClosed(date, window.location_id));
    const motivInchis =
      windowsProgram.length > 0 && windows.length === 0
        ? nonWorking.nameOf(date, locationId ?? windowsProgram[0].location_id)
        : null;

    if (windows.length === 0) {
      return {
        clinic_id: clinicId,
        doctor_id: doctorId,
        date,
        timezone,
        weekday,
        duration_minutes: 0,
        location_id: locationId,
        slots: [],
        non_working_day: motivInchis !== null,
        non_working_name: motivInchis,
        // MED-VOICE-AVAIL-004: medicul nu are program în ziua cerută (nu e „plin”).
        day_state: motivInchis !== null ? "non_working_day" : "no_schedule",
        schedule_windows: [],
      };
    }

    const candidates: Array<{ startMs: number; endMs: number; duration: number; location_id: number | null }> = [];
    // MED-AVAIL-LEAD-001: nu oferim ore care au inceput deja (sau incep prea aproape).
    const earliestStartMs = Date.now() + Math.max(0, minLeadMinutes) * 60_000;

    for (const window of windows) {
      for (
        let cursor = window.start_minutes;
        cursor + window.duration_minutes <= window.end_minutes;
        cursor += window.step_minutes
      ) {
        const startMs = localDateTimeToUtc(date, timeFromMinutes(cursor), timezone);

        if (startMs === null) {
          // Ora nu exista in ziua respectiva (gol de DST): slotul este sarit.
          continue;
        }

        const endMs = startMs + window.duration_minutes * 60_000;

        if (startMs <= earliestStartMs) {
          continue;
        }

        candidates.push({ startMs, endMs, duration: window.duration_minutes, location_id: window.location_id });
      }
    }

    if (candidates.length === 0) {
      return {
        clinic_id: clinicId,
        doctor_id: doctorId,
        date,
        timezone,
        weekday,
        duration_minutes: windows[0].duration_minutes,
        location_id: locationId,
        slots: [],
        // MED-VOICE-AVAIL-004: programul există, dar toate orele au trecut.
        day_state: "schedule_ended",
        schedule_windows: windows,
      };
    }

    const doctorIds = await this.cached(cache, `practitioner:${doctorId}`, () =>
      this.availabilityRepository.getPractitionerDoctorIds(doctorId),
    );
    const occupancy = await this.availabilityRepository.listOccupancy(
      doctorIds,
      new Date(Math.min(...candidates.map((item) => item.startMs)) - 60_000).toISOString(),
      new Date(Math.max(...candidates.map((item) => item.endMs)) + 60_000).toISOString(),
    );
    const busy = occupancy.map((row) => ({
      startMs: new Date(row.start_date_time).getTime(),
      endMs: new Date(row.end_date_time).getTime(),
    }));

    // GCAL-WIRE-1: evenimentele din calendarul medicului (adaugate manual) ocupa slotul.
    // PROCTOHELP-011: fail-safe. Daca medicul are calendar conectat si citirea esueaza, NU raportam
    // intervalele ca libere: intoarcem o stare tehnica explicita, fara sloturi.
    const google = await this.googleCalendarEventService.getBusyIntervalsStatus(
      clinicId,
      doctorId,
      new Date(Math.min(...candidates.map((item) => item.startMs)) - 60_000).toISOString(),
      new Date(Math.max(...candidates.map((item) => item.endMs)) + 60_000).toISOString(),
      cache,
    );

    if (google.status === "unavailable") {
      return {
        clinic_id: clinicId,
        doctor_id: doctorId,
        date,
        timezone,
        weekday,
        duration_minutes: windows[0]?.duration_minutes ?? 0,
        location_id: locationId,
        slots: [],
        calendar_status: "unavailable",
        day_state: "calendar_unavailable",
        schedule_windows: windows,
      };
    }

    busy.push(...google.intervals);

    // MED-SLOT-004: intervalele ocupate din MedSoft (complementul liber fata de orarul nostru).
    // Asa agentul si grila nu mai ofera ore care sunt deja rezervate in sistemul clinicii.
    const medsoftBusy = await this.medsoftBusyIntervals(clinicId, doctorId, date, timezone, windows, cache);
    busy.push(...medsoftBusy);

    const aziLocal = getLocalParts(Date.now(), timezone);

    const slots: AvailabilitySlot[] = candidates
      .filter((candidate) => !busy.some((interval) => overlaps(candidate.startMs, candidate.endMs, interval.startMs, interval.endMs)))
      .sort((left, right) => left.startMs - right.startMs)
      .slice(0, Math.max(1, Math.min(maxSlots, AVAILABILITY_MAX_SLOTS)))
      .map((candidate) => {
        // MED-TZ-001: etichete locale calculate de server, ca agentul sa nu converteasca el fusul orar.
        const startLocal = getLocalParts(candidate.startMs, timezone);
        const pad = (value: number): string => String(value).padStart(2, "0");
        const minuteCount = startLocal.minute + Math.round((candidate.endMs - candidate.startMs) / 60_000);
        const endHour = startLocal.hour + Math.floor(minuteCount / 60);
        const endMinute = minuteCount % 60;
        const zi = SPOKEN_WEEKDAYS[startLocal.iso_weekday] ?? "";
        const luna = SPOKEN_MONTHS[startLocal.month] ?? "";
        // MED-VOICE-TEXT-004: "azi" / "mîine" / "poimîine" spun mai mult decit numele zilei.
        const relativ = relativeDayRo(daysBetweenLocalDates(aziLocal, startLocal));

        return {
          start_date_time: new Date(candidate.startMs).toISOString(),
          end_date_time: new Date(candidate.endMs).toISOString(),
          location_id: candidate.location_id,
          start_time_label: `${pad(startLocal.hour)}:${pad(startLocal.minute)}`,
          end_time_label: `${pad(endHour)}:${pad(endMinute)}`,
          date_label: `${pad(startLocal.day)}.${pad(startLocal.month)}.${startLocal.year}`,
          // MED-VOICE-TEXT-001: numerele sunt deja scrise in cuvinte, cu genul corect
          // ("doua noiembrie", "ora cincisprezece si treizeci"), ca modelul doar sa le citeasca.
          spoken_date:
            relativ === ""
              ? `${zi}, ${spokenDayRo(startLocal.day)} ${luna}`
              : `${relativ}, ${spokenDayRo(startLocal.day)} ${luna}`,
          spoken_time: spokenTimeRo(startLocal.hour, startLocal.minute),
          spoken_label:
            relativ === ""
              ? spokenDateTimeRo(zi, startLocal.day, luna, startLocal.hour, startLocal.minute)
              : `${relativ}, ${spokenDayRo(startLocal.day)} ${luna}, ${spokenTimeRo(startLocal.hour, startLocal.minute)}`,
        };
      });

    return {
      clinic_id: clinicId,
      doctor_id: doctorId,
      date,
      timezone,
      weekday,
      duration_minutes: windows[0].duration_minutes,
      location_id: locationId,
      slots,
      calendar_status: google.status === "ok" ? "ok" : "not_connected",
      // MED-VOICE-AVAIL-004: cu program, dar fără intervale libere = „plin”, nu „fără program”.
      day_state: slots.length === 0 ? "fully_booked" : "available",
      schedule_windows: windows,
    };
  }

  /** Verifica un interval EXACT (program + durata + ocupare). Nu este un lock. */
  async checkInterval(
    clinicId: number,
    doctorId: number,
    startIso: string,
    endIso: string,
    locationId: number | null = null,
    minLeadMinutes: number = AVAILABILITY_MIN_LEAD_MINUTES,
  ): Promise<AvailabilityCheckResult> {
    const doctor = await this.doctorsRepository.getByDoctorIdAndClinicId(doctorId, clinicId);

    if (doctor === null) {
      return { available: false, reason: "unknown_doctor" };
    }

    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();

    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      return { available: false, reason: "outside_schedule" };
    }

    if (startMs <= Date.now() + Math.max(0, minLeadMinutes) * 60_000) {
      return { available: false, reason: "past" };
    }

    const timezone = await this.resolveTimezone(clinicId);
    const localStart = getLocalParts(startMs, timezone);
    const localDate = `${localStart.year}-${String(localStart.month).padStart(2, "0")}-${String(localStart.day).padStart(2, "0")}`;

    // MED-SCHED-OFF-001: ziua libera / concediul medicului nu se programeaza.
    const zileLibere = await this.doctorDaysOffService.listDayDates(clinicId, doctorId, localDate, localDate);

    if (zileLibere.has(localDate)) {
      return { available: false, reason: "doctor_day_off" };
    }

    // MED-SCHED-NWD-001: ziua nelucratoare (sarbatoare legala / inchidere) nu se programeaza.
    const nonWorking = await this.nonWorkingDaysService.getCalendar(clinicId, localDate, localDate);

    if (nonWorking.isClosed(localDate, locationId)) {
      return { available: false, reason: "non_working_day" };
    }

    const schedules = await this.doctorSchedulesRepository.getByDoctorIdAndClinicId(
      clinicId,
      doctorId,
      locationId ?? undefined,
    );
    // MED-SLOT-001: validarea nu depinde de pasul grilei, doar de intervalul programului.
    // MED-SCHED-REC-001: programul trebuie sa aiba loc in ziua concretă.
    const windows = this.buildWindows(schedules, localStart.iso_weekday, null, localDate);
    const startMinutes = localStart.hour * 60 + localStart.minute;
    const endMinutes = startMinutes + Math.round((endMs - startMs) / 60_000);

    const matchingWindow = windows.find(
      (window) => startMinutes >= window.start_minutes && endMinutes <= window.end_minutes,
    );

    if (matchingWindow === undefined) {
      return { available: false, reason: "outside_schedule" };
    }

    if (matchingWindow.duration_minutes !== Math.round((endMs - startMs) / 60_000)) {
      return { available: false, reason: "duration_mismatch" };
    }

    const doctorIds = await this.availabilityRepository.getPractitionerDoctorIds(doctorId);
    const occupancy = await this.availabilityRepository.listOccupancy(doctorIds, startIso, endIso);
    const occupied = occupancy.some((row) =>
      overlaps(startMs, endMs, new Date(row.start_date_time).getTime(), new Date(row.end_date_time).getTime()));

    return occupied ? { available: false, reason: "occupied" } : { available: true, reason: null };
  }

  async getClinicTimezone(clinicId: number): Promise<string> {
    return this.resolveTimezone(clinicId);
  }

  /**
   * MED-VOICE-LOC-002: locatia reala a unui interval programat.
   * Programarea creata la telefon nu are location_id (agentul nu il trimite), iar fara el
   * memento-ul de 24h iese fara clinica si adresa. Se ia locatia programului care acopera
   * ora respectiva; daca nu se gaseste, prima locatie activa a medicului.
   */
  async resolveLocationForSlot(clinicId: number, doctorId: number, startIso: string): Promise<number | null> {
    const startMs = new Date(startIso).getTime();

    if (!Number.isFinite(startMs)) {
      return null;
    }

    const timezone = await this.resolveTimezone(clinicId);
    const local = getLocalParts(startMs, timezone);
    const localDate = `${local.year}-${String(local.month).padStart(2, "0")}-${String(local.day).padStart(2, "0")}`;
    const schedules = await this.doctorSchedulesRepository.getByDoctorIdAndClinicId(clinicId, doctorId);
    // MED-SLOT-001: caut doar acoperirea orei, deci pasul grilei nu conteaza aici.
    // MED-SCHED-REC-001: doar programele care au loc in ziua respectivă.
    const windows = this.buildWindows(schedules, local.iso_weekday, null, localDate);
    const minuteOfDay = local.hour * 60 + local.minute;
    const covering = windows.find(
      (window) => minuteOfDay >= window.start_minutes && minuteOfDay < window.end_minutes,
    );

    if (covering !== undefined && covering.location_id !== null) {
      return covering.location_id;
    }

    const firstSchedule = schedules.find(
      (schedule) => schedule.is_active === true && schedule.location_id !== undefined && schedule.location_id !== null,
    );

    return firstSchedule?.location_id ?? null;
  }

  /** PROCTOHELP-010: citirile identice din aceeasi cerere se fac o singura data. */
  private cached<TResult>(
    cache: AvailabilityRequestCache | undefined,
    key: string,
    loader: () => Promise<TResult>,
  ): Promise<TResult> {
    return cache === undefined ? loader() : cache.getOrLoad(key, loader);
  }

  private async resolveTimezone(clinicId: number, cache?: AvailabilityRequestCache): Promise<string> {
    const timezone = await this.cached(cache, `timezone:${clinicId}`, () =>
      this.availabilityRepository.getClinicTimezone(clinicId),
    );

    if (timezone === null || !isValidTimeZone(timezone)) {
      throw new AppException(
        409,
        "CLINIC_TIMEZONE_MISSING",
        "Clinica nu are un fus orar valid configurat.",
        [],
      );
    }

    return timezone;
  }

  private ensureDateWithinWindow(date: string, timezone: string): void {
    const today = getLocalParts(Date.now(), timezone);
    const todayIso = `${today.year}-${String(today.month).padStart(2, "0")}-${String(today.day).padStart(2, "0")}`;

    if (date < todayIso) {
      throw new AppException(400, "VALIDATION_ERROR", "Data solicitata este in trecut.", []);
    }

    const limit = new Date(Date.now() + AVAILABILITY_MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000);
    const limitParts = getLocalParts(limit.getTime(), timezone);
    const limitIso = `${limitParts.year}-${String(limitParts.month).padStart(2, "0")}-${String(limitParts.day).padStart(2, "0")}`;

    if (date > limitIso) {
      throw new AppException(
        400,
        "VALIDATION_ERROR",
        `Data solicitata depaseste orizontul de ${AVAILABILITY_MAX_DAYS_AHEAD} zile.`,
        [],
      );
    }
  }

  private buildWindows(
    schedules: Array<{
      appointment_duration_minutes: number;
      end_time: string;
      is_active: boolean;
      location_id?: number | null;
      start_time: string;
      weekday: number;
      recurrence_weeks?: number | null;
      recurrence_anchor_date?: string | Date | null;
      recurrence_month_week?: number | null;
    }>,
    weekday: number,
    slotStepMinutes: number | null,
    dateIso: string,
  ): AvailabilityScheduleWindow[] {
    return schedules
      .filter(
        (schedule) =>
          schedule.is_active === true &&
          Number(schedule.weekday) === weekday &&
          // MED-SCHED-REC-001: recurenta (săptămânal / din N în N săptămâni / lunar).
          scheduleOccursOn(schedule, dateIso),
      )
      .map((schedule) => {
        const duration =
          Number(schedule.appointment_duration_minutes) > 0 ? Number(schedule.appointment_duration_minutes) : 30;

        return {
          start_minutes: minutesOfTime(String(schedule.start_time)),
          end_minutes: minutesOfTime(String(schedule.end_time)),
          duration_minutes: duration,
          // MED-SLOT-001: grila pas cu pas ca la MedSoft (ex. 5 minute), daca medicul are una proprie.
          step_minutes: slotStepMinutes !== null && slotStepMinutes > 0 ? slotStepMinutes : duration,
          location_id: schedule.location_id === undefined || schedule.location_id === null
            ? null
            : Number(schedule.location_id),
        };
      })
      .filter((window) => Number.isFinite(window.start_minutes)
        && Number.isFinite(window.end_minutes)
        && window.end_minutes > window.start_minutes);
  }
}
