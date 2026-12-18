import { createHmac, timingSafeEqual } from "node:crypto";
import type { AuthContext } from "../../../shared/auth/auth.types";

/**
 * MED-VOICE-BOOKING-001B - dovada de provenienta a identitatii de serviciu Voice.
 *
 * serviceAuthMiddleware valideaza cheia X-AgentOK-Key si construieste authContext-ul
 * (user_id=0, clinica din credential). Orice consumator GOLD care primeste un astfel
 * de context are nevoie de o dovada ca apelul a trecut efectiv prin acel middleware.
 *
 * Dovada = token HMAC-SHA256 emis DOAR de modulul voice-booking, dupa ce a reverificat
 * clinica (activa + voice_enabled) si dupa ce a legat intentia de interval/hold.
 * Tokenul este legat de clinica si de operatie (create/read/manage) si expira rapid.
 * Fara secret configurat, verificarea este fail-closed.
 */

export const VOICE_ATTESTATION_CONTEXT_FIELD = "voice_attestation";
export const VOICE_ATTESTATION_SECRET_ENV = "VOICE_ATTESTATION_SECRET";
export const VOICE_ATTESTATION_TTL_MS = 120_000;
const SECRET_MIN_LENGTH = 32;

export type VoiceAttestationScope =
  | {
    kind: "create";
    request_key: string;
    doctor_id: number;
    start_date_time: string;
    end_date_time: string;
  }
  | { kind: "manage"; hold_id: number }
  | { kind: "read"; doctor_id: number; date_from: string; date_to: string };

interface VoiceAttestationEnvelope {
  clinic_id: number;
  expires_at_ms: number;
  scope: VoiceAttestationScope;
}

export type VoiceServiceAuthContext = AuthContext & { voice_attestation?: string };

const readSecret = (): string | null => {
  const raw = process.env[VOICE_ATTESTATION_SECRET_ENV];

  if (raw === undefined || raw.trim().length < SECRET_MIN_LENGTH) {
    return null;
  }

  return raw.trim();
};

const sign = (payload: string, secret: string): string =>
  createHmac("sha256", secret).update(payload, "utf8").digest("base64url");

const scopeMatches = (actual: VoiceAttestationScope, expected: VoiceAttestationScope): boolean => {
  if (actual === null || typeof actual !== "object" || actual.kind !== expected.kind) {
    return false;
  }

  if (expected.kind === "create") {
    return actual.kind === "create"
      && actual.request_key === expected.request_key
      && Number(actual.doctor_id) === expected.doctor_id
      && actual.start_date_time === expected.start_date_time
      && actual.end_date_time === expected.end_date_time;
  }

  if (expected.kind === "manage") {
    return actual.kind === "manage" && Number(actual.hold_id) === expected.hold_id;
  }

  return actual.kind === "read"
    && Number(actual.doctor_id) === expected.doctor_id
    && actual.date_from === expected.date_from
    && actual.date_to === expected.date_to;
};

export const issueVoiceAttestation = (
  clinicId: number,
  scope: VoiceAttestationScope,
): string | null => {
  const secret = readSecret();

  if (secret === null) {
    return null;
  }

  const envelope: VoiceAttestationEnvelope = {
    clinic_id: clinicId,
    expires_at_ms: Date.now() + VOICE_ATTESTATION_TTL_MS,
    scope,
  };
  const payload = Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");

  return `${payload}.${sign(payload, secret)}`;
};

export const verifyVoiceAttestation = (
  token: unknown,
  clinicId: number,
  expectedScope: VoiceAttestationScope,
): boolean => {
  const secret = readSecret();

  if (secret === null || typeof token !== "string" || token.length === 0) {
    return false;
  }

  const parts = token.split(".");

  if (parts.length !== 2) {
    return false;
  }

  const [payload, providedSignature] = parts;
  const expectedSignature = sign(payload, secret);
  const providedBuffer = Buffer.from(providedSignature);
  const expectedBuffer = Buffer.from(expectedSignature);

  if (providedBuffer.length !== expectedBuffer.length || !timingSafeEqual(providedBuffer, expectedBuffer)) {
    return false;
  }

  try {
    const envelope = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as VoiceAttestationEnvelope;

    if (envelope === null || typeof envelope !== "object") {
      return false;
    }

    if (Number(envelope.clinic_id) !== clinicId) {
      return false;
    }

    if (typeof envelope.expires_at_ms !== "number" || envelope.expires_at_ms < Date.now()) {
      return false;
    }

    return scopeMatches(envelope.scope, expectedScope);
  } catch {
    return false;
  }
};

export const attachVoiceAttestation = (authContext: AuthContext, token: string): VoiceServiceAuthContext => ({
  ...authContext,
  [VOICE_ATTESTATION_CONTEXT_FIELD]: token,
});
