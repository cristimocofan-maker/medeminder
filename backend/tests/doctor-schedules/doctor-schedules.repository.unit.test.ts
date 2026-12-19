import type { DatabaseClient } from "../../src/shared/types/database.types";
import { DoctorSchedulesRepository } from "../../src/modules/doctor-schedules/doctor-schedules.repository";

/**
 * MED-SCHED-REC-002 — regresie: „invalid input syntax for type bigint: "2026-12-21"”.
 *
 * Parametrii trimisi la `upsertQuery` trebuie sa respecte EXACT ordinea placeholder-elor:
 *   $1 clinic_id, $2 doctor_id, $3 weekday, $4 location_id, $5 start_time, $6 end_time,
 *   $7 appointment_duration_minutes, $8 is_active, $9 recurrence_weeks,
 *   $10 recurrence_anchor_date, $11 recurrence_month_week.
 *
 * Bugul: `recurrence_anchor_date` (ex. "2026-12-21") ajungea pe pozitia 4 = `location_id`
 * (bigint) → Postgres refuza salvarea programului.
 */

interface CapturedQuery {
  text: string;
  values: readonly unknown[];
}

const buildRepository = (): { repository: DoctorSchedulesRepository; captured: CapturedQuery[] } => {
  const captured: CapturedQuery[] = [];
  const fakeClient = {
    query: async <TResult>(text: string, values?: readonly unknown[]) => {
      captured.push({ text, values: values ?? [] });

      return {
        rows: [
          {
            doctor_schedule_id: 1,
            clinic_id: 2,
            doctor_id: 5,
            location_id: 36,
            weekday: 1,
            start_time: "17:00",
            end_time: "20:00",
            appointment_duration_minutes: 20,
            is_active: true,
            recurrence_weeks: 2,
            recurrence_anchor_date: "2026-12-21",
            recurrence_month_week: null,
            created_at: "2026-12-19T00:00:00.000Z",
            updated_at: "2026-12-19T00:00:00.000Z",
          } as unknown as TResult,
        ],
        rowCount: 1,
      };
    },
  } as unknown as DatabaseClient;

  return { repository: new DoctorSchedulesRepository(fakeClient), captured };
};

describe("DoctorSchedulesRepository.upsertByDoctorIdAndWeekday — ordinea parametrilor", () => {
  it("trimite parametrii in ordinea din upsertQuery (din 2 in 2 saptamani)", async () => {
    const { repository, captured } = buildRepository();

    await repository.upsertByDoctorIdAndWeekday(2, 5, 1, {
      location_id: 36,
      start_time: "17:00",
      end_time: "20:00",
      appointment_duration_minutes: 20,
      is_active: true,
      recurrence_weeks: 2,
      recurrence_anchor_date: "2026-12-21",
      recurrence_month_week: null,
    });

    expect(captured).toHaveLength(1);
    expect(captured[0].values).toEqual([
      2, // $1 clinic_id
      5, // $2 doctor_id
      1, // $3 weekday
      36, // $4 location_id
      "17:00", // $5 start_time
      "20:00", // $6 end_time
      20, // $7 appointment_duration_minutes
      true, // $8 is_active
      2, // $9 recurrence_weeks
      "2026-12-21", // $10 recurrence_anchor_date (::date, NU bigint)
      null, // $11 recurrence_month_week
    ]);
  });

  it("completeaza recurenta cu valorile implicite cand lipsesc (program saptamanal)", async () => {
    const { repository, captured } = buildRepository();

    await repository.upsertByDoctorIdAndWeekday(2, 5, 4, {
      location_id: 36,
      start_time: "09:00",
      end_time: "12:00",
      appointment_duration_minutes: 15,
      is_active: false,
    });

    expect(captured[0].values).toEqual([2, 5, 4, 36, "09:00", "12:00", 15, false, 1, null, null]);
  });
});
