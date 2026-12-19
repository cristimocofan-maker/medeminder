export const AUTH_ROUTE_PATHS = {
  login: "/login",
  logout: "/logout",
  me: "/me",
  // MED-RBAC-005: managerul clinicii își alege singur dacă este și medic (users.doctor_id).
  meDoctor: "/me/doctor",
} as const;

export const AUTH_TOKEN_TYPE = "Bearer";