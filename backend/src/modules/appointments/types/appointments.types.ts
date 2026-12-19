import type { AppointmentStatus } from "../../../shared/enums/appointment-status.enum";
import type { ConfirmationStatus } from "../../../shared/enums/confirmation-status.enum";
import type { PatientConfirmationStatus } from "../constants/appointments.constants";

export interface AppointmentRepositoryRecord {
  appointment_id: number;
  clinic_id: number;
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
  patient_action_token: string | null;
  patient_action_token_expires_at: string | null;
  patient_confirmation_status: PatientConfirmationStatus;
  patient_confirmed_at: string | null;
  patient_cancelled_at: string | null;
  patient_reschedule_requested_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppointmentsListRepositoryRow extends AppointmentsOperationalFields {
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
  patient_confirmation_status: PatientConfirmationStatus;
  location_id: number | null;
  location_name: string | null;
  location_city: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppointmentsOperationalFields {
  doctor_sheet_printed_at: string | null;
  paid_card: number;
  paid_cash: number;
  paid_total: number;
  paid_transfer: number;
  results_saved_at: string | null;
  services_total: number;
  in_cabinet_at: string | null;
  consult_finalized_at: string | null;
  results_finalized_at: string | null;
  paid_at: string | null;
}

export interface AppointmentPatientActionRepositoryRecord extends AppointmentRepositoryRecord {
  patient_email: string | null;
  latest_email_message_id: number | null;
}