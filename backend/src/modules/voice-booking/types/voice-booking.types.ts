export interface VoiceBookingIntentRecord {
  voice_request_id: number;
  clinic_id: number;
  request_key: string;
  payload_hash: string;
  caller_name: string;
  caller_phone: string;
  requested_doctor_id: number | null;
  location_id: number | null;
  preferred_from: string | null;
  preferred_to: string | null;
  status: string;
  appointment_id: number | null;
}

export interface VoiceBookingPatientRecord {
  patient_id: number;
  patient_display_name: string;
  phone_number: string | null;
}

export interface VoiceBookingHoldRecord {
  hold_id: number;
  clinic_id: number;
  doctor_id: number;
  hold_key: string;
  start_date_time: string;
  end_date_time: string;
  status: string;
  expires_at: string;
}

export interface VoiceBookingAppointmentRecord {
  appointment_id: number;
  clinic_id: number;
  doctor_id: number;
  doctor_display_name: string;
  /** MED-SMS-CONFIRM-001: specializarea medicului, pentru SMS-ul de confirmare. */
  specialization_name?: string | null;
  patient_id: number;
  patient_display_name: string;
  start_date_time: string;
  end_date_time: string;
  appointment_status: string;
  appointment_notes: string | null;
  /** MED-SMS-CONFIRM-001: locatia programarii (nume, adresa, oras) pentru SMS. */
  location_id?: number | null;
  location_name?: string | null;
  location_address?: string | null;
  location_city?: string | null;
}

export interface VoiceAvailabilitySlotDto {
  start_date_time: string;
  end_date_time: string;
  location_id: number | null;
  /** MED-VOICE-LOC-001: numele si orasul locatiei, ca agentul sa poata spune unde este ora. */
  location_name?: string | null;
  location_city?: string | null;
  /**
   * MED-VOICE-DOC-001: medicul caruia ii apartine ora.
   * Fara el, la o cerere pe specialitate agentul trebuia sa ghiceasca medicul la rezervare.
   */
  doctor_id?: number | null;
  doctor_name?: string | null;
  spoken_doctor?: string | null;
  /** PROCTOHELP-017: etichete si texte vorbite deja construite de backend. */
  start_time_label?: string;
  end_time_label?: string;
  date_label?: string;
  spoken_date?: string;
  spoken_time?: string;
  spoken_label?: string;
}

/** MED-VOICE-CITY-001: pe scurt, unde sunt locuri (ex. Craiova vineri 16:40 si 17:10). */
export interface VoiceAvailabilityCitySummaryDto {
  city: string | null;
  spoken_date: string;
  times: string[];
  /** MED-PROCTOHELP-009: medicii carora le apartin orele, ca rezumatul sa nu amestece medici. */
  doctor_names?: string[];
}

/** MED-PROCTOHELP-009: orele unei zile, separate pe medicul real. */
export interface VoiceAvailabilityDoctorTimesDto {
  doctor_id: number;
  doctor_name: string;
  times: string[];
}

/** MED-VOICE-CITY-002: o zi cu locuri libere in orasul cerut de client. */
export interface VoiceAvailabilityCityDayDto {
  city: string | null;
  date: string;
  spoken_date: string;
  times: string[];
  /** MED-PROCTOHELP-009: aceleasi ore, atribuite medicului care le are. */
  times_by_doctor?: VoiceAvailabilityDoctorTimesDto[];
}

/** MED-VOICE-CALENDAR-001: o zi din calendarul de doua saptamani. */
export interface VoiceAvailabilityCalendarDayDto {
  date: string;
  spoken_date: string;
  weekday: number;
  times: string[];
  cities: string[];
  /**
   * MED-VOICE-CALENDAR-002: orele pe fiecare oras din acea zi.
   * Fara ele, agentul lua orele primului oras si le spunea pentru altul.
   */
  times_by_city?: Array<{ city: string; times: string[] }>;
  /** MED-PROCTOHELP-009: orele pe fiecare medic din acea zi (fara amestec intre medici). */
  times_by_doctor?: VoiceAvailabilityDoctorTimesDto[];
}

export interface VoiceAvailabilityFasterAlternativeDto {
  city: string | null;
  location_id: number | null;
  doctor_id: number;
  date: string;
  spoken_date: string;
  start_time_label: string;
  spoken_time: string;
  start_date_time: string;
  duration_minutes: number;
}

/**
 * MED-MASTER-019: optiunea canonica de programare pentru un medic eligibil.
 * Lista medicilor vine din catalogul clinicii (DB), nu din primele sloturi libere.
 */
export interface VoiceAvailabilityDoctorOptionDto {
  doctor_id: number;
  doctor_name: string;
  spoken_doctor: string;
  specialization: string | null;
  clinic_id: number;
  location_id: number | null;
  location_name: string | null;
  city: string | null;
  available: boolean;
  date: string | null;
  date_label?: string | null;
  start_time_label?: string | null;
  spoken_date?: string | null;
  spoken_time?: string | null;
  start_date_time?: string | null;
  end_date_time?: string | null;
  duration_minutes?: number | null;
  /** Sloturile se calculeaza din program; in sistem nu exista un id de slot. */
  slot_id?: number | null;
  note_ro?: string | null;
}

/** MED-PROCTOHELP-009: o fereastra recurenta din programul medicului. */
/** PROCTOHELP-010: prima disponibilitate care respecta ziua saptamanii ceruta. */
export interface VoiceAvailabilityWeekdayOptionDto {
  doctor_id: number;
  doctor_name: string;
  location_id: number | null;
  location_name: string | null;
  city: string | null;
  date: string;
  spoken_date: string;
  start_time_label: string;
  spoken_time: string;
  start_date_time: string;
  end_date_time: string;
  duration_minutes: number;
}

/** PROCTOHELP-010: ce anume a fost verificat pentru preferinta de zi. */
/** PROCTOHELP-012: prima disponibilitate pentru fiecare zi recurenta a medicului ales. */
export interface VoiceAvailabilityDoctorDayDto {
  doctor_id: number;
  doctor_name: string;
  weekday: number;
  weekday_name: string;
  location_id: number | null;
  location_name: string | null;
  city: string | null;
  date: string;
  spoken_date: string;
  start_time_label: string;
  spoken_time: string;
  start_date_time: string;
  end_date_time: string;
  duration_minutes: number;
}

export interface VoiceAvailabilityWeekdaySearchDto {
  weekday: number;
  from_date: string;
  to_date: string;
  occurrences_checked: number;
  skipped_dates: string[];
}

export interface VoiceAvailabilityScheduleEntryDto {
  doctor_id: number;
  doctor_name: string;
  weekday: number;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  location_id: number | null;
  location_name: string | null;
  city: string | null;
  /** MED-SCHED-REC-001: recurenta (1 = săptămânal, 2..12 = din N în N săptămâni). */
  recurrence_weeks?: number;
  recurrence_anchor_date?: string | null;
  recurrence_month_week?: number | null;
  /** Text gata de rostit: „în fiecare săptămână”, „la 2 săptămâni (din 21.12.2026)”, „lunar: …”. */
  recurrence_ro?: string;
}

/** PROCTOHELP-017: raspunsul canonic, gata de rostit, plus pasul permis in continuare. */
export interface VoiceAvailabilityConversationDto {
  status:
    | "doctors_list"
    | "doctor_offer"
    | "weekday_offer"
    | "times_offer"
    | "needs_clarification"
    | "no_slots"
    | "technical_error"
    | "needs_city";
  next_action:
    | "choose_doctor"
    | "accept_offer"
    | "choose_time"
    | "clarify_doctor"
    | "clarify_date"
    | "choose_other_date"
    | "ask_city"
    | "none";
  message_ro: string;
  /** Aceeasi oferta fara numele medicului, pentru replicile in care numele a fost deja rostit. */
  message_ro_short?: string | null;
  doctor_id: number | null;
  doctor_name: string | null;
  city: string | null;
  weekdays: Array<{ weekday: number; weekday_name: string }>;
  proposal: {
    doctor_id: number;
    doctor_name: string;
    city: string | null;
    date: string;
    start_time_label: string;
    spoken_date: string;
    spoken_time: string;
    duration_minutes: number;
  } | null;
}

export interface VoiceAvailabilityResponseDto {
  clinic_id: number;
  doctor_id: number | null;
  /** MED-VOICE-DOC-001: numele medicului (null cand s-a intrebat pe specialitate). */
  doctor_name?: string | null;
  specialization?: string | null;
  doctors_checked?: number;
  date: string;
  timezone: string;
  weekday: number;
  duration_minutes: number;
  location_id: number | null;
  slots: VoiceAvailabilitySlotDto[];
  /** MED-MASTER-014: alternative STRICT mai devreme decat prima ora din orasul cerut. */
  faster_alternatives?: VoiceAvailabilityFasterAlternativeDto[];
  /**
   * MED-VOICE-LAT-002: data cerută de agent și data efectiv folosită.
   * Când data cerută lipsește sau e în trecut, serverul răspunde cu prima zi cu locuri,
   * ca să nu ajungă la pacient un mesaj de eroare tehnică.
   */
  requested_date?: string | null;
  matched_date?: string | null;
  note_ro?: string | null;
  /** MED-VOICE-AVAIL-002: filtrul de oră cerut de agent (HH:MM), dacă a fost trimis. */
  from_time?: string | null;
  /** MED-VOICE-ALT-001: zilele urmatoare cu locuri libere, ca sa poata oferi imediat o varianta. */
  alternative_days?: Array<{
    date: string;
    date_label: string;
    slots: VoiceAvailabilitySlotDto[];
  }>;
  /**
   * MED-VOICE-CITY-001: rezumat pe orase ("Craiova: vineri, ora saisprezece si patruzeci").
   * Agentul il citeste ca sa spuna unde sunt locuri fara sa ghiceasca orasul.
   */
  availability_by_city?: VoiceAvailabilityCitySummaryDto[];
  /**
   * MED-VOICE-CITY-002: orasul cerut de client si zilele lui cu locuri libere.
   * Fara ele agentul spunea "nu avem locuri in <oras>" doar pentru ca orasul lipsea
   * din rezumatul zilei cerute.
   */
  requested_city?: string | null;
  requested_city_days?: VoiceAvailabilityCityDayDto[];
  city_note_ro?: string | null;
  /**
   * MED-VOICE-CALENDAR-001: toate zilele cu locuri in urmatoarele doua saptamani.
   * Fara ele agentul raspundea "nu mai sunt locuri" pentru zile pe care nu le verificase
   * (ex. "mai are la sfarsitul saptamanii viitoare?" -> "nu", desi vineri avea locuri).
   */
  calendar?: VoiceAvailabilityCalendarDayDto[];
  /**
   * MED-MASTER-019: TOTI medicii eligibili pentru specialitatea si orasul cerute, fiecare cu
   * prima lui disponibilitate reala. Medicii fara locuri raman in lista, marcati `available: false`.
   */
  doctor_options?: VoiceAvailabilityDoctorOptionDto[];
  /**
   * MED-PROCTOHELP-009: starea orasului cerut, ca agentul sa nu confunde "nu are locuri"
   * cu "clinica nu are locatie in orasul cerut".
   */
  requested_city_status?: "are_locuri" | "fara_locuri_libere" | "nu_exista_locatie_in_oras" | null;
  /**
   * PROCTOHELP-011: starea calendarului extern. "unavailable" = medicul are Google Calendar conectat,
   * dar citirea a esuat: sloturile acelui medic NU sunt raportate ca libere.
   */
  calendar_status?: "ok" | "not_connected" | "unavailable" | null;
  /** PROCTOHELP-011: medicii pentru care calendarul extern nu a putut fi citit. */
  calendar_unavailable_doctors?: number[];
  /** PROCTOHELP-010: starea datei cerute. */
  date_status?: "ok" | "invalid_format" | null;
  /** PROCTOHELP-010: preferinta de zi a saptamanii (1 = luni … 7 = duminica). */
  weekday_requested?: number | null;
  weekday_status?:
    | "are_locuri"
    | "nu_are_program_in_ziua_ceruta"
    | "fara_locuri_in_orizont"
    | "eroare_tehnica"
    | null;
  first_free_on_weekday?: VoiceAvailabilityWeekdayOptionDto | null;
  /**
   * PROCTOHELP-012: pentru medicul ales, prima disponibilitate pe FIECARE zi recurenta de consultatie
   * din orasul cerut. Asa agentul nu mai deduce singur zilele si orele.
   */
  doctor_days?: VoiceAvailabilityDoctorDayDto[];
  weekday_search?: VoiceAvailabilityWeekdaySearchDto | null;
  /**
   * MED-PROCTOHELP-009: programul recurent real (doctor_schedules) pentru medicii din raspuns.
   * Arunca lumina pe diferenta dintre "nu are program" si "are program, dar nu are loc liber".
   */
  schedules?: VoiceAvailabilityScheduleEntryDto[];
  /**
   * PROCTOHELP-017: oferta canonica, construita integral in backend (medic, zile recurente, data,
   * ora, mesaj gata de rostit si pasul urmator permis). Agentul o citeste, nu o compune.
   */
  conversation?: VoiceAvailabilityConversationDto | null;
  /**
   * MED-VOICE-NODEDUCE-001: lista de ore trimisa este partiala (mai sunt intervale in ziua
   * respectiva). Agentul nu are voie sa deduca sfarsitul programului din ultima ora afisata.
   */
  has_more_slots?: boolean;
  /** MED-MASTER-019: cum a fost rezolvat numele de medic cerut de pacient. */
  doctor_name_resolution?: {
    requested_name: string;
    status: "resolved" | "ambiguous" | "not_found" | "specialization_mismatch";
    doctor_id: number | null;
    candidates: string[];
  } | null;
}

export interface VoiceHoldResponseDto {
  hold_id: number;
  expires_at: string;
  remaining_seconds: number;
  clinic_id: number;
  doctor_id: number;
  doctor_display_name: string;
  start_date_time: string;
  end_date_time: string;
  read_back: string;
  /** Rezumat gata de rostit (nume medic, locatie, zi si ora), construit de server. */
  spoken_summary?: string;
  /** MED-VOICE-PHONE-SPEAK-001: numarul de contact in cuvinte, ca modelul sa nu il compuna. */
  caller_phone_spoken?: string;
  /** Rezumat + intrebarea de contact, dintr-o suflare. */
  spoken_read_back?: string;
  /** MED-VOICE-NEXT-001: pasul obligatoriu dupa hold, ca modelul sa nu inchida apelul. */
  next_action?: string;
  /** Instructiune pentru model (nu se rosteste). */
  note_ro?: string;
}

export interface VoiceConfirmResponseDto {
  appointment_id: number;
  appointment_status: string;
  clinic_id: number;
  doctor_id: number;
  doctor_display_name: string;
  patient_id: number;
  patient_display_name: string;
  start_date_time: string;
  end_date_time: string;
  recovered: boolean;
  /** MED-VOICE-ONCE-001: propozitia de rostit dupa inregistrare (fara date de repetat). */
  spoken_ro?: string;
  /** MED-VOICE-PHONE-005: telefonul pacientului a fost corectat la confirmare. */
  phone_corrected?: boolean;
  /** Instructiune pentru model (nu se rosteste). */
  note_ro?: string;
}

export interface VoiceIntentResponseDto {
  request_key: string;
  status: string;
  appointment_id: number | null;
  appointment: VoiceConfirmResponseDto | null;
}

/**
 * MED-VOICE-SMS-END-001: raspunsul de la finalul apelului.
 * SMS-ul de confirmare pleaca abia acum, dupa ce clientul a spus ca nu mai vrea nimic,
 * ca sa nu plateasca un SMS pentru o programare care se schimba in ultima secunda.
 */
export interface VoiceFinalizeResponseDto {
  request_key: string;
  appointment_id: number | null;
  sms_sent: boolean;
  sms_already_sent: boolean;
  reason: "no_appointment" | "appointment_cancelled" | "provider_missing" | null;
  spoken_ro: string;
  /** MED-VOICE-CLOSE-001: pasul permis dupa SMS (intreaba si asteapta, apoi end_call). */
  next_action?: string;
  /** Instructiune pentru model (nu se rosteste). */
  note_ro?: string;
}

export interface VoiceReleaseResponseDto {
  hold_id: number;
  released: boolean;
  status: string;
}

/**
 * MED-VOICE-LOC-001: raspunsul uneltei `trimite_locatie`.
 *
 * Linkul pleaca prin SMS imediat (pacientul il cere in timpul apelului). Textul este construit
 * din datele locatiei; `spoken_ro` este ce spune agentul, `note_ro` ramane doar pentru model.
 */
export interface VoiceLocationSmsResponseDto {
  request_key: string;
  location_id: number | null;
  sent: boolean;
  already_sent: boolean;
  reason: "sent" | "already_sent" | "location_not_found" | "no_maps_url" | null;
  spoken_ro: string;
  /** Instructiune pentru model (nu se rosteste). */
  note_ro?: string;
}
