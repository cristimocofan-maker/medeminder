import type { DatabaseClient } from "../../shared/types/database.types";
import type { CreateOrUpdateDoctorScheduleDto } from "./dto/create-or-update-doctor-schedule.dto";
import type { DoctorScheduleDayResponseDto } from "./dto/doctor-schedule-response.dto";

interface DoctorScheduleRow {
  doctor_schedule_id: number;
  clinic_id: number;
  doctor_id: number;
  location_id: number;
  weekday: number;
  start_time: string;
  end_time: string;
  appointment_duration_minutes: number;
  is_active: boolean;
  recurrence_weeks: number | string;
  recurrence_anchor_date: string | null;
  recurrence_month_week: number | string | null;
  created_at: string;
  updated_at: string;
}

const selectColumns = `
    doctor_schedule_id,
    clinic_id,
    doctor_id,
    location_id,
    weekday,
    TO_CHAR(start_time, 'HH24:MI') AS start_time,
    TO_CHAR(end_time, 'HH24:MI') AS end_time,
    appointment_duration_minutes,
    is_active,
    recurrence_weeks,
    TO_CHAR(recurrence_anchor_date, 'YYYY-MM-DD') AS recurrence_anchor_date,
    recurrence_month_week,
    created_at,
    updated_at`;

const getByDoctorQuery = `
  SELECT ${selectColumns}
  FROM doctor_schedules
  WHERE clinic_id = $1 AND doctor_id = $2
  ORDER BY location_id ASC, weekday ASC;
`;

const getByDoctorAndLocationQuery = `
  SELECT ${selectColumns}
  FROM doctor_schedules
  WHERE clinic_id = $1 AND doctor_id = $2 AND ($3::bigint IS NULL OR location_id = $3::bigint)
  ORDER BY location_id ASC, weekday ASC;
`;

const upsertQuery = `
  INSERT INTO doctor_schedules (
    clinic_id, doctor_id, weekday, location_id, start_time, end_time, appointment_duration_minutes, is_active,
    recurrence_weeks, recurrence_anchor_date, recurrence_month_week
  ) VALUES ($1, $2, $3, $4, $5::time, $6::time, $7, $8, $9, $10::date, $11)
  ON CONFLICT (clinic_id, doctor_id, weekday, location_id)
  DO UPDATE SET
    start_time = EXCLUDED.start_time,
    end_time = EXCLUDED.end_time,
    appointment_duration_minutes = EXCLUDED.appointment_duration_minutes,
    is_active = EXCLUDED.is_active,
    recurrence_weeks = EXCLUDED.recurrence_weeks,
    recurrence_anchor_date = EXCLUDED.recurrence_anchor_date,
    recurrence_month_week = EXCLUDED.recurrence_month_week,
    updated_at = CURRENT_TIMESTAMP
  RETURNING ${selectColumns};
`;

const deleteQuery = `
  DELETE FROM doctor_schedules
  WHERE clinic_id = $1 AND doctor_id = $2 AND weekday = $3 AND location_id = $4
  RETURNING doctor_schedule_id;
`;

const locationBelongsQuery = `
  SELECT 1 FROM clinic_locations WHERE clinic_id = $1 AND location_id = $2 LIMIT 1;
`;

const locationNameQuery = `
  SELECT name FROM clinic_locations WHERE clinic_id = $1 AND location_id = $2 LIMIT 1;
`;

/**
 * MED-AGENDA-001: fereastra de lucru pentru grila agendei — ora minima de start si maxima de
 * final din programul recurent al medicilor (opțional un singur medic), pe ziua saptamanii.
 */
const workingWindowQuery = `
  SELECT
    weekday,
    MIN(start_time) AS start_time,
    MAX(end_time) AS end_time
  FROM doctor_schedules
  WHERE clinic_id = $1
    AND is_active = TRUE
    AND ($2::int IS NULL OR doctor_id = $2::int)
  GROUP BY weekday
  ORDER BY weekday;`;

const mapRow = (row: DoctorScheduleRow): DoctorScheduleDayResponseDto => ({
  doctor_schedule_id: Number(row.doctor_schedule_id),
  clinic_id: Number(row.clinic_id),
  doctor_id: Number(row.doctor_id),
  location_id: Number(row.location_id),
  weekday: Number(row.weekday),
  start_time: row.start_time,
  end_time: row.end_time,
  appointment_duration_minutes: Number(row.appointment_duration_minutes),
  is_active: Boolean(row.is_active),
  recurrence_weeks: Number(row.recurrence_weeks ?? 1) > 0 ? Number(row.recurrence_weeks) : 1,
  recurrence_anchor_date: row.recurrence_anchor_date === null ? null : String(row.recurrence_anchor_date),
  recurrence_month_week:
    row.recurrence_month_week === null || row.recurrence_month_week === undefined
      ? null
      : Number(row.recurrence_month_week),
  created_at: String(row.created_at),
  updated_at: String(row.updated_at),
});

export class DoctorSchedulesRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async getByDoctorIdAndClinicId(
    clinicId: number,
    doctorId: number,
    locationId?: number,
  ): Promise<DoctorScheduleDayResponseDto[]> {
    if (locationId === undefined) {
      const result = await this.databaseClient.query<DoctorScheduleRow>(getByDoctorQuery, [clinicId, doctorId]);

      return result.rows.map(mapRow);
    }

    const result = await this.databaseClient.query<DoctorScheduleRow>(getByDoctorAndLocationQuery, [
      clinicId,
      doctorId,
      locationId,
    ]);

    return result.rows.map(mapRow);
  }

  async upsertByDoctorIdAndWeekday(
    clinicId: number,
    doctorId: number,
    weekday: number,
    requestDto: CreateOrUpdateDoctorScheduleDto,
  ): Promise<DoctorScheduleDayResponseDto> {
    // Ordinea parametrilor urmează exact `upsertQuery`:
    // $1 clinic_id, $2 doctor_id, $3 weekday, $4 location_id, $5 start_time, $6 end_time,
    // $7 appointment_duration_minutes, $8 is_active, $9 recurrence_weeks,
    // $10 recurrence_anchor_date, $11 recurrence_month_week.
    // (MED-SCHED-REC-002: înainte valorile de recurență erau trimise pe pozițiile 3–5, iar
    // `recurrence_anchor_date` ajungea în `location_id` → „invalid input syntax for type bigint”.)
    const result = await this.databaseClient.query<DoctorScheduleRow>(upsertQuery, [
      clinicId,
      doctorId,
      weekday,
      requestDto.location_id,
      requestDto.start_time,
      requestDto.end_time,
      requestDto.appointment_duration_minutes,
      requestDto.is_active,
      requestDto.recurrence_weeks ?? 1,
      requestDto.recurrence_anchor_date ?? null,
      requestDto.recurrence_month_week ?? null,
    ]);

    return mapRow(result.rows[0]);
  }

  async deleteByDoctorWeekdayAndLocation(
    clinicId: number,
    doctorId: number,
    weekday: number,
    locationId: number,
  ): Promise<boolean> {
    const result = await this.databaseClient.query(deleteQuery, [clinicId, doctorId, weekday, locationId]);

    return result.rowCount !== null && result.rowCount > 0;
  }

  /**
   * MED-AGENDA-001: fereastra de lucru (min start / max end) pe fiecare zi a saptamanii,
   * din programul recurent. Fara medic => toata clinica.
   */
  async getWorkingWindow(
    clinicId: number,
    doctorId: number | null,
  ): Promise<Array<{ weekday: number; start_time: string; end_time: string }>> {
    const result = await this.databaseClient.query<{ weekday: number; start_time: string; end_time: string }>(
      workingWindowQuery,
      [clinicId, doctorId],
    );

    return result.rows.map((row) => ({
      weekday: Number(row.weekday),
      start_time: String(row.start_time),
      end_time: String(row.end_time),
    }));
  }

  /** Locatia trebuie sa apartina clinicii autentificate. */
  async locationBelongsToClinic(clinicId: number, locationId: number): Promise<boolean> {
    const result = await this.databaseClient.query(locationBelongsQuery, [clinicId, locationId]);

    return result.rowCount !== null && result.rowCount > 0;
  }

  /** Numele locatiei, pentru mesajele de conflict („are deja program la …”). */
  async locationName(clinicId: number, locationId: number): Promise<string | null> {
    const result = await this.databaseClient.query<{ name: string }>(locationNameQuery, [clinicId, locationId]);

    return result.rows[0]?.name ?? null;
  }
}
