export interface CreateOrUpdateDoctorScheduleDto {
  location_id: number;
  start_time: string;
  end_time: string;
  appointment_duration_minutes: number;
  is_active: boolean;
  /**
   * MED-SCHED-REC-001: recurenta programului.
   * Implicit 1 = in fiecare saptamana. 2..12 = din N in N saptamani (cere recurrence_anchor_date).
   */
  recurrence_weeks?: number;
  /** Data primei aparitii (YYYY-MM-DD), in aceeasi zi a saptamanii ca `weekday`. */
  recurrence_anchor_date?: string | null;
  /** 1..4 = a N-a <zi> din luna; 5 = ultima <zi> din luna. Exclusiv cu recurrence_weeks > 1. */
  recurrence_month_week?: number | null;
}