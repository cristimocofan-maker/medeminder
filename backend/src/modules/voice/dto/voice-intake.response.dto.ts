export interface VoiceIntakeCreateResponseDto {
  voice_request_id: number;
  clinic_id: number;
  request_key: string;
  status: string;
  source: string;
  duplicate: boolean;
  created_at: string;
}

export interface VoiceIntakeGetByIdResponseDto {
  voice_request_id: number;
  clinic_id: number;
  request_key: string;
  status: string;
  source: string;
  agent_id: string | null;
  call_reference: string | null;
  caller_name: string;
  caller_phone: string;
  caller_phone_masked: string;
  requested_service_id: number | null;
  requested_doctor_id: number | null;
  preferred_from: string | null;
  preferred_to: string | null;
  notes: string | null;
  appointment_id: number | null;
  created_at: string;
  updated_at: string;
}
