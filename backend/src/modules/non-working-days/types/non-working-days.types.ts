/** MED-SCHED-NWD-001: zile nelucratoare (sarbatori legale + zile inchise de clinica). */

export interface NonWorkingDayEntryDto {
  non_working_day_id: number;
  day_date: string;
  name: string;
  /** null = toata clinica */
  location_id: number | null;
  /** true = exceptie: clinica/locatia LUCRĂ in ziua aceea */
  is_working_day: boolean;
}

export interface LegalHolidayDto {
  day_date: string;
  name: string;
  /** true daca exista deja o exceptie „deschis” pe toata clinica pentru ziua respectiva */
  is_open_in_clinic: boolean;
}

export interface NonWorkingDaysListDto {
  from: string;
  to: string;
  legal_holidays: LegalHolidayDto[];
  entries: NonWorkingDayEntryDto[];
}

export interface NonWorkingDayCreateDto {
  day_date?: string;
  name?: string;
  location_id?: number | null;
  is_working_day?: boolean;
}

/**
 * Calendarul efectiv al zilelor inchise, folosit de disponibilitate si de agentul vocal.
 * Construit o singura data pe cerere, pentru un interval de date.
 */
export interface NonWorkingCalendar {
  /** Ziua este inchisa pentru locatia data (null = fara locatie specifica)? */
  isClosed(dateIso: string, locationId: number | null): boolean;
  /** Numele motivului (sarbatoare / inchidere), daca ziua este inchisa. */
  nameOf(dateIso: string, locationId: number | null): string | null;
}
