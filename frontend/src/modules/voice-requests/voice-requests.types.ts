export interface VoiceRequestListItem {
  voice_request_id: number;
  caller_name: string;
  caller_phone_masked: string;
  /** Numarul complet al apelantului. */
  caller_phone: string;
  /** MED-UX-WIZ-001: medicul cerut in apel (pentru pre-completarea wizardului). */
  requested_doctor_id?: number | null;
  /** MED-UX-WIZ-001: serviciul cerut in apel. */
  requested_service_id?: number | null;
  /** MED-UX-WIZ-001: locatia cererii. */
  location_id?: number | null;
  requested_service_name: string | null;
  requested_doctor_name: string | null;
  preferred_from: string | null;
  preferred_to: string | null;
  created_at: string;
  status: string;
  /** Programarea rezultata din apel (null daca apelul nu s-a finalizat cu programare). */
  appointment_id: number | null;
  appointment_status: string | null;
  appointment_start_date_time: string | null;
  handled_by_user_id: number | null;
  handled_by_user_email: string | null;
  handled_at: string | null;
  rejection_reason: string | null;
  /** Ce a cerut pacientul si de ce nu s-a rezolvat in apel (scris de agent). */
  notes: string | null;
}

export interface VoiceRequestsListResponse {
  items: VoiceRequestListItem[];
  total_count: number;
  page: number;
  page_size: number;
  new_count: number;
}

export interface VoiceRequestDetails {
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

export type VoiceRequestTargetStatus = "preluat" | "refuzat" | "anulat";

export interface VoiceRequestStatusUpdatePayload {
  status: VoiceRequestTargetStatus;
  rejection_reason?: string;
}

export interface VoiceRequestsListParams {
  page: number;
  page_size: number;
  status?: string;
  created_from?: string;
  created_to?: string;
  /** MED-CALLS-005: "oldest" = cererea cea mai veche prima. */
  sort?: "newest" | "oldest";
}
