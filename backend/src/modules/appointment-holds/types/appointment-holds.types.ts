import type { AppointmentHoldStatus } from "../constants/appointment-holds.constants";

export interface AppointmentHoldRecord {
  hold_id: number;
  clinic_id: number;
  doctor_id: number;
  start_date_time: string;
  end_date_time: string;
  hold_key: string;
  created_by_user_id: number;
  status: AppointmentHoldStatus;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface AppointmentHoldCreateParams {
  clinic_id: number;
  doctor_id: number;
  start_date_time: string;
  end_date_time: string;
  hold_key: string;
  created_by_user_id: number;
  ttl_seconds: number;
}

export interface AppointmentConflictCheckParams {
  clinic_id: number;
  doctor_id: number;
  start_date_time: string;
  end_date_time: string;
  exclude_appointment_id?: number;
  exclude_hold_id?: number;
}
