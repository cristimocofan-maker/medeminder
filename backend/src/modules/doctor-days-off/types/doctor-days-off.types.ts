/** MED-SCHED-OFF-001: zilele libere / de concediu ale medicului (nu se fac programari). */

export interface DoctorDayOffDto {
  doctor_day_off_id: number;
  doctor_id: number;
  day_date: string;
  name: string;
}

export interface DoctorDaysOffListDto {
  doctor_id: number;
  from: string;
  to: string;
  days: DoctorDayOffDto[];
}

export interface DoctorDayOffCreateDto {
  doctor_id?: number;
  day_date?: string;
  name?: string;
}
