export const APPOINTMENTS_ROUTE_PATHS = {
  root: "/",
  summary: "/summary",
  byId: "/:appointment_id",
  shortLinks: "/:appointment_id/sms-context",
  confirm: "/:appointment_id/confirm",
  // MED-FLOW-004: anularea programarii din clinica (receptie/manager).
  cancel: "/:appointment_id/cancel",
  checkIn: "/:appointment_id/check-in",
  doctorSheetPrinted: "/:appointment_id/doctor-sheet-printed",
  startConsult: "/:appointment_id/start-consult",
  finalizeConsult: "/:appointment_id/finalize-consult",
  reopenConsult: "/:appointment_id/reopen-consult",
  finalize: "/:appointment_id/finalize",
  publicConfirm: "/public/confirm/:token",
  publicCancel: "/public/cancel/:token",
  publicReschedule: "/public/reschedule/:token",
} as const;

export const PATIENT_CONFIRMATION_STATUS_VALUES = [
  "pending",
  "confirmed",
  "cancelled",
  "reschedule_requested",
] as const;

export type PatientConfirmationStatus = (typeof PATIENT_CONFIRMATION_STATUS_VALUES)[number];

export const APPOINTMENT_PATIENT_ACTION_TOKEN_BYTES = 32;
export const APPOINTMENT_PATIENT_ACTION_TOKEN_TTL_HOURS = 48;
/** MED-SMS-LINK-005: linkul din SMS expira cu o ora inainte de ora programarii. */
export const APPOINTMENT_PATIENT_ACTION_TOKEN_CLOSE_BEFORE_START_MINUTES = 60;
/** MED-SMS-LINK-005: plasa de siguranta - la programarile facute in ultima ora, linkul ramane utilizabil scurt. */
export const APPOINTMENT_PATIENT_ACTION_TOKEN_MIN_WINDOW_MINUTES = 15;

/**
 * MED-SMS-LINK-005: expirarea linkului de confirmare/reconfirmare se leaga de ORA PROGRAMARII, nu de
 * momentul emiterii SMS-ului. Astfel linkul din memento-ul de -24h (SMS-ul de reconfirmare) functioneaza
 * si pentru programarile facute cu o saptamana inainte si moare exact cand nu mai are sens sa confirmi:
 * cu o ora inainte de consultatie.
 */
export const resolvePatientActionTokenExpiresAt = (
  startDateTime: string | Date | null | undefined,
  nowMs: number = Date.now(),
): string => {
  const startMs =
    startDateTime === null || startDateTime === undefined ? Number.NaN : new Date(startDateTime).getTime();

  // Fara ora de start valida (nu ar trebui sa se intample): pastram vechiul TTL fix, ca sa nu blocam linkul.
  if (Number.isNaN(startMs)) {
    return new Date(nowMs + APPOINTMENT_PATIENT_ACTION_TOKEN_TTL_HOURS * 60 * 60 * 1000).toISOString();
  }

  const closeBeforeStartMs =
    startMs - APPOINTMENT_PATIENT_ACTION_TOKEN_CLOSE_BEFORE_START_MINUTES * 60 * 1000;
  const minimumWindowMs = nowMs + APPOINTMENT_PATIENT_ACTION_TOKEN_MIN_WINDOW_MINUTES * 60 * 1000;

  return new Date(Math.max(closeBeforeStartMs, minimumWindowMs)).toISOString();
};

export const APPOINTMENTS_SORT_FIELDS = [
  "appointment_id",
  "start_date_time",
  "doctor_id",
  "patient_id",
  "appointment_status",
  "created_at",
] as const;

export type AppointmentsSortField = (typeof APPOINTMENTS_SORT_FIELDS)[number];