import type { DatabaseClient } from "../../../shared/types/database.types";

/**
 * GCAL-WIRE-1: persistenta legaturii programare <-> eveniment Google.
 * Se stocheaza doar identificatori si stare; niciodata date de pacient.
 */

export type AppointmentGoogleSyncState = "PENDING" | "SYNCED" | "DELETED" | "FAILED";

export interface AppointmentGoogleSyncRecord {
  appointment_id: number;
  clinic_id: number;
  doctor_id: number;
  calendar_id: string;
  google_event_id: string | null;
  sync_state: AppointmentGoogleSyncState;
  attempts: number;
  last_error: string | null;
  last_synced_at: string | null;
}

interface SyncRow {
  appointment_id: string | number;
  clinic_id: number;
  doctor_id: number;
  calendar_id: string;
  google_event_id: string | null;
  sync_state: AppointmentGoogleSyncState;
  attempts: number;
  last_error: string | null;
  last_synced_at: string | null;
}

const mapRow = (row: SyncRow): AppointmentGoogleSyncRecord => ({
  appointment_id: Number(row.appointment_id),
  clinic_id: row.clinic_id,
  doctor_id: row.doctor_id,
  calendar_id: row.calendar_id,
  google_event_id: row.google_event_id,
  sync_state: row.sync_state,
  attempts: Number(row.attempts ?? 0),
  last_error: row.last_error,
  last_synced_at: row.last_synced_at,
});

const UPSERT_QUERY = `
  INSERT INTO appointment_google_sync
    (appointment_id, clinic_id, doctor_id, calendar_id, google_event_id, sync_state, attempts, last_error, last_synced_at)
  VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8)
  ON CONFLICT (appointment_id) DO UPDATE
     SET calendar_id = EXCLUDED.calendar_id,
         google_event_id = EXCLUDED.google_event_id,
         sync_state = EXCLUDED.sync_state,
         attempts = appointment_google_sync.attempts + 1,
         last_error = EXCLUDED.last_error,
         last_synced_at = EXCLUDED.last_synced_at,
         updated_at = now()
  RETURNING appointment_id, clinic_id, doctor_id, calendar_id, google_event_id, sync_state, attempts, last_error, last_synced_at
`;

export class AppointmentGoogleSyncRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async getByAppointmentId(
    appointmentId: number,
    clinicId: number,
  ): Promise<AppointmentGoogleSyncRecord | null> {
    const result = await this.databaseClient.query<SyncRow>(
      `SELECT appointment_id, clinic_id, doctor_id, calendar_id, google_event_id,
              sync_state, attempts, last_error, last_synced_at
         FROM appointment_google_sync
        WHERE appointment_id = $1 AND clinic_id = $2`,
      [appointmentId, clinicId],
    );

    return result.rowCount === 0 ? null : mapRow(result.rows[0]);
  }

  async saveState(input: {
    appointment_id: number;
    clinic_id: number;
    doctor_id: number;
    calendar_id: string;
    google_event_id: string | null;
    sync_state: AppointmentGoogleSyncState;
    last_error: string | null;
    last_synced_at: string | null;
  }): Promise<AppointmentGoogleSyncRecord> {
    const result = await this.databaseClient.query<SyncRow>(UPSERT_QUERY, [
      input.appointment_id,
      input.clinic_id,
      input.doctor_id,
      input.calendar_id,
      input.google_event_id,
      input.sync_state,
      input.last_error,
      input.last_synced_at,
    ]);

    return mapRow(result.rows[0]);
  }
}
