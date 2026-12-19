export type VoiceRequestStatus = "nou" | "preluat" | "confirmat" | "refuzat" | "anulat" | "expirat";

export interface VoiceRequestsListRequestDto {
  page?: number;
  page_size?: number;
  status?: VoiceRequestStatus;
  created_from?: string;
  created_to?: string;
  /** MED-CALLS-005: "oldest" aduce cererea cea mai veche prima. */
  sort?: "newest" | "oldest";
}

export interface VoiceRequestsListRepositoryParams {
  clinic_id: number;
  status?: VoiceRequestStatus | undefined;
  created_from?: string | undefined;
  created_to?: string | undefined;
  sort?: "newest" | "oldest" | undefined;
  limit: number;
  offset: number;
}

export interface VoiceRequestsRepositoryRow {
  voice_request_id: number;
  caller_name: string;
  caller_phone: string;
  /** MED-UX-WIZ-001: medicul cerut explicit in apel (null daca pacientul nu a cerut unul). */
  requested_doctor_id: number | null;
  /** MED-UX-WIZ-001: serviciul cerut explicit in apel. */
  requested_service_id: number | null;
  /** MED-UX-WIZ-001: locatia cerută / dedusă din apel. */
  location_id: number | null;
  requested_service_name: string | null;
  requested_doctor_name: string | null;
  preferred_from: string | null;
  preferred_to: string | null;
  notes: string | null;
  status: string;
  call_reference: string | null;
  agent_id: string | null;
  source: string;
  /** Legatura cu programarea creata in urma apelului (null daca apelul nu s-a finalizat cu programare). */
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

export interface VoiceRequestsStatusUpdateRequestDto {
  status: VoiceRequestStatus;
  rejection_reason?: string;
}

export interface VoiceRequestsStatusTransitionParams {
  voice_request_id: number;
  clinic_id: number;
  allowed_from_statuses: readonly string[];
  next_status: VoiceRequestStatus;
  handled_by_user_id: number;
  rejection_reason: string | null;
}

export interface VoiceRequestsUserRoleRecord {
  user_role_label: string;
  is_active: boolean;
}
