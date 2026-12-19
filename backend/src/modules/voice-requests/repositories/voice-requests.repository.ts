import type { DatabaseClient } from "../../../shared/types/database.types";
import { VOICE_REQUESTS_NEW_STATUS } from "../constants/voice-requests.constants";
import type {
  VoiceRequestsListRepositoryParams,
  VoiceRequestsRepositoryRow,
  VoiceRequestsStatusTransitionParams,
  VoiceRequestsUserRoleRecord,
} from "../types/voice-requests.types";
import {
  voiceRequestByIdQuery,
  voiceRequestTransitionStatusQuery,
  voiceRequestsClinicIsActiveQuery,
  voiceRequestsCountByFiltersQuery,
  voiceRequestsCountByStatusQuery,
  voiceRequestsListByFiltersQuery,
  voiceRequestsUserRoleQuery,
} from "./voice-requests.queries";

interface VoiceRequestRawRow {
  voice_request_id: number | string;
  caller_name: string;
  caller_phone: string;
  /** MED-UX-WIZ-001: id-urile cererii (pentru pre-completarea wizardului). */
  requested_doctor_id?: number | string | null;
  requested_service_id?: number | string | null;
  location_id?: number | string | null;
  requested_service_name: string | null;
  requested_doctor_name: string | null;
  preferred_from: Date | string | null;
  preferred_to: Date | string | null;
  notes: string | null;
  status: string;
  call_reference: string | null;
  agent_id: string | null;
  source: string;
  appointment_id?: number | string | null;
  appointment_status?: string | null;
  appointment_start_date_time?: Date | string | null;
  handled_by_user_id: number | string | null;
  handled_by_user_email?: string | null;
  handled_at: Date | string | null;
  rejection_reason: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const toIsoString = (value: Date | string | null): string | null => {
  if (value === null) {
    return null;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
};

const toNumberOrNull = (value: number | string | null): number | null => {
  if (value === null) {
    return null;
  }

  return Number(value);
};

const mapRow = (row: VoiceRequestRawRow): VoiceRequestsRepositoryRow => {
  return {
    voice_request_id: Number(row.voice_request_id),
    caller_name: row.caller_name,
    caller_phone: row.caller_phone,
    requested_doctor_id: toNumberOrNull(row.requested_doctor_id ?? null),
    requested_service_id: toNumberOrNull(row.requested_service_id ?? null),
    location_id: toNumberOrNull(row.location_id ?? null),
    requested_service_name: row.requested_service_name,
    requested_doctor_name: row.requested_doctor_name,
    preferred_from: toIsoString(row.preferred_from),
    preferred_to: toIsoString(row.preferred_to),
    notes: row.notes,
    status: row.status,
    call_reference: row.call_reference,
    agent_id: row.agent_id,
    source: row.source,
    appointment_id: toNumberOrNull(row.appointment_id ?? null),
    appointment_status: row.appointment_status ?? null,
    appointment_start_date_time: toIsoString(row.appointment_start_date_time ?? null),
    handled_by_user_id: toNumberOrNull(row.handled_by_user_id ?? null),
    handled_by_user_email: row.handled_by_user_email ?? null,
    handled_at: toIsoString(row.handled_at ?? null),
    rejection_reason: row.rejection_reason ?? null,
    created_at: toIsoString(row.created_at) ?? "",
    updated_at: toIsoString(row.updated_at) ?? "",
  };
};

export class VoiceRequestsRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async listByFilters(params: VoiceRequestsListRepositoryParams): Promise<VoiceRequestsRepositoryRow[]> {
    const result = await this.databaseClient.query<VoiceRequestRawRow>(voiceRequestsListByFiltersQuery, [
      params.clinic_id,
      params.status ?? null,
      params.created_from ?? null,
      params.created_to ?? null,
      params.limit,
      params.offset,
      params.sort ?? null,
    ]);

    return result.rows.map(mapRow);
  }

  async countByFilters(params: VoiceRequestsListRepositoryParams): Promise<number> {
    const result = await this.databaseClient.query<{ total_count: number }>(voiceRequestsCountByFiltersQuery, [
      params.clinic_id,
      params.status ?? null,
      params.created_from ?? null,
      params.created_to ?? null,
    ]);

    return result.rows.length === 0 ? 0 : Number(result.rows[0].total_count);
  }

  async countNewRequests(clinicId: number): Promise<number> {
    const result = await this.databaseClient.query<{ status_count: number }>(voiceRequestsCountByStatusQuery, [
      clinicId,
      VOICE_REQUESTS_NEW_STATUS,
    ]);

    return result.rows.length === 0 ? 0 : Number(result.rows[0].status_count);
  }

  async getByVoiceRequestIdAndClinicId(
    voiceRequestId: number,
    clinicId: number,
  ): Promise<VoiceRequestsRepositoryRow | null> {
    const result = await this.databaseClient.query<VoiceRequestRawRow>(voiceRequestByIdQuery, [
      voiceRequestId,
      clinicId,
    ]);

    if (result.rows.length === 0) {
      return null;
    }

    return mapRow(result.rows[0]);
  }

  /** Trecere de status atomica: returneaza true doar daca aceasta tranzactie a
   *  modificat randul (statusul anterior era unul dintre cele permise). */
  async transitionStatus(params: VoiceRequestsStatusTransitionParams): Promise<boolean> {
    const result = await this.databaseClient.query<{ voice_request_id: number | string }>(
      voiceRequestTransitionStatusQuery,
      [
        params.voice_request_id,
        params.clinic_id,
        params.allowed_from_statuses,
        params.next_status,
        params.handled_by_user_id,
        params.rejection_reason,
      ],
    );

    return result.rowCount === 1;
  }

  async getUserRoleLabel(userId: number, clinicId: number): Promise<VoiceRequestsUserRoleRecord | null> {
    if (userId <= 0) {
      return null;
    }

    const result = await this.databaseClient.query<{ user_role_label: string; is_active: boolean }>(
      voiceRequestsUserRoleQuery,
      [userId, clinicId],
    );

    if (result.rows.length === 0) {
      return null;
    }

    return {
      user_role_label: String(result.rows[0].user_role_label),
      is_active: Boolean(result.rows[0].is_active),
    };
  }

  async clinicIsActive(clinicId: number): Promise<boolean | null> {
    const result = await this.databaseClient.query<{ is_active: boolean }>(voiceRequestsClinicIsActiveQuery, [clinicId]);

    if (result.rows.length === 0) {
      return null;
    }

    return Boolean(result.rows[0].is_active);
  }
}
