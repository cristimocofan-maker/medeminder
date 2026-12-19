import type { DatabaseClient } from "../../shared/types/database.types";
import { scheduleOccursOn, type ScheduleRecurrenceFields } from "../doctor-schedules/doctor-schedules.recurrence";
import type { NonWorkingDaysService } from "../non-working-days/non-working-days.service";
import type { MedsoftBusyInterval, MedsoftBusyService } from "../superadmin/services/medsoft-busy.service";
import { medsoftClinicTimezoneQuery, medsoftDoctorsWindowsQuery } from "./medsoft-busy.queries";

/** MED-TZ-003: fusul orar implicit cînd clinica nu are unul salvat (ora României). */
const DEFAULT_TIMEZONE = "Europe/Bucharest";

/** MED-SCHED-REC-001: fereastra noastra de lucru + recurenta ei (pe ce zile chiar se aplica). */
interface FereastraProgram extends ScheduleRecurrenceFields {
  start: number;
  end: number;
  locationId: number | null;
}

export interface MedsoftBusyBlock {
  doctor_id: number;
  doctor_name: string;
  start_date_time: string;
  end_date_time: string;
  /** MED-UX-067: locatia fereastrei din care vine blocul (pentru filtrarea pe locatii). */
  location_id: number | null;
  /** Eticheta afisata in agenda (nu contine date de pacient). */
  label: string;
}

interface DoctorWindowRow {
  doctor_id: number;
  display_name: string;
  medsoft_doctor_id: number | string;
  slot_duration_minutes: number | string | null;
  weekday: number;
  start_time: string;
  end_time: string;
  location_id: number | null;
  recurrence_weeks: number | string | null;
  recurrence_anchor_date: string | null;
  recurrence_month_week: number | string | null;
}

const MAX_DAYS = 31;

const minutesOfTime = (value: string): number => {
  const [ore, minute] = value.split(":");

  return Number(ore) * 60 + Number(minute);
};

const isoDate = (date: Date): string => date.toISOString().slice(0, 10);

const isoWeekday = (date: Date): number => {
  const zi = date.getUTCDay();

  return zi === 0 ? 7 : zi;
};

/**
 * MED-SLOT-006: blocurile OCUPATE din MedSoft, gata de afisat in agenda.
 *
 * MedSoft expune doar intervalele libere ale medicului; diferenta fata de programul
 * nostru este timp ocupat (programare facuta la ei sau blocare). Nu avem numele
 * pacientului - API-ul lor nu il ofera - deci blocul se afiseaza ca „Ocupat (MedSoft)".
 */
export class MedsoftBusyQueryService {
  constructor(
    private readonly databaseClient: DatabaseClient,
    private readonly medsoftBusyService: MedsoftBusyService,
    private readonly nonWorkingDaysService: NonWorkingDaysService,
  ) {}

  async listBlocks(
    clinicId: number,
    from: string,
    to: string,
    doctorId: number | null,
  ): Promise<{ blocks: MedsoftBusyBlock[]; slot_steps: Array<{ doctor_id: number; step_minutes: number }> }> {
    const start = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T00:00:00Z`);

    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start) {
      return { blocks: [], slot_steps: [] };
    }

    const zile: string[] = [];
    const cursor = new Date(start);

    while (cursor <= end && zile.length < MAX_DAYS) {
      zile.push(isoDate(cursor));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    const result = await this.databaseClient.query<DoctorWindowRow>(medsoftDoctorsWindowsQuery, [clinicId]);
    // MED-TZ-003: orele MedSoft sînt ore locale — avem nevoie de fusul clinicii ca să le ducem în UTC.
    const fusResult = await this.databaseClient.query<{ timezone: string | null }>(
      medsoftClinicTimezoneQuery,
      [clinicId],
    );
    const fusSalvat = (fusResult.rows[0]?.timezone ?? "").trim();
    const timezone = fusSalvat === "" ? DEFAULT_TIMEZONE : fusSalvat;
    const medici = new Map<
      number,
      { name: string; medsoftId: number; step: number | null; windows: Map<number, FereastraProgram[]> }
    >();

    for (const rand of result.rows) {
      if (doctorId !== null && Number(rand.doctor_id) !== doctorId) {
        continue;
      }

      const pas = Number(rand.slot_duration_minutes);
      const existent = medici.get(Number(rand.doctor_id)) ?? {
        name: rand.display_name,
        medsoftId: Number(rand.medsoft_doctor_id),
        step: Number.isFinite(pas) && pas > 0 ? pas : null,
        windows: new Map<number, FereastraProgram[]>(),
      };
      const lista = existent.windows.get(Number(rand.weekday)) ?? [];
      lista.push({
        start: minutesOfTime(rand.start_time),
        end: minutesOfTime(rand.end_time),
        locationId: rand.location_id === null || rand.location_id === undefined ? null : Number(rand.location_id),
        weekday: Number(rand.weekday),
        recurrence_weeks: rand.recurrence_weeks === null ? 1 : Number(rand.recurrence_weeks),
        recurrence_anchor_date: rand.recurrence_anchor_date,
        recurrence_month_week:
          rand.recurrence_month_week === null || rand.recurrence_month_week === undefined
            ? null
            : Number(rand.recurrence_month_week),
      });
      existent.windows.set(Number(rand.weekday), lista);
      medici.set(Number(rand.doctor_id), existent);
    }

    // MED-SCHED-NWD-001: zilele nelucratoare nu produc blocuri „Ocupat (MedSoft)”.
    const nonWorking = await this.nonWorkingDaysService.getCalendar(clinicId, from, to);

    const blocuri: MedsoftBusyBlock[] = [];

    for (const [idMedic, medic] of medici) {
      for (const zi of zile) {
        const data = new Date(`${zi}T00:00:00Z`);
        // MED-SCHED-REC-001: doar ferestrele care chiar au loc in ziua respectiva
        // (săptămânal / din N în N săptămâni / lunar), in locatii deschise in acea zi.
        const ferestre = (medic.windows.get(isoWeekday(data)) ?? []).filter(
          (fereastra) => scheduleOccursOn(fereastra, zi) && !nonWorking.isClosed(zi, fereastra.locationId),
        );

        if (ferestre.length === 0) {
          continue;
        }

        // MED-INTEG-005: fiecare locatie are propria conexiune; o locatie fara MedSoft nu produce
        // blocuri „Ocupat (MedSoft)" (ramane doar calendarul din aplicatie).
        const liberePeLocatie = new Map<number, MedsoftBusyInterval[] | null>();

        for (const fereastra of ferestre) {
          if (fereastra.locationId === null) {
            continue;
          }

          let libere = liberePeLocatie.get(fereastra.locationId);

          if (libere === undefined) {
            libere = await this.medsoftBusyService.freeIntervals(
              clinicId,
              medic.medsoftId,
              zi,
              fereastra.locationId,
              timezone,
            );
            liberePeLocatie.set(fereastra.locationId, libere);
          }

          if (libere === null) {
            continue;
          }

          const startMinute = fereastra.start;
          const endMinute = fereastra.end;
          const ziStart = Date.parse(`${zi}T00:00:00Z`);
          // Ferestrele noastre sunt in ora clinicii; construim momentele in UTC (+02:00 iarna / +03:00 vara).
          const offsetMinute = this.offsetMinute(zi, timezone);
          const windowStart = ziStart + (startMinute - offsetMinute) * 60_000;
          const windowEnd = ziStart + (endMinute - offsetMinute) * 60_000;
          const acoperit = libere
            .map((interval) => ({
              start: Math.max(interval.start_ms, windowStart),
              end: Math.min(interval.end_ms, windowEnd),
            }))
            .filter((interval) => interval.end > interval.start)
            .sort((left, right) => left.start - right.start);

          // MED-SLOT-012: fereastra noastra minus ce e liber la ei (include marginile).
          let cursor = windowStart;

          for (const interval of acoperit) {
            if (interval.start > cursor) {
              blocuri.push(
                this.buildBlock(idMedic, medic.name, Math.max(cursor, windowStart), interval.start, fereastra.locationId),
              );
            }

            cursor = Math.max(cursor, interval.end);
          }

          if (cursor < windowEnd) {
            blocuri.push(this.buildBlock(idMedic, medic.name, Math.max(cursor, windowStart), windowEnd, fereastra.locationId));
          }
        }
      }
    }

    const slotSteps = [...medici.entries()]
      .filter(([, medic]) => medic.step !== null)
      .map(([id, medic]) => ({ doctor_id: id, step_minutes: medic.step as number }));

    return {
      blocks: blocuri.sort((left, right) => left.start_date_time.localeCompare(right.start_date_time)),
      slot_steps: slotSteps,
    };
  }

  /** Offset-ul fusului clinicii fata de UTC, in minute, pentru ziua data (120 iarna, 180 vara). */
  private offsetMinute(zi: string, timeZone: string): number {
    const data = new Date(`${zi}T12:00:00Z`);
    const text = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    }).format(data);
    const potrivire = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(text);

    if (potrivire === null) {
      return 120;
    }

    const semn = potrivire[1] === "-" ? -1 : 1;
    const ore = Number(potrivire[2]);
    const minute = potrivire[3] === undefined ? 0 : Number(potrivire[3]);

    return semn * (ore * 60 + minute);
  }

  private buildBlock(
    doctorId: number,
    doctorName: string,
    startMs: number,
    endMs: number,
    locationId: number | null,
  ): MedsoftBusyBlock {
    return {
      doctor_id: doctorId,
      doctor_name: doctorName,
      start_date_time: new Date(startMs).toISOString(),
      end_date_time: new Date(endMs).toISOString(),
      location_id: locationId,
      label: "Ocupat (MedSoft)",
    };
  }
}
