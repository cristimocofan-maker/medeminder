import type { AuthSession } from "../types/auth";

/**
 * MED-SAAS-013 (cererea utilizatorului, 21.12.2026): „aplicația încă deconectează utilizatorul,
 * ar trebui să îl țină conectat pînă la deconectare manuală, sau 30 zile inactivitate”.
 *
 * Sesiunea era ținută în `sessionStorage`, care se golește cînd se închide fila / browserul
 * (pe telefon: de fiecare dată cînd sistemul inchide pagina) — de aceea apărea ca „m-a
 * deconectat”, deși tokenul e valabil 365 de zile. Acum sesiunea stă în `localStorage`
 * (persistentă) și expiră doar la deconectarea manuală sau după 30 de zile fără activitate.
 */
const sessionStorageKey = import.meta.env.VITE_SESSION_STORAGE_KEY ?? "medreminder.session";
// Cheia sub care erau salvate sesiunile înainte (variabila VITE_ lipsea → „undefined”).
const legacySessionStorageKeys = [sessionStorageKey, "undefined"];
const activityStorageKey = "medreminder.session.last_activity";

/** 30 de zile fără nicio activitate a utilizatorului → sesiunea se închide. */
const INACTIVITY_LIMIT_MS = 30 * 24 * 60 * 60 * 1000;
/** „Atingerea” activității se scrie cel mult o dată pe minut. */
const TOUCH_THROTTLE_MS = 60_000;

let ultimulTouch = 0;

const decodeJwtPayload = (token: string): { exp?: number } | null => {
  const tokenParts = token.split(".");

  if (tokenParts.length < 2) {
    return null;
  }

  try {
    const normalizedPayload = tokenParts[1].replace(/-/g, "+").replace(/_/g, "/");
    const paddedPayload = normalizedPayload.padEnd(Math.ceil(normalizedPayload.length / 4) * 4, "=");
    const decodedPayload = window.atob(paddedPayload);

    return JSON.parse(decodedPayload) as { exp?: number };
  } catch {
    return null;
  }
};

const isSessionExpired = (session: AuthSession): boolean => {
  const payload = decodeJwtPayload(session.access_token);

  if (payload?.exp === undefined || !Number.isFinite(payload.exp)) {
    return false;
  }

  return payload.exp * 1000 <= Date.now();
};

const citesteActivitatea = (): number => {
  const raw = window.localStorage.getItem(activityStorageKey);
  const value = raw === null ? Number.NaN : Number(raw);

  return Number.isFinite(value) ? value : 0;
};

const scrieActivitatea = (moment: number): void => {
  try {
    window.localStorage.setItem(activityStorageKey, String(moment));
  } catch {
    // mod privat / storage plin: sesiunea rămîne oricum în memorie pentru fila curentă
  }
};

export const authSessionStorage = {
  read(): AuthSession | null {
    let rawValue = window.localStorage.getItem(sessionStorageKey);

    // Migrare: sesiunea veche stătea în sessionStorage — o mutăm în localStorage, ca să nu
    // fie nevoie de o nouă autentificare la prima încărcare după actualizare.
    if (rawValue === null) {
      for (const legacyKey of legacySessionStorageKeys) {
        const legacy = window.sessionStorage.getItem(legacyKey);

        if (legacy !== null) {
          try {
            window.localStorage.setItem(sessionStorageKey, legacy);
            window.sessionStorage.removeItem(legacyKey);
            rawValue = legacy;
            scrieActivitatea(Date.now());
            break;
          } catch {
            rawValue = legacy;
            break;
          }
        }
      }
    }

    if (rawValue === null) {
      return null;
    }

    try {
      const parsedSession = JSON.parse(rawValue) as AuthSession;
      const activitate = citesteActivitatea();

      if (activitate > 0 && Date.now() - activitate > INACTIVITY_LIMIT_MS) {
        authSessionStorage.clear();
        return null;
      }

      if (isSessionExpired(parsedSession)) {
        authSessionStorage.clear();
        return null;
      }

      authSessionStorage.touch();

      return parsedSession;
    } catch {
      authSessionStorage.clear();
      return null;
    }
  },
  write(session: AuthSession): void {
    window.localStorage.setItem(sessionStorageKey, JSON.stringify(session));
    ultimulTouch = Date.now();
    scrieActivitatea(ultimulTouch);
  },
  /** Utilizatorul lucrează: prelungește sesiunea (cel mult o scriere pe minut). */
  touch(): void {
    const acum = Date.now();

    if (acum - ultimulTouch < TOUCH_THROTTLE_MS) {
      return;
    }

    if (window.localStorage.getItem(sessionStorageKey) === null) {
      return;
    }

    ultimulTouch = acum;
    scrieActivitatea(acum);
  },
  clear(): void {
    window.localStorage.removeItem(sessionStorageKey);
    window.localStorage.removeItem(activityStorageKey);

    for (const legacyKey of legacySessionStorageKeys) {
      window.sessionStorage.removeItem(legacyKey);
    }
  },
};

/**
 * MED-SAAS-001: cand un superadmin intra in spatiul unei clinici, sesiunea lui
 * initiala este pastrata local, ca sa poata reveni in platforma fara sa se relogheze.
 */
const impersonationReturnKey = "medreminder.superadmin.return_session";

export const impersonationStorage = {
  saveReturnSession(session: AuthSession): void {
    window.localStorage.setItem(impersonationReturnKey, JSON.stringify(session));
  },
  readReturnSession(): AuthSession | null {
    const rawValue = window.localStorage.getItem(impersonationReturnKey);

    if (rawValue === null) {
      return null;
    }

    try {
      return JSON.parse(rawValue) as AuthSession;
    } catch {
      window.localStorage.removeItem(impersonationReturnKey);
      return null;
    }
  },
  clear(): void {
    window.localStorage.removeItem(impersonationReturnKey);
  },
  isImpersonating(): boolean {
    return window.localStorage.getItem(impersonationReturnKey) !== null;
  },
};
