export const APPOINTMENT_HOLDS_ROUTE_PATHS = {
  root: "/",
  byId: "/:hold_id",
  extend: "/:hold_id/extend",
} as const;

export const APPOINTMENT_HOLD_STATUS_VALUES = ["active", "committed", "expired", "abandoned"] as const;
export type AppointmentHoldStatus = (typeof APPOINTMENT_HOLD_STATUS_VALUES)[number];

/** Durata initiala a unui HOLD (cerinta: 5 minute). */
export const APPOINTMENT_HOLD_INITIAL_TTL_SECONDS = 300;

/** Plafon total, masurat de la created_at, indiferent de numarul de prelungiri. */
export const APPOINTMENT_HOLD_MAX_TOTAL_SECONDS = 600;

/** Statusul de programare care NU mai blocheaza intervalul. */
export const APPOINTMENT_NON_BLOCKING_STATUS = "Anulată";

export const APPOINTMENT_HOLD_CREATE_ALLOWED_KEYS = ["doctor_id", "start_date_time", "end_date_time"] as const;
export const APPOINTMENT_HOLD_LIST_ALLOWED_KEYS = ["doctor_id", "date_from", "date_to"] as const;

/**
 * Rolurile de clinica ce pot administra rezervarile temporare: managerul si receptia.
 * Potrivirea se face tolerant, prin `canHandleReceptionWork` (`shared/auth/clinic-role.ts`).
 */
export const APPOINTMENT_HOLD_HANDLER_ROLES = ["administrator", "receptie"] as const;

export const APPOINTMENT_HOLD_REQUEST_KEY_HEADER = "x-request-key";
export const APPOINTMENT_HOLD_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
