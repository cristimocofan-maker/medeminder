import type { DatabaseClient } from "../../../shared/types/database.types";
import { openGoogleToken, sealGoogleToken } from "../../../shared/crypto/google-token-secret";

/**
 * MED-GCAL-OAUTH-002B-INTEGRATE-01: persistenta MINIMA a conexiunii Google Calendar
 * per (clinic_id, doctor_id).
 *
 * - scrierea sigileaza tokenurile cu google-token-secret (cheie GOOGLE_OAUTH_ENCRYPTION_KEY);
 * - citirea le deschide cu aceeasi componenta; tokenurile lipsa rămân null (nu se inventeaza);
 * - izolarea clinica <-> medic este impusa de baza (trigger + chei externe) si este
 *   respectata prin filtrul (clinic_id, doctor_id) din orice interogare;
 * - o singura conexiune per (clinic_id, doctor_id) - upsert pe constrangerea unica;
 * - tokenurile brute nu sunt niciodata returnate de `saveConnection` si nu apar in loguri.
 */

export type GoogleCalendarConnectionStatus = "active" | "revoked" | "error";

export interface GoogleCalendarConnectionSaveInput {
  clinic_id: number;
  doctor_id: number;
  google_account_email: string;
  google_calendar_id: string;
  granted_scope: string;
  refresh_token: string;
  access_token?: string | null;
  access_token_expires_at?: string | null;
}

export interface GoogleCalendarConnectionMetadata {
  connection_id: number;
  clinic_id: number;
  doctor_id: number;
  google_account_email: string;
  google_calendar_id: string;
  granted_scope: string;
  status: GoogleCalendarConnectionStatus;
  connected_at: string;
  last_sync_ok_at: string | null;
  last_error: string | null;
  revoked_at: string | null;
  has_refresh_token: boolean;
  has_access_token: boolean;
}

export interface GoogleCalendarConnectionRecord extends GoogleCalendarConnectionMetadata {
  /** Token desigilat; null daca nu exista in baza. */
  refresh_token: string | null;
  /** Token desigilat; null daca nu exista in baza. */
  access_token: string | null;
  access_token_expires_at: string | null;
}

interface ConnectionRow {
  connection_id: string | number;
  clinic_id: number;
  doctor_id: number;
  google_account_email: string;
  google_calendar_id: string;
  granted_scope: string;
  status: GoogleCalendarConnectionStatus;
  connected_at: string;
  last_sync_ok_at: string | null;
  last_error: string | null;
  revoked_at: string | null;
  has_refresh_token: boolean;
  has_access_token: boolean;
}

interface ConnectionRecordRow extends Omit<ConnectionRow, "has_refresh_token" | "has_access_token"> {
  refresh_token_enc: string | null;
  access_token_enc: string | null;
  access_token_expires_at: string | null;
}

const SAVE_QUERY = `
  INSERT INTO doctor_google_calendar_connection
    (clinic_id, doctor_id, google_account_email, google_calendar_id, granted_scope, status,
     refresh_token_enc, access_token_enc, access_token_expires_at, connected_at, updated_at)
  VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, $8, now(), now())
  ON CONFLICT (clinic_id, doctor_id) DO UPDATE
    SET google_account_email = EXCLUDED.google_account_email,
        google_calendar_id = EXCLUDED.google_calendar_id,
        granted_scope = EXCLUDED.granted_scope,
        status = 'active',
        refresh_token_enc = EXCLUDED.refresh_token_enc,
        access_token_enc = EXCLUDED.access_token_enc,
        access_token_expires_at = EXCLUDED.access_token_expires_at,
        connected_at = now(),
        last_error = NULL,
        last_error_at = NULL,
        revoked_at = NULL,
        updated_at = now()
  RETURNING connection_id, clinic_id, doctor_id, google_account_email, google_calendar_id,
            granted_scope, status, connected_at, last_sync_ok_at, last_error, revoked_at,
            (refresh_token_enc IS NOT NULL) AS has_refresh_token,
            (access_token_enc IS NOT NULL) AS has_access_token
`;

const GET_QUERY = `
  SELECT connection_id, clinic_id, doctor_id, google_account_email, google_calendar_id,
         granted_scope, status, connected_at, last_sync_ok_at, last_error, revoked_at,
         refresh_token_enc, access_token_enc, access_token_expires_at
    FROM doctor_google_calendar_connection
   WHERE clinic_id = $1 AND doctor_id = $2
`;

const mapMetadata = (row: ConnectionRow): GoogleCalendarConnectionMetadata => ({
  connection_id: Number(row.connection_id),
  clinic_id: row.clinic_id,
  doctor_id: row.doctor_id,
  google_account_email: row.google_account_email,
  google_calendar_id: row.google_calendar_id,
  granted_scope: row.granted_scope,
  status: row.status,
  connected_at: String(row.connected_at),
  last_sync_ok_at: row.last_sync_ok_at === null ? null : String(row.last_sync_ok_at),
  last_error: row.last_error,
  revoked_at: row.revoked_at === null ? null : String(row.revoked_at),
  has_refresh_token: Boolean(row.has_refresh_token),
  has_access_token: Boolean(row.has_access_token),
});

export class DoctorGoogleCalendarConnectionRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  /**
   * Salveaza (sau actualizeaza) conexiunea pentru (clinic_id, doctor_id).
   * Tokenurile sunt sigilate inainte de scriere; fara cheie Google valida, scrierea
   * este refuzata (fail-closed) si nu se atinge baza.
   */
  async saveConnection(input: GoogleCalendarConnectionSaveInput): Promise<GoogleCalendarConnectionMetadata> {
    const refreshToken = typeof input.refresh_token === "string" ? input.refresh_token.trim() : "";

    if (refreshToken === "") {
      throw new Error("refresh_token este obligatoriu pentru o conexiune activa.");
    }

    const accessToken = typeof input.access_token === "string" && input.access_token.trim() !== ""
      ? input.access_token
      : null;

    const refreshTokenEncrypted = sealGoogleToken(refreshToken);
    const accessTokenEncrypted = accessToken === null ? null : sealGoogleToken(accessToken);

    const result = await this.databaseClient.query<ConnectionRow>(SAVE_QUERY, [
      input.clinic_id,
      input.doctor_id,
      input.google_account_email,
      input.google_calendar_id,
      input.granted_scope,
      refreshTokenEncrypted,
      accessTokenEncrypted,
      input.access_token_expires_at ?? null,
    ]);

    if (result.rowCount === 0) {
      throw new Error("Conexiunea Google Calendar nu a putut fi salvata.");
    }

    return mapMetadata(result.rows[0]);
  }

  /**
   * Citeste conexiunea pentru (clinic_id, doctor_id) si deschide tokenurile existente.
   * Tokenurile absente rămân null (nu se inventeaza). Orice esec de decriptare
   * (cheie gresita, ciphertext corupt) este eroare, nu fallback.
   */
  async getConnection(clinicId: number, doctorId: number): Promise<GoogleCalendarConnectionRecord | null> {
    const result = await this.databaseClient.query<ConnectionRecordRow>(GET_QUERY, [clinicId, doctorId]);

    if (result.rowCount === 0) {
      return null;
    }

    const row = result.rows[0];
    const metadata = mapMetadata({
      ...row,
      has_refresh_token: row.refresh_token_enc !== null,
      has_access_token: row.access_token_enc !== null,
    });

    return {
      ...metadata,
      refresh_token: row.refresh_token_enc === null ? null : openGoogleToken(row.refresh_token_enc),
      access_token: row.access_token_enc === null ? null : openGoogleToken(row.access_token_enc),
      access_token_expires_at: row.access_token_expires_at === null ? null : String(row.access_token_expires_at),
    };
  }
}
