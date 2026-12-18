import type { NextFunction, Request, Response } from "express";
import { RateLimitExceededException } from "../exceptions/rate-limit.exception";

/**
 * MED-SEC-001: protectie anti-brute-force pe login.
 *
 * Inainte: /auth/login putea fi apelat de orice numar de ori dintr-un IP, cu oricate parole,
 * fara nicio limitare (nu exista rate limiting global in aplicatie).
 *
 * Regula: 5 esecuri intr-o fereastra de 15 minute pentru acelasi IP + email => 429 timp de
 * 15 minute. O autentificare reusita goleste contorul. Blocarea este pe IP + email, ca un
 * atacator sa nu poata bloca definitiv un cont (si ca un birou cu acelasi IP sa nu fie
 * blocat de alt utilizator).
 *
 * Limitarea este in memorie (o singura instanta de backend). Daca se trece la mai multe
 * instante, contorul trebuie mutat in Redis, altfel fiecare instanta are propriul plafon.
 */

const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

interface AttemptBucket {
  failed: number;
  first_at: number;
  blocked_until: number;
}

const buckets = new Map<string, AttemptBucket>();

const pruneExpired = (now: number): void => {
  for (const [key, bucket] of buckets) {
    if (bucket.blocked_until !== 0 && bucket.blocked_until <= now) {
      buckets.delete(key);
      continue;
    }

    if (bucket.blocked_until === 0 && now - bucket.first_at > WINDOW_MS) {
      buckets.delete(key);
    }
  }
};

const isLoopbackPeer = (request: Request): boolean => {
  const remote = request.socket.remoteAddress ?? "";

  return remote === "127.0.0.1" || remote === "::1" || remote.startsWith("::ffff:127.");
};

const resolveClientIp = (request: Request): string => {
  const remote = request.socket.remoteAddress ?? "";

  // MED-SEC-003: antetele puse de nginx (X-Real-IP / X-Forwarded-For) se cred DOAR cand
  // cererea vine de la nginx (loopback). Inainte, X-Real-IP era acceptat de la orice peer:
  // daca backend-ul era accesat direct, atacatorul isi trimitea singur alt X-Real-IP la
  // fiecare cerere si ocolea complet limitarea de login (fiecare incercare = "alt IP").
  if (isLoopbackPeer(request)) {
    const real = (request.headers["x-real-ip"] ?? "").toString().trim();

    if (real !== "") {
      return real;
    }

    const forwarded = (request.headers["x-forwarded-for"] ?? "").toString().split(",")[0]?.trim() ?? "";

    if (forwarded !== "") {
      return forwarded;
    }
  }

  return remote === "" ? "necunoscut" : remote;
};

const bucketKey = (request: Request): string => {
  const body = request.body as { email?: unknown } | undefined;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

  return `${resolveClientIp(request)}|${email}`;
};

/** Arunca 429 daca IP-ul + emailul sunt blocate (se apeleaza inainte de verificarea parolei). */
export const loginRateLimitGuard = (request: Request, _response: Response, next: NextFunction): void => {
  const now = Date.now();
  pruneExpired(now);

  const bucket = buckets.get(bucketKey(request));

  if (bucket !== undefined && bucket.blocked_until > now) {
    const minutes = Math.max(1, Math.ceil((bucket.blocked_until - now) / 60000));
    next(new RateLimitExceededException(`Prea multe incercari de autentificare. Reincearca in ${minutes} minute.`));
    return;
  }

  next();
};

/** Se apeleaza dupa o autentificare reusita. */
export const resetLoginAttempts = (request: Request): void => {
  buckets.delete(bucketKey(request));
};

/** Se apeleaza dupa o autentificare esuata. */
export const registerFailedLogin = (request: Request): void => {
  const now = Date.now();
  const key = bucketKey(request);
  const existing = buckets.get(key);

  if (existing === undefined || now - existing.first_at > WINDOW_MS) {
    buckets.set(key, { failed: 1, first_at: now, blocked_until: 0 });
    return;
  }

  existing.failed += 1;

  if (existing.failed >= MAX_FAILED_ATTEMPTS) {
    existing.blocked_until = now + WINDOW_MS;
  }
};

/** Doar pentru teste/diagnostic. */
export const loginRateLimitStatus = (): { buckets: number; max_attempts: number; window_minutes: number } => ({
  buckets: buckets.size,
  max_attempts: MAX_FAILED_ATTEMPTS,
  window_minutes: WINDOW_MS / 60000,
});
