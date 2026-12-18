import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

/**
 * MED-GCAL-KEY-001: seal/open FAIL-CLOSED pentru tokenurile OAuth Google, cu cheie
 * INDEPENDENTA de cheia SMS.
 *
 * - cheia provine EXCLUSIV din GOOGLE_OAUTH_ENCRYPTION_KEY (nu din ENCRYPTION_KEY);
 * - AES-256-GCM este folosit direct din modulul crypto al Node.js, in ACELASI format
 *   de ciphertext ca inainte: base64( IV12 | tag16 | ciphertext ), prefixat cu "v1:";
 * - cheia SMS (ENCRYPTION_KEY) si biblioteca ./encryption NU sunt implicate: orice
 *   modificare a lor nu afecteaza tokenurile Google si invers;
 * - nu exista NICIUN fallback la plaintext si nicio eroare silentioasa;
 * - modulul nu scrie nimic in log si nu include valori in mesajele de eroare.
 *
 * IMPORTANT: modulul este destinat EXCLUSIV tokenurilor Google. Secretele SMS si
 * orice alt consumator existent nu il folosesc si nu sunt influentate de el.
 */

export const GOOGLE_TOKEN_SECRET_KEY_ENV = "GOOGLE_OAUTH_ENCRYPTION_KEY";

/** Prefix de schema a ciphertext-ului (permite o migrare viitoare de format). */
export const GOOGLE_TOKEN_CIPHERTEXT_PREFIX = "v1:";

const EXPECTED_CIPHERTEXT_VERSION = "v1";

/** IV (12) + tag GCM (16) + minim 1 byte de ciphertext. */
export const GOOGLE_TOKEN_MIN_CIPHERTEXT_BYTES = 29;

/** Cheia trebuie sa aiba exact 32 bytes (AES-256). */
export const GOOGLE_TOKEN_SECRET_KEY_BYTES = 32;

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

const VERSION_PATTERN = /^(v\d+):/;
const HEX_KEY_PATTERN = /^[0-9a-fA-F]+$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export type GoogleTokenSecretErrorCode =
  | "GOOGLE_TOKEN_SECRET_MISSING_KEY"
  | "GOOGLE_TOKEN_SECRET_INVALID_KEY"
  | "GOOGLE_TOKEN_SECRET_INVALID_PLAINTEXT"
  | "GOOGLE_TOKEN_SECRET_INVALID_CIPHERTEXT"
  | "GOOGLE_TOKEN_SECRET_UNSUPPORTED_VERSION"
  | "GOOGLE_TOKEN_SECRET_DECRYPT_FAILED"
  | "GOOGLE_TOKEN_SECRET_SEAL_FAILED";

export class GoogleTokenSecretError extends Error {
  readonly code: GoogleTokenSecretErrorCode;

  constructor(code: GoogleTokenSecretErrorCode, message: string) {
    super(message);
    this.name = "GoogleTokenSecretError";
    this.code = code;
  }
}

export type GoogleTokenSecretKeyStatus = "ok" | "missing" | "invalid";

export interface GoogleTokenSecretKeyReport {
  status: GoogleTokenSecretKeyStatus;
  bytes: number;
  encoding: "hex" | "base64" | "none";
  reason: string | null;
}

/**
 * Valideaza cheia Google (GOOGLE_OAUTH_ENCRYPTION_KEY):
 *  - sir format doar din caractere hexazecimale => interpretare HEX;
 *  - orice altceva => interpretare BASE64 (Buffer.from(value, "base64"));
 *  - rezultatul trebuie sa aiba exact 32 bytes;
 *  - spatiile din jur si cheia all-zero sunt RESPINSE (fail-closed).
 * ENCRYPTION_KEY (cheia SMS) nu este citita de aceasta functie.
 */
export const inspectGoogleTokenSecretKey = (
  value: string | undefined = process.env[GOOGLE_TOKEN_SECRET_KEY_ENV],
): GoogleTokenSecretKeyReport => {
  if (value === undefined || value.trim() === "") {
    return { status: "missing", bytes: 0, encoding: "none", reason: `${GOOGLE_TOKEN_SECRET_KEY_ENV} nu este setata` };
  }

  if (value !== value.trim()) {
    return {
      status: "invalid",
      bytes: 0,
      encoding: "none",
      reason: "cheia are spatii la inceput sau la sfarsit",
    };
  }

  const encoding: "hex" | "base64" = HEX_KEY_PATTERN.test(value) ? "hex" : "base64";
  const bytes = Buffer.from(value, encoding);

  if (bytes.length !== GOOGLE_TOKEN_SECRET_KEY_BYTES) {
    return {
      status: "invalid",
      bytes: bytes.length,
      encoding,
      reason: `cheia trebuie sa aiba exact ${GOOGLE_TOKEN_SECRET_KEY_BYTES} bytes`,
    };
  }

  if (bytes.every((byte) => byte === 0)) {
    return { status: "invalid", bytes: bytes.length, encoding, reason: "cheia este all-zero" };
  }

  return { status: "ok", bytes: bytes.length, encoding, reason: null };
};

const readKeyOrThrow = (): Buffer => {
  const report = inspectGoogleTokenSecretKey();

  if (report.status === "missing") {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_MISSING_KEY",
      `${GOOGLE_TOKEN_SECRET_KEY_ENV} nu este configurata; tokenurile Google nu pot fi stocate.`,
    );
  }

  if (report.status === "invalid") {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_INVALID_KEY",
      `${GOOGLE_TOKEN_SECRET_KEY_ENV} nu este valida (${report.reason ?? "motiv necunoscut"}).`,
    );
  }

  const raw = process.env[GOOGLE_TOKEN_SECRET_KEY_ENV] ?? "";

  return Buffer.from(raw, report.encoding === "hex" ? "hex" : "base64");
};

/** Decriptare GCM stricta: orice esec (tag, lungime, cheie) devine eroare explicita. */
const decryptWithKey = (key: Buffer, payload: string): string => {
  try {
    const raw = Buffer.from(payload, "base64");
    const iv = raw.subarray(0, IV_BYTES);
    const tag = raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
    const ciphertext = raw.subarray(IV_BYTES + TAG_BYTES);
    const decipher = createDecipheriv(ALGORITHM, key, iv);

    decipher.setAuthTag(tag);

    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_DECRYPT_FAILED",
      "Decriptarea a esuat (cheie diferita sau ciphertext corupt).",
    );
  }
};

const isPlaintextTokenValid = (token: string): boolean =>
  typeof token === "string" && token.trim() !== "";

/**
 * Cripteaza un token Google si returneaza valoarea de stocat: "v1:<base64>".
 * Arunca daca cheia Google lipseste/este invalida sau daca verificarea de criptare esueaza.
 */
export const sealGoogleToken = (token: string): string => {
  if (!isPlaintextTokenValid(token)) {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_INVALID_PLAINTEXT",
      "Tokenul de sigilat trebuie sa fie un sir nevid.",
    );
  }

  const key = readKeyOrThrow();
  const envelope = JSON.stringify({ v: 1, t: token });
  let payload: string;

  try {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv);
    const ciphertext = Buffer.concat([cipher.update(envelope, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();

    payload = Buffer.concat([iv, tag, ciphertext]).toString("base64");
  } catch {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_SEAL_FAILED",
      "Criptarea nu a putut fi aplicata; tokenul nu a fost stocat.",
    );
  }

  if (!BASE64_PATTERN.test(payload) || Buffer.from(payload, "base64").length < GOOGLE_TOKEN_MIN_CIPHERTEXT_BYTES) {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_SEAL_FAILED",
      "Rezultatul criptarii nu are formatul asteptat; tokenul nu a fost stocat.",
    );
  }

  // verificare de integritate: aceeasi cheie trebuie sa poata deschide plicul
  if (decryptWithKey(key, payload) !== envelope) {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_SEAL_FAILED",
      "Verificarea de criptare a esuat; tokenul nu a fost stocat.",
    );
  }

  return `${GOOGLE_TOKEN_CIPHERTEXT_PREFIX}${payload}`;
};

/**
 * Decicripteaza o valoare stocata ("v1:<base64>") si returneaza tokenul.
 * Orice situatie anormala este eroare: nu exista fallback la plaintext.
 */
export const openGoogleToken = (value: string): string => {
  const key = readKeyOrThrow();

  if (typeof value !== "string" || value.trim() === "") {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_INVALID_CIPHERTEXT",
      "Valoarea stocata este goala.",
    );
  }

  const version = VERSION_PATTERN.exec(value);

  if (version === null) {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_INVALID_CIPHERTEXT",
      "Valoarea stocata nu are prefixul de versiune asteptat.",
    );
  }

  if (version[1] !== EXPECTED_CIPHERTEXT_VERSION) {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_UNSUPPORTED_VERSION",
      "Versiunea ciphertext-ului nu este suportata.",
    );
  }

  const payload = value.slice(GOOGLE_TOKEN_CIPHERTEXT_PREFIX.length);

  if (!BASE64_PATTERN.test(payload)) {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_INVALID_CIPHERTEXT",
      "Ciphertext-ul nu este base64 valid.",
    );
  }

  const payloadBytes = Buffer.from(payload, "base64");

  if (payloadBytes.length < GOOGLE_TOKEN_MIN_CIPHERTEXT_BYTES) {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_INVALID_CIPHERTEXT",
      "Ciphertext-ul este prea scurt pentru un mesaj AES-256-GCM.",
    );
  }

  const plainEnvelope = decryptWithKey(key, payload);

  let parsed: unknown;

  try {
    parsed = JSON.parse(plainEnvelope);
  } catch {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_DECRYPT_FAILED",
      "Decriptarea a esuat (plic invalid).",
    );
  }

  if (typeof parsed !== "object" || parsed === null) {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_DECRYPT_FAILED",
      "Decriptarea a esuat (plic invalid).",
    );
  }

  const record = parsed as { v?: unknown; t?: unknown };

  if (record.v !== 1 || typeof record.t !== "string" || !isPlaintextTokenValid(record.t)) {
    throw new GoogleTokenSecretError(
      "GOOGLE_TOKEN_SECRET_DECRYPT_FAILED",
      "Decriptarea a esuat (continut neasteptat).",
    );
  }

  return record.t;
};

/** Verificare de configurare (utila la pornire si in teste). Arunca daca cheia Google nu e valida. */
export const assertGoogleTokenSecretKeyConfigured = (): void => {
  readKeyOrThrow();
};
