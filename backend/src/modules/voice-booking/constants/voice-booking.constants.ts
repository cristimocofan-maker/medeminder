/** MED-VOICE-BOOKING-001B - constantele modulului Voice Booking. */

export const VOICE_BOOKING_ROUTE_PATHS = {
  availability: "/availability",
  holds: "/holds",
  confirm: "/confirm",
  release: "/release",
  intentByKey: "/intents/:request_key",
  // MED-VOICE-SMS-END-001: SMS-ul de confirmare pleaca la finalul apelului, nu la rezervare.
  finalize: "/finalize",
  // MED-CALLS-001: solicitare pentru receptie (callback), fara interval liber.
  callback: "/callback",
  // MED-VOICE-LOC-001: linkul locatiei, trimis prin SMS la cererea pacientului.
  locationSms: "/location-sms",
} as const;

export const VOICE_BOOKING_REQUEST_KEY_HEADER = "x-request-key";
export const VOICE_BOOKING_REQUEST_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,120}$/;

/** Prefixul cheii de HOLD, derivat determinist din cheia intentiei. */
export const VOICE_BOOKING_HOLD_KEY_PREFIX = "vb1:hold:";

/** Marker determinist in appointment_notes, folosit pentru recovery dupa crash. */
export const VOICE_BOOKING_APPOINTMENT_MARKER_PREFIX = "[voice:";
export const VOICE_BOOKING_APPOINTMENT_MARKER_SUFFIX = "]";

export const VOICE_BOOKING_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * MED-VOICE-LAT-002: daca agentul trimite o data lipsa sau trecuta, nu raspundem cu eroare
 * (ajunge la pacient ca "problema tehnica"), ci cautam prima zi cu intervale libere.
 */
export const VOICE_AVAILABILITY_FALLBACK_DAYS = 14;
/** MED-MASTER-012: orizont maxim acceptat pentru o data ceruta explicit; aliniat cu
 * AVAILABILITY_MAX_DAYS_AHEAD din motorul de disponibilitate (365). */
export const VOICE_AVAILABILITY_MAX_ADVANCE_DAYS = 365;

/**
 * PROCTOHELP-010: cate aparitii ale unei zile a saptamanii pot fi verificate in orizontul de
 * 365 de zile (365 / 7 = 52,1 -> 53). Nu se scaneaza toate zilele, doar ziua ceruta.
 */
export const VOICE_AVAILABILITY_WEEKDAY_MAX_OCCURRENCES = 53;

/** Cate ore se trimit pentru zilele alternative (agentul ofera doar doua variante o data). */
export const VOICE_AVAILABILITY_ALTERNATIVE_SLOTS = 2;

/**
 * MED-VOICE-AVAIL-002: cate ore libere primeste agentul pentru ziua ceruta.
 * MED-VOICE-NODEDUCE-002 (apel 06.11.2026, 23:25): cu 8 ore, agentul a spus "la 17 nu mai
 * sunt locuri" pentru ca lista se termina la 16:10, desi 17:00-17:50 erau libere. Nota
 * "lista partiala" nu a fost respectata de model, deci i-am dat toata ziua: 24 de ore.
 *
 * MED-VOICE-AVAIL-003 (cererea utilizatorului, 18.12.2026: „sa restrictionam agentul sa ofere
 * doar primele 5 intervale disponibile, chiar daca e toata ziua goala”): agentul primeste acum
 * DOAR PRIMELE 5 intervale libere ale zilei cerute, indiferent daca ziua are sau nu programari.
 * Motivul: cu 24 de ore, intr-o zi goala pacientul putea alege ultima ora din program (ex. 19:45).
 * Limita se aplica pe ZI, inainte de filtrarea pe `from_time`: o ora ceruta care nu e printre
 * primele 5 nu se ofera. Peste acest numar, `has_more_slots` spune explicit ca lista e partiala.
 */
export const VOICE_AVAILABILITY_MAX_SLOTS = 5;

/** Numarul de ore peste care se citesc orele cand se filtreaza dupa `from_time`. */
export const VOICE_AVAILABILITY_SCAN_SLOTS = 48;

/** Formatul acceptat pentru from_time (HH:MM). */
export const VOICE_AVAILABILITY_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * MED-VOICE-LEAD-001: la telefon nu se preiau programari in trecut si nici pentru un
 * interval care incepe in mai putin de o ora (pacientul trebuie sa ajunga la clinica).
 * Se aplica si la disponibilitate, si la hold/confirm, ca agentul sa nu poata propune
 * sau confirma o ora care nu mai este realizabila.
 */
export const VOICE_BOOKING_MIN_LEAD_MINUTES = 60;

/**
 * MED-VOICE-SMS-AFTER-001: confirmarea pe SMS pleaca DUPA apel, nu in timpul lui.
 *
 * In apelul din 06.11.2026, 23:44 agentul a spus "Programarea este confirmata si am trimis
 * SMS-ul" la mijlocul conversatiei. Pacientul poate schimba sau anula in ultimele secunde,
 * deci mesajul se pune in coada cu intarziere si pleaca dupa ce a inchis. Worker-ul deduplica
 * pe (clinica, programare, template_key = confirmation_voice), deci o reluare nu dubleaza SMS-ul.
 */
export const VOICE_CONFIRMATION_SMS_DELAY_MS = 120_000;

export const VOICE_BOOKING_ALLOWED_KEYS = {
  holds: [
    "request_key", "doctor_id", "start_date_time", "end_date_time", "location_id", "caller_name",
    "caller_phone",
    // MED-VOICE-PHONE-006: numarul de pe care s-a primit apelul, completat automat din telefonie
    // (system__caller_id), ca fallback cand modelul trimite numarul clinicii.
    "caller_id",
  ],
  confirm: ["request_key", "hold_id", "patient_phone", "confirmed", "caller_name", "caller_id"],
  release: ["request_key", "hold_id"],
  finalize: ["request_key"],
  /** MED-CALLS-001: cerere pentru receptie; intervalul si medicul sunt optionale. */
  callback: ["request_key", "caller_name", "caller_phone", "reason", "doctor_id", "caller_id"],
  /** MED-VOICE-LOC-001: trimiterea linkului de harta; locatia se deduce daca nu e trimisa. */
  locationSms: ["request_key", "location_id", "city", "caller_phone", "caller_id"],
} as const;

/** Intentia trebuie sa fie in aceasta stare pentru a putea fi rezervata. */
export const VOICE_BOOKING_BOOKABLE_STATUSES = ["nou", "preluat"] as const;

/** MED-VOICE-SMS-END-001: starile in care confirmarea prin SMS nu se mai trimite. */
export const VOICE_BOOKING_CANCELLED_STATUSES: readonly string[] = ["Anulată", "Finalizată"];

export const VOICE_BOOKING_CONFIRMED_STATUS = "confirmat";
export const VOICE_BOOKING_IN_PROGRESS_STATUS = "preluat";
export const VOICE_BOOKING_NEW_STATUS = "nou";

/** Numar de reincercari la citirea rezultatului in caz de concurenta (100ms). */
export const VOICE_BOOKING_RESULT_POLL_ATTEMPTS = 20;
export const VOICE_BOOKING_RESULT_POLL_INTERVAL_MS = 100;

export const VOICE_BOOKING_PATIENT_ACTION_TOKEN_TTL_HOURS = 72;
