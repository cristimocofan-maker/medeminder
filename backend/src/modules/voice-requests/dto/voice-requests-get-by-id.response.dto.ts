export interface VoiceRequestsGetByIdResponseDto {
  voice_request_id: number;
  caller_name: string;
  caller_phone: string;
  requested_service_name: string | null;
  requested_doctor_name: string | null;
  preferred_from: string | null;
  preferred_to: string | null;
  notes: string | null;
  status: string;
  call_reference: string | null;
  agent_id: string | null;
  source: string;
  /** Programarea rezultata din apel (null daca apelul nu s-a finalizat cu programare). */
  appointment_id: number | null;
  appointment_status: string | null;
  appointment_start_date_time: string | null;
  handled_by_user_id: number | null;
  handled_by_user_email: string | null;
  handled_at: string | null;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
}
