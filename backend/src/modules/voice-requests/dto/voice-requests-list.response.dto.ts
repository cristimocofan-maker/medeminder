export interface VoiceRequestsListItemDto {
  voice_request_id: number;
  caller_name: string;
  caller_phone_masked: string;
  /** Numarul complet al apelantului, pentru apelare inapoi de la receptie. */
  caller_phone: string;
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
  /** Ce a cerut pacientul si de ce nu s-a putut rezolva in apel (scris de agent). */
  notes: string | null;
}

export interface VoiceRequestsListResponseDto {
  items: VoiceRequestsListItemDto[];
  total_count: number;
  page: number;
  page_size: number;
  new_count: number;
}
