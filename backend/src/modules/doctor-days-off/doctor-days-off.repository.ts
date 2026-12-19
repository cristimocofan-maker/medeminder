import type { DatabaseClient } from "../../shared/types/database.types";
import type { DoctorDayOffDto } from "./types/doctor-days-off.types";

interface DoctorDayOffRow {
  doctor_day_off_id: number | string;
  doctor_id: number | string;
  day_date: string;
  name: string;
}

const selectColumns = `
  doctor_day_off_id,
  doctor_id,
  TO_CHAR(day_date, 'YYYY-MM-DD') AS day_date,
  name`;

const listByDoctorQuery = `
  SELECT ${selectColumns}
  FROM doctor_days_off
  WHERE clinic_id = $1
    AND doctor_id = $2
    AND day_date BETWEEN $3::date AND $4::date
  ORDER BY day_date ASC;
`;

const upsertQuery = `
  INSERT INTO doctor_days_off (clinic_id, doctor_id, day_date, name)
  VALUES ($1, $2, $3::date, $4)
  ON CONFLICT (clinic_id, doctor_id, day_date)
  DO UPDATE SET name = EXCLUDED.name, updated_at = CURRENT_TIMESTAMP
  RETURNING ${selectColumns};
`;

const deleteQuery = `
  DELETE FROM doctor_days_off
  WHERE clinic_id = $1 AND doctor_id = $2 AND day_date = $3::date
  RETURNING doctor_day_off_id;
`;

const mapRow = (row: DoctorDayOffRow): DoctorDayOffDto => ({
  doctor_day_off_id: Number(row.doctor_day_off_id),
  doctor_id: Number(row.doctor_id),
  day_date: String(row.day_date),
  name: String(row.name),
});

export class DoctorDaysOffRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async listByDoctor(clinicId: number, doctorId: number, fromIso: string, toIso: string): Promise<DoctorDayOffDto[]> {
    const result = await this.databaseClient.query<DoctorDayOffRow>(listByDoctorQuery, [
      clinicId,
      doctorId,
      fromIso,
      toIso,
    ]);

    return result.rows.map(mapRow);
  }

  async upsert(clinicId: number, doctorId: number, dayDate: string, name: string): Promise<DoctorDayOffDto> {
    const result = await this.databaseClient.query<DoctorDayOffRow>(upsertQuery, [clinicId, doctorId, dayDate, name]);

    return mapRow(result.rows[0]);
  }

  async remove(clinicId: number, doctorId: number, dayDate: string): Promise<boolean> {
    const result = await this.databaseClient.query(deleteQuery, [clinicId, doctorId, dayDate]);

    return result.rowCount !== null && result.rowCount > 0;
  }
}
