import type { AppointmentStatus } from "../../../shared/enums/appointment-status.enum";
import type { ConfirmationStatus } from "../../../shared/enums/confirmation-status.enum";

export interface AppointmentsListItemDto {
  appointment_id: number;
  doctor_id: number;
  doctor_display_name: string;
  patient_id: number;
  patient_display_name: string;
  /** Locatia (punctul de lucru) programarii; null pentru programarile vechi. */
  location_id: number | null;
  location_name: string | null;
  location_city: string | null;
  appointment_status: AppointmentStatus;
  confirmation_status: ConfirmationStatus;
  start_date_time: string;
  end_date_time: string;
  appointment_notes: string | null;
  checked_in_at: string | null;
  doctor_sheet_printed_at: string | null;
  services_total: number;
  paid_cash: number;
  paid_card: number;
  paid_transfer: number;
  paid_total: number;
  results_saved_at: string | null;
  in_cabinet_at: string | null;
  consult_finalized_at: string | null;
  results_finalized_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppointmentsListResponseDto {
  items: AppointmentsListItemDto[];
  total_count: number;
  page: number;
  page_size: number;
}