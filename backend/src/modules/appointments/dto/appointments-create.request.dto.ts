export interface AppointmentsNewPatientDto {
  patient_display_name: string;
  /** MED-UX-WIZ-018: opțional la programare — se poate completa când pacientul ajunge la recepție. */
  cnp?: string | null;
  city: string;
  phone_number: string;
}

export interface AppointmentsCreateRequestDto {
  doctor_id: number;
  patient_id?: number | null;
  new_patient?: AppointmentsNewPatientDto | null;
  start_date_time: string;
  end_date_time: string;
  appointment_notes?: string | null;
  hold_id?: number | null;
  /**
   * MED-LOC-002: locatia in care se face programarea. Obligatorie in practica atunci cand
   * medicul are program in mai multe locatii in aceeasi zi - altfel serverul o deduce si poate
   * alege alta locatie decat cea afisata receptionistului.
   */
  location_id?: number | null;
}