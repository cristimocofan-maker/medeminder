export interface AvailabilitySlot {
  start_date_time: string;
  end_date_time: string;
  /** MED-LOC-003: locatia in care se tine programul acestui slot (null = clinica fara locatii). */
  location_id: number | null;
  /** MED-TZ-001: ora locala (in fusul clinicii), gata de rostit de agentul vocal. */
  start_time_label?: string;
  end_time_label?: string;
  /** MED-VOICE-TEXT-001: ziua si ora deja scrise in cuvinte, cu genul corect. */
  spoken_date?: string;
  spoken_time?: string;
  /** MED-TZ-001: data locala in format DD.MM.YYYY. */
  date_label?: string;
  /** MED-TZ-002: eticheta gata de rostit, ex. "vineri, 30 octombrie 2026, ora 15:10". */
  spoken_label?: string;
}

export interface AvailabilityResult {
  clinic_id: number;
  doctor_id: number;
  date: string;
  timezone: string;
  weekday: number;
  duration_minutes: number;
  /** Locatia ceruta explicit (null = toate locatiile). */
  location_id: number | null;
  slots: AvailabilitySlot[];
  /**
   * PROCTOHELP-011: starea calendarului extern pentru aceasta citire.
   * "unavailable" = medicul are Google Calendar conectat, dar nu a putut fi citit -> sloturile NU sunt
   * raportate ca libere, iar consumatorul primeste o stare tehnica explicita.
   */
  calendar_status?: "ok" | "not_connected" | "unavailable" | null;
  /** MED-SCHED-NWD-001: ziua este nelucratoare (sarbatoare legala / inchidere de clinica). */
  non_working_day?: boolean;
  non_working_name?: string | null;
  /** MED-SCHED-OFF-001: medicul are zi libera / concediu in ziua ceruta. */
  doctor_day_off?: boolean;
}

export interface AvailabilityOccupancyRow {
  doctor_id: number | string;
  start_date_time: string;
  end_date_time: string;
}

export interface AvailabilityScheduleWindow {
  start_minutes: number;
  end_minutes: number;
  duration_minutes: number;
  /** MED-SLOT-001: pasul grilei (SlotDuration-ul medicului, din MedSoft); implicit = durata programarii. */
  step_minutes: number;
  location_id: number | null;
}
