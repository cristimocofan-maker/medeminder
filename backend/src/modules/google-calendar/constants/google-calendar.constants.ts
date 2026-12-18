/**
 * MED-GCAL-001: constante pentru integrarea HOLD -> Google Calendar.
 * Politica: evenimentul contine EXCLUSIV date operationale, fara date de pacient.
 */

export const GOOGLE_HOLD_EVENT_SUMMARY = "HOLD AgentOK";
export const GOOGLE_FINAL_EVENT_SUMMARY = "Programare AgentOK";
export const GOOGLE_CALENDAR_TIMEZONE = "Europe/Bucharest";
export const GOOGLE_EVENT_TYPE_HOLD = "hold";
export const GOOGLE_EVENT_TYPE_FINAL = "appointment";

export const GOOGLE_SYNC_STATES = [
  "PENDING",
  "SYNCED",
  "FAILED",
  "RETRY_REQUIRED",
  "DELETE_PENDING",
  "DELETED",
] as const;

export type GoogleSyncState = (typeof GOOGLE_SYNC_STATES)[number];

export const GOOGLE_PENDING_SYNC_STATES: readonly GoogleSyncState[] = [
  "PENDING",
  "RETRY_REQUIRED",
  "DELETE_PENDING",
  "FAILED",
];

/** Proprietati private obligatorii pe evenimentul Google (corelatie, fara date medicale). */
export const GOOGLE_EVENT_PRIVATE_PROPERTY_KEYS = [
  "agentok_hold_id",
  "agentok_clinic_id",
  "agentok_doctor_id",
  "agentok_event_type",
] as const;

/** Campuri interzise explicit in orice mesaj trimis catre Google.
 *  "attendees" este verificat separat (trebuie sa fie intotdeauna lista goala). */
export const GOOGLE_FORBIDDEN_PAYLOAD_KEYS = [
  "patient",
  "patient_id",
  "patient_name",
  "patient_display_name",
  "phone",
  "phone_number",
  "cnp",
  "email",
  "diagnostic",
  "diagnosis",
  "notes",
  "allergies",
] as const;

export const GOOGLE_CALENDAR_DEFAULT_API_BASE_URL = "https://www.googleapis.com";
export const GOOGLE_CALENDAR_DEFAULT_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar";
export const GOOGLE_CALENDAR_DEFAULT_TIMEOUT_MS = 8000;
