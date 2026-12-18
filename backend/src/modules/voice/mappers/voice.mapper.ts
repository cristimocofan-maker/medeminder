import type {
  VoiceIntakeCreateResponseDto,
  VoiceIntakeGetByIdResponseDto,
} from "../dto/voice-intake.response.dto";
import type { VoiceRequestRepositoryRecord } from "../types/voice.types";

export const maskPhoneNumber = (phoneNumber: string): string => {
  const trimmed = phoneNumber.trim();

  if (trimmed.length <= 4) {
    return "***";
  }

  return `${"*".repeat(Math.max(trimmed.length - 7, 0))}${trimmed.slice(-4)}`;
};

export class VoiceMapper {
  toVoiceIntakeCreateResponseDto(
    record: VoiceRequestRepositoryRecord,
    duplicate: boolean,
  ): VoiceIntakeCreateResponseDto {
    return {
      voice_request_id: record.voice_request_id,
      clinic_id: record.clinic_id,
      request_key: record.request_key,
      status: record.status,
      source: record.source,
      duplicate,
      created_at: record.created_at,
    };
  }

  toVoiceIntakeGetByIdResponseDto(record: VoiceRequestRepositoryRecord): VoiceIntakeGetByIdResponseDto {
    return {
      voice_request_id: record.voice_request_id,
      clinic_id: record.clinic_id,
      request_key: record.request_key,
      status: record.status,
      source: record.source,
      agent_id: record.agent_id,
      call_reference: record.call_reference,
      caller_name: record.caller_name,
      caller_phone: record.caller_phone,
      caller_phone_masked: maskPhoneNumber(record.caller_phone),
      requested_service_id: record.requested_service_id,
      requested_doctor_id: record.requested_doctor_id,
      preferred_from: record.preferred_from,
      preferred_to: record.preferred_to,
      notes: record.notes,
      appointment_id: record.appointment_id,
      created_at: record.created_at,
      updated_at: record.updated_at,
    };
  }
}
