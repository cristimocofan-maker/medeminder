import type { AppointmentStatus } from "../../../shared/enums/appointment-status.enum";
import type { ConfirmationStatus } from "../../../shared/enums/confirmation-status.enum";

export interface AppointmentsGetByIdResponseDto {
  appointment_id: number;
  doctor_id: number;
  doctor_display_name: string;
  patient_id: number;
  patient_display_name: string;
  appointment_status: AppointmentStatus;
  confirmation_status: ConfirmationStatus;
  start_date_time: string;
  end_date_time: string;
  appointment_notes: string | null;
  checked_in_at: string | null;
  doctor_sheet_printed_at: string | null;
  in_cabinet_at: string | null;
  consult_finalized_at: string | null;
  results_finalized_at: string | null;
  results_finalized_by_user_id: number | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}