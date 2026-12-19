import type { PaginatedResponse } from "../../shared/types/api";

export type AppointmentStatus = "Programată" | "Confirmată" | "Cerere de reprogramare" | "Anulată" | "Finalizată";
export type ConfirmationStatus = "Răspuns DA" | "Răspuns NU" | "Răspuns REPROGRAMEAZĂ" | "Fără răspuns";

export interface AppointmentListItem {
  appointment_id: number;
  doctor_id: number;
  doctor_display_name: string;
  patient_id: number;
  patient_display_name: string;
  location_id?: number | null;
  location_name?: string | null;
  location_city?: string | null;
  appointment_status: AppointmentStatus;
  confirmation_status: ConfirmationStatus;
  start_date_time: string;
  end_date_time: string;
  appointment_notes: string | null;
  checked_in_at: string | null;
  in_cabinet_at: string | null;
  consult_finalized_at: string | null;
  results_finalized_at: string | null;
  results_finalized_by_user_id: number | null;
  paid_at: string | null;
  doctor_sheet_printed_at: string | null;
  services_total: number;
  paid_cash: number;
  paid_card: number;
  paid_transfer: number;
  paid_total: number;
  results_saved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppointmentDetails extends AppointmentListItem {}

export interface AppointmentMutationPayload {
  doctor_id: number;
  patient_id: number;
  start_date_time: string;
  end_date_time: string;
  appointment_notes?: string | null;
}

export interface AppointmentHoldPayload {
  doctor_id: number;
  start_date_time: string;
  end_date_time: string;
}

export interface AppointmentHold {
  hold_id: number;
  doctor_id: number;
  start_date_time: string;
  end_date_time: string;
  status: string;
  expires_at: string;
  created_at: string;
  remaining_seconds: number;
}

export interface AppointmentNewPatientPayload {
  patient_display_name: string;
  cnp: string;
  city: string;
  phone_number: string;
}

export type AppointmentCreatePayload = Omit<AppointmentMutationPayload, "patient_id"> & {
  patient_id?: number;
  hold_id?: number | null;
  new_patient?: AppointmentNewPatientPayload | null;
  /** MED-VOICE-REQ-005: cererea vocală din care vine programarea (se inchide la creare). */
  voice_request_id?: number | null;
};

export interface AppointmentDoctorOption {
  doctor_id: number;
  doctor_display_name: string;
  is_active: boolean;
}

export interface AppointmentPatientOption {
  patient_id: number;
  patient_display_name: string;
  is_active: boolean;
}

export interface AppointmentsListParams {
  page: number;
  page_size: number;
  appointment_id?: number;
  doctor_id?: number;
  patient_id?: number;
  location_id?: number;
  start_date_time_from?: string;
  start_date_time_to?: string;
  sort_by?: "appointment_id" | "start_date_time" | "doctor_id" | "patient_id" | "appointment_status" | "created_at";
  sort_direction?: "asc" | "desc";
}

export type AppointmentsListResponse = PaginatedResponse<AppointmentListItem>;
/** MED-SCALE-001: agregare pe locatie/medic pentru dashboardul de retea. */
export interface AppointmentsSummaryRow {
  group_id: number | null;
  group_name: string;
  group_city: string | null;
  total: number;
  confirmed: number;
  pending: number;
  cancelled: number;
  checked_in: number;
}

export interface AppointmentsSummaryResponse {
  from: string;
  to: string;
  group_by: "location" | "doctor";
  rows: AppointmentsSummaryRow[];
}
