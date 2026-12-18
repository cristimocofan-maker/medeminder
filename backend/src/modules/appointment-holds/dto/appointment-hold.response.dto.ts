export interface AppointmentHoldResponseDto {
  hold_id: number;
  doctor_id: number;
  start_date_time: string;
  end_date_time: string;
  status: string;
  expires_at: string;
  created_at: string;
  remaining_seconds: number;
}
