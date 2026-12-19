import type {
  VoiceRequestsGetByIdResponseDto,
} from "../dto/voice-requests-get-by-id.response.dto";
import type {
  VoiceRequestsListItemDto,
  VoiceRequestsListResponseDto,
} from "../dto/voice-requests-list.response.dto";
import { maskPhoneNumber } from "../../voice/mappers/voice.mapper";
import type { VoiceRequestsRepositoryRow } from "../types/voice-requests.types";

export class VoiceRequestsMapper {
  toListItem(row: VoiceRequestsRepositoryRow): VoiceRequestsListItemDto {
    return {
      voice_request_id: row.voice_request_id,
      caller_name: row.caller_name,
      caller_phone_masked: maskPhoneNumber(row.caller_phone),
      caller_phone: row.caller_phone,
      requested_doctor_id: row.requested_doctor_id,
      requested_service_id: row.requested_service_id,
      location_id: row.location_id,
      requested_service_name: row.requested_service_name,
      requested_doctor_name: row.requested_doctor_name,
      preferred_from: row.preferred_from,
      preferred_to: row.preferred_to,
      created_at: row.created_at,
      status: row.status,
      appointment_id: row.appointment_id,
      appointment_status: row.appointment_status,
      appointment_start_date_time: row.appointment_start_date_time,
      handled_by_user_id: row.handled_by_user_id,
      handled_by_user_email: row.handled_by_user_email,
      handled_at: row.handled_at,
      rejection_reason: row.rejection_reason,
      notes: row.notes,
    };
  }

  toListResponse(
    rows: VoiceRequestsRepositoryRow[],
    totalCount: number,
    page: number,
    pageSize: number,
    newCount: number,
  ): VoiceRequestsListResponseDto {
    return {
      items: rows.map((row) => this.toListItem(row)),
      total_count: totalCount,
      page,
      page_size: pageSize,
      new_count: newCount,
    };
  }

  toGetByIdResponse(row: VoiceRequestsRepositoryRow): VoiceRequestsGetByIdResponseDto {
    return {
      voice_request_id: row.voice_request_id,
      caller_name: row.caller_name,
      caller_phone: row.caller_phone,
      requested_service_name: row.requested_service_name,
      requested_doctor_name: row.requested_doctor_name,
      preferred_from: row.preferred_from,
      preferred_to: row.preferred_to,
      notes: row.notes,
      status: row.status,
      call_reference: row.call_reference,
      agent_id: row.agent_id,
      source: row.source,
      appointment_id: row.appointment_id,
      appointment_status: row.appointment_status,
      appointment_start_date_time: row.appointment_start_date_time,
      handled_by_user_id: row.handled_by_user_id,
      handled_by_user_email: row.handled_by_user_email,
      handled_at: row.handled_at,
      rejection_reason: row.rejection_reason,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }
}
