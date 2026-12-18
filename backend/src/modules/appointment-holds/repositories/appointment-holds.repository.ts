import type { DatabaseClient, TransactionalDatabaseClient } from "../../../shared/types/database.types";
import { appointmentsOverlappingCountQuery } from "../../appointments/repositories/appointments.queries";
import type { AppointmentHoldStatus } from "../constants/appointment-holds.constants";
import type { AppointmentConflictCheckParams, AppointmentHoldRecord } from "../types/appointment-holds.types";
import {
  activeHoldsListQuery,
  advisoryLockQuery,
  expireElapsedHoldsQuery,
  holdAbandonQuery,
  holdByKeyQuery,
  holdByIdForUpdateQuery,
  holdByIdQuery,
  holdCommitQuery,
  holdExtendQuery,
  holdInsertQuery,
  holdsOverlapCountQuery,
  userRoleQuery,
} from "./appointment-holds.queries";

interface HoldRawRow {
  hold_id: number | string;
  clinic_id: number | string;
  doctor_id: number | string;
  start_date_time: Date | string;
  end_date_time: Date | string;
  hold_key: string;
  created_by_user_id: number | string;
  status: string;
  expires_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

const toIso = (value: Date | string): string => {
  if (value instanceof Date) {
    return value.toISOString();
  }

  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
};

const mapHold = (row: HoldRawRow): AppointmentHoldRecord => {
  return {
    hold_id: Number(row.hold_id),
    clinic_id: Number(row.clinic_id),
    doctor_id: Number(row.doctor_id),
    start_date_time: toIso(row.start_date_time),
    end_date_time: toIso(row.end_date_time),
    hold_key: row.hold_key,
    created_by_user_id: Number(row.created_by_user_id),
    status: row.status as AppointmentHoldStatus,
    expires_at: toIso(row.expires_at),
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
};

export class AppointmentHoldsRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  /** Executa operatia in tranzactie (advisory transaction lock traieste pana la COMMIT). */
  async inTransaction<TResult>(operation: (client: TransactionalDatabaseClient) => Promise<TResult>): Promise<TResult> {
    if (this.databaseClient.withTransaction === undefined) {
      throw new Error("Clientul de baza de date nu suporta tranzactii.");
    }

    return this.databaseClient.withTransaction(operation);
  }

  async acquireDoctorLock(client: TransactionalDatabaseClient, clinicId: number, doctorId: number): Promise<void> {
    await client.query(advisoryLockQuery, [`appointment-doctor:${clinicId}:${doctorId}`]);
  }

  async expireElapsedHolds(client: TransactionalDatabaseClient, clinicId: number, doctorId: number): Promise<number> {
    const result = await client.query(expireElapsedHoldsQuery, [clinicId, doctorId]);

    return result.rowCount;
  }

  async countConflictingAppointments(
    client: TransactionalDatabaseClient,
    params: AppointmentConflictCheckParams,
  ): Promise<number> {
    const result = await client.query<{ total_count: number }>(appointmentsOverlappingCountQuery, [
      params.clinic_id,
      params.doctor_id,
      params.exclude_appointment_id ?? null,
      params.start_date_time,
      params.end_date_time,
    ]);

    return result.rows.length === 0 ? 0 : Number(result.rows[0].total_count);
  }
  async countConflictingHolds(
    client: TransactionalDatabaseClient,
    params: AppointmentConflictCheckParams,
  ): Promise<number> {
    const result = await client.query<{ total_count: number }>(holdsOverlapCountQuery, [
      params.clinic_id,
      params.doctor_id,
      params.exclude_hold_id ?? null,
      params.start_date_time,
      params.end_date_time,
    ]);

    return result.rows.length === 0 ? 0 : Number(result.rows[0].total_count);
  }

  async insertHold(
    client: TransactionalDatabaseClient,
    params: {
      clinic_id: number;
      doctor_id: number;
      start_date_time: string;
      end_date_time: string;
      hold_key: string;
      created_by_user_id: number;
      ttl_seconds: number;
    },
  ): Promise<AppointmentHoldRecord> {
    const result = await client.query<HoldRawRow>(holdInsertQuery, [
      params.clinic_id,
      params.doctor_id,
      params.start_date_time,
      params.end_date_time,
      params.hold_key,
      params.created_by_user_id,
      String(params.ttl_seconds),
    ]);

    return mapHold(result.rows[0]);
  }

  async getByKey(clinicId: number, holdKey: string): Promise<AppointmentHoldRecord | null> {
    const result = await this.databaseClient.query<HoldRawRow>(holdByKeyQuery, [clinicId, holdKey]);

    return result.rows.length === 0 ? null : mapHold(result.rows[0]);
  }

  async getById(clinicId: number, holdId: number): Promise<AppointmentHoldRecord | null> {
    const result = await this.databaseClient.query<HoldRawRow>(holdByIdQuery, [holdId, clinicId]);

    return result.rows.length === 0 ? null : mapHold(result.rows[0]);
  }

  async getByIdForUpdate(
    client: TransactionalDatabaseClient,
    clinicId: number,
    holdId: number,
  ): Promise<AppointmentHoldRecord | null> {
    const result = await client.query<HoldRawRow>(holdByIdForUpdateQuery, [holdId, clinicId]);

    return result.rows.length === 0 ? null : mapHold(result.rows[0]);
  }

  async extendHold(clinicId: number, holdId: number, ttlSeconds: number, maxTotalSeconds: number): Promise<AppointmentHoldRecord | null> {
    const result = await this.databaseClient.query<HoldRawRow>(holdExtendQuery, [
      holdId,
      clinicId,
      String(ttlSeconds),
      String(maxTotalSeconds),
    ]);

    return result.rows.length === 0 ? null : mapHold(result.rows[0]);
  }

  async abandonHold(clinicId: number, holdId: number): Promise<AppointmentHoldRecord | null> {
    const result = await this.databaseClient.query<HoldRawRow>(holdAbandonQuery, [holdId, clinicId]);

    return result.rows.length === 0 ? null : mapHold(result.rows[0]);
  }

  async commitHold(client: TransactionalDatabaseClient, clinicId: number, holdId: number): Promise<boolean> {
    const result = await client.query(holdCommitQuery, [holdId, clinicId]);

    return result.rowCount === 1;
  }

  async listActiveHolds(
    clinicId: number,
    doctorId: number,
    dateFrom: string,
    dateTo: string,
  ): Promise<AppointmentHoldRecord[]> {
    const result = await this.databaseClient.query<HoldRawRow>(activeHoldsListQuery, [
      clinicId,
      doctorId,
      dateFrom,
      dateTo,
    ]);

    return result.rows.map(mapHold);
  }

  async getUserRoleLabel(userId: number, clinicId: number): Promise<{ user_role_label: string; is_active: boolean } | null> {
    if (userId <= 0) {
      return null;
    }

    const result = await this.databaseClient.query<{ user_role_label: string; is_active: boolean }>(userRoleQuery, [
      userId,
      clinicId,
    ]);

    if (result.rows.length === 0) {
      return null;
    }

    return { user_role_label: String(result.rows[0].user_role_label), is_active: Boolean(result.rows[0].is_active) };
  }
}
