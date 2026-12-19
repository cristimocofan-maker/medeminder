export interface DoctorScheduleDayResponseDto {
  doctor_schedule_id: number;
  clinic_id: number;
  doctor_id: number;
  /** MED-LOC-001: locatia (punctul de lucru) in care se tine programul. */
  location_id: number;
  weekday: number;
  start_time: string;
  end_time: string;
  appointment_duration_minutes: number;
  is_active: boolean;
  /** MED-SCHED-REC-001: 1 = in fiecare saptamana; 2..12 = din N in N saptamani. */
  recurrence_weeks: number;
  /** Data primei aparitii (YYYY-MM-DD) sau null. */
  recurrence_anchor_date: string | null;
  /** 1..4 = a N-a <zi> din luna; 5 = ultima <zi> din luna; null = fara regula lunara. */
  recurrence_month_week: number | null;
  created_at: string;
  updated_at: string;
}

export interface DoctorSchedulesResponseDto {
  doctor_id: number;
  schedules: DoctorScheduleDayResponseDto[];
}