export const VOICE_REQUESTS_ROUTE_PATHS = {
  root: "/",
  byId: "/:voice_request_id",
  status: "/:voice_request_id/status",
} as const;

export const VOICE_REQUEST_STATUS_VALUES = [
  "nou",
  "preluat",
  "confirmat",
  "refuzat",
  "anulat",
  "expirat",
] as const;

export const VOICE_REQUESTS_NEW_STATUS = "nou";

export const VOICE_REQUESTS_LIST_ALLOWED_KEYS = [
  "page",
  "page_size",
  "status",
  "created_from",
  "created_to",
  "sort",
] as const;

/**
 * MED-CALLS-005: ordinea listei. "oldest" = cea mai veche cerere prima, ca receptia sa
 * lucreze coada in ordinea sosirii, nu invers.
 */
export const VOICE_REQUESTS_SORT_VALUES = ["newest", "oldest"] as const;

export const VOICE_REQUESTS_SORT_DIRECTION = "desc";

/** Statusurile pe care receptionera le poate seta. "confirmat" cere o programare,
 *  deci NU este permis prin acest endpoint. */
export const VOICE_REQUESTS_TARGET_STATUS_VALUES = ["preluat", "refuzat", "anulat"] as const;

/** Tranzitii permise: din ce statusuri se poate ajunge in fiecare status tinta.
 *  Starile terminale (confirmat/refuzat/anulat/expirat) nu se mai modifica. */
export const VOICE_REQUESTS_STATUS_TRANSITIONS = {
  preluat: ["nou"],
  refuzat: ["nou", "preluat"],
  anulat: ["nou", "preluat"],
} as const;

/**
 * Rolurile de clinica ce pot modifica statusul cererilor: managerul si receptia.
 * Eticheta este text liber, deci potrivirea se face prin `canHandleReceptionWork`
 * (`shared/auth/clinic-role.ts`), toleranta la diacritice si la variante ("Recepție",
 * "Operator", "recepționer"); medicul este refuzat. Lista rămîne documentatia regulii.
 */
export const VOICE_REQUESTS_HANDLER_ROLES = ["administrator", "receptie"] as const;

export const VOICE_REQUESTS_STATUS_UPDATE_ALLOWED_KEYS = ["status", "rejection_reason"] as const;

export const VOICE_REJECTION_REASON_MIN_LENGTH = 3;
export const VOICE_REJECTION_REASON_MAX_LENGTH = 255;
