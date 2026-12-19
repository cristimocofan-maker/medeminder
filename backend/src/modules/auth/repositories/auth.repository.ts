import type { DatabaseClient } from "../../../shared/types/database.types";
import type { AuthUserRecord } from "../types/auth.types";
import { authGetByEmailQuery, authGetDoctorInClinicQuery, authSetUserDoctorQuery } from "./auth.queries";

export class AuthRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  /** MED-RBAC-005: medicul din clinica contului (null dacă nu există / e din altă clinică). */
  async getDoctorInClinic(clinicId: number, doctorId: number): Promise<{ doctor_id: number; is_active: boolean } | null> {
    const result = await this.databaseClient.query<{ doctor_id: number | string; is_active: boolean }>(
      authGetDoctorInClinicQuery,
      [doctorId, clinicId],
    );

    if (result.rowCount === 0) {
      return null;
    }

    const row = result.rows[0];

    return { doctor_id: Number(row.doctor_id), is_active: Boolean(row.is_active) };
  }

  /** MED-RBAC-005: salvează `users.doctor_id` pentru contul dat (false dacă rândul nu e al lui). */
  async setUserDoctor(userId: number, clinicId: number, doctorId: number | null): Promise<boolean> {
    const result = await this.databaseClient.query(authSetUserDoctorQuery, [userId, clinicId, doctorId]);

    return (result.rowCount ?? 0) > 0;
  }

  async getByEmail(email: string): Promise<AuthUserRecord | null> {
    const result = await this.databaseClient.query<AuthUserRecord>(authGetByEmailQuery, [email]);

    if (result.rowCount === 0) {
      return null;
    }

    const row = result.rows[0];

    return {
      user_id: Number(row.user_id),
      clinic_id: Number(row.clinic_id),
      email: row.email,
      password_hash: row.password_hash,
      user_role_label: row.user_role_label,
      is_active: Boolean(row.is_active),
      is_super_admin: Boolean(row.is_super_admin),
      // MED-RBAC-002: null cand contul nu este legat de un medic.
      doctor_id: row.doctor_id === null || row.doctor_id === undefined ? null : Number(row.doctor_id),
    };
  }
}