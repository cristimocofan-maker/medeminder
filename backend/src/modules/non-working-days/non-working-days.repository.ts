import type { DatabaseClient } from "../../shared/types/database.types";
import type { NonWorkingDayEntryDto } from "./types/non-working-days.types";

interface NonWorkingDayRow {
  non_working_day_id: number | string;
  day_date: string;
  name: string;
  location_id: number | string | null;
  is_working_day: boolean;
}

const selectColumns = `
  non_working_day_id,
  TO_CHAR(day_date, 'YYYY-MM-DD') AS day_date,
  name,
  location_id,
  is_working_day`;

const listByClinicQuery = `
  SELECT ${selectColumns}
  FROM clinic_non_working_days
  WHERE clinic_id = $1
    AND day_date BETWEEN $2::date AND $3::date
  ORDER BY day_date ASC, location_id NULLS FIRST, non_working_day_id ASC;
`;

const findOneQuery = `
  SELECT ${selectColumns}
  FROM clinic_non_working_days
  WHERE clinic_id = $1
    AND day_date = $2::date
    AND (($3::bigint IS NULL AND location_id IS NULL) OR location_id = $3::bigint)
  LIMIT 1;
`;

const insertQuery = `
  INSERT INTO clinic_non_working_days (clinic_id, location_id, day_date, name, is_working_day)
  VALUES ($1, $2, $3::date, $4, $5)
  RETURNING ${selectColumns};
`;

const updateQuery = `
  UPDATE clinic_non_working_days
     SET name = $4,
         is_working_day = $5,
         updated_at = CURRENT_TIMESTAMP
   WHERE clinic_id = $1
     AND non_working_day_id = $2
     AND (($3::bigint IS NULL AND location_id IS NULL) OR location_id = $3::bigint)
  RETURNING ${selectColumns};
`;

const deleteQuery = `
  DELETE FROM clinic_non_working_days
  WHERE clinic_id = $1
    AND non_working_day_id = $2
  RETURNING non_working_day_id;
`;

const locationBelongsQuery = `
  SELECT 1 FROM clinic_locations WHERE clinic_id = $1 AND location_id = $2 LIMIT 1;
`;

const mapRow = (row: NonWorkingDayRow): NonWorkingDayEntryDto => ({
  non_working_day_id: Number(row.non_working_day_id),
  day_date: String(row.day_date),
  name: String(row.name),
  location_id: row.location_id === null || row.location_id === undefined ? null : Number(row.location_id),
  is_working_day: Boolean(row.is_working_day),
});

export class NonWorkingDaysRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async listByClinic(clinicId: number, fromIso: string, toIso: string): Promise<NonWorkingDayEntryDto[]> {
    const result = await this.databaseClient.query<NonWorkingDayRow>(listByClinicQuery, [clinicId, fromIso, toIso]);

    return result.rows.map(mapRow);
  }

  async findOne(clinicId: number, dayDate: string, locationId: number | null): Promise<NonWorkingDayEntryDto | null> {
    const result = await this.databaseClient.query<NonWorkingDayRow>(findOneQuery, [clinicId, dayDate, locationId]);

    return result.rows[0] === undefined ? null : mapRow(result.rows[0]);
  }

  async insert(
    clinicId: number,
    dayDate: string,
    name: string,
    locationId: number | null,
    isWorkingDay: boolean,
  ): Promise<NonWorkingDayEntryDto> {
    const result = await this.databaseClient.query<NonWorkingDayRow>(insertQuery, [
      clinicId,
      locationId,
      dayDate,
      name,
      isWorkingDay,
    ]);

    return mapRow(result.rows[0]);
  }

  async update(
    clinicId: number,
    nonWorkingDayId: number,
    locationId: number | null,
    name: string,
    isWorkingDay: boolean,
  ): Promise<NonWorkingDayEntryDto | null> {
    const result = await this.databaseClient.query<NonWorkingDayRow>(updateQuery, [
      clinicId,
      nonWorkingDayId,
      locationId,
      name,
      isWorkingDay,
    ]);

    return result.rows[0] === undefined ? null : mapRow(result.rows[0]);
  }

  async remove(clinicId: number, nonWorkingDayId: number): Promise<boolean> {
    const result = await this.databaseClient.query(deleteQuery, [clinicId, nonWorkingDayId]);

    return result.rowCount !== null && result.rowCount > 0;
  }

  async locationBelongsToClinic(clinicId: number, locationId: number): Promise<boolean> {
    const result = await this.databaseClient.query(locationBelongsQuery, [clinicId, locationId]);

    return result.rowCount !== null && result.rowCount > 0;
  }
}
