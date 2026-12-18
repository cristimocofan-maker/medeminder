/**
 * MED-GCAL-OAUTH-002E-IMPL: constante pentru fluxul OAuth real (Google Calendar).
 *
 * Reguli:
 *   - secretele se citesc EXCLUSIV din variabile de mediu, la apel;
 *   - scope-urile sunt minimale: identitate pentru email + calendar (citire + evenimente);
 *   - URL-urile Google au valori oficiale implicite; variabilele de override exista DOAR
 *     pentru testele automate (stub local), nu se seteaza in productie.
 */

export const GOOGLE_OAUTH_CONFIG_ENV = {
  clientId: "GOOGLE_OAUTH_CLIENT_ID",
  clientSecret: "GOOGLE_OAUTH_CLIENT_SECRET",
  redirectUri: "GOOGLE_OAUTH_REDIRECT_URI",
} as const;

export const GOOGLE_OAUTH_DEFAULT_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_OAUTH_DEFAULT_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_OAUTH_DEFAULT_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

/** Override-uri DOAR pentru teste (stub local). In productie nu se seteaza. */
export const GOOGLE_OAUTH_AUTH_URL_ENV = "GOOGLE_OAUTH_AUTH_URL";
export const GOOGLE_OAUTH_TOKEN_URL_ENV = "GOOGLE_OAUTH_TOKEN_URL";
export const GOOGLE_OAUTH_USERINFO_URL_ENV = "GOOGLE_OAUTH_USERINFO_URL";
export const GOOGLE_OAUTH_CALENDAR_LIST_URL_ENV = "GOOGLE_OAUTH_CALENDAR_LIST_URL";

export const GOOGLE_OAUTH_DEFAULT_CALENDAR_LIST_URL =
  "https://www.googleapis.com/calendar/v3/users/me/calendarList";

/** Durata de viata a selectiei de calendar (intre callback si confirmare). */
export const GOOGLE_OAUTH_FLOW_TTL_SECONDS = 600;

/** Numarul maxim de calendare afisate la selectie. */
export const GOOGLE_OAUTH_MAX_CALENDARS = 30;

/** Permisiunile cerute (minimul necesar pentru MVP). */
export const GOOGLE_OAUTH_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
] as const;

/** Valabilitatea parametrului `state` (protectie CSRF), in secunde. */
export const GOOGLE_OAUTH_STATE_TTL_SECONDS = 600;

/** Numele cookie-ului HttpOnly care poarta codul invitatiei pe durata redirectarii. */
export const GOOGLE_OAUTH_FLOW_COOKIE_NAME = "gcal_flow";

/** Cookie-ul este limitat la rutele de calendar. */
export const GOOGLE_OAUTH_FLOW_COOKIE_PATH = "/google-calendar";

export const GOOGLE_OAUTH_REQUEST_TIMEOUT_MS = 8000;

/** Calendarul folosit in MVP (fara selectie multipla). */
export const GOOGLE_OAUTH_DEFAULT_CALENDAR_ID = "primary";

/** Prefixul sub care sunt montate rutele publice (folosit si la construirea linkurilor). */
export const GOOGLE_OAUTH_PUBLIC_BASE_PATH = "/google-calendar";

export const GOOGLE_OAUTH_ROUTE_PATHS = {
  connectPage: "/connect",
  start: "/oauth/start",
  callback: "/oauth/callback",
  complete: "/oauth/complete",
} as const;
