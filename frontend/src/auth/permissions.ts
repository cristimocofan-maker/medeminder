import type { AuthUser } from "../shared/types/auth";

/**
 * MED-RBAC-001: rolurile din clinică.
 *
 * `user_role_label` este text liber, setat din platformă (Administrator / Recepție / Medic,
 * dar și variante ca "manager", "doctor", "asistent"), deci potrivirea se face tolerant.
 * Implicit (etichetă necunoscută) = "receptie", adică cel mai restrâns set de ecrane —
 * niciodată nu deschidem zone sensibile din cauza unei etichete scrise greșit.
 */
export type ClinicRole = "administrator" | "receptie" | "medic";

export const resolveClinicRole = (user: AuthUser | undefined): ClinicRole => {
  if (user === undefined) {
    return "receptie";
  }

  const label = (user.user_role_label ?? "").toLocaleLowerCase("ro-RO");

  if (
    user.is_super_admin === true ||
    label.includes("administ") ||
    label.includes("manager") ||
    label.includes("proprietar")
  ) {
    return "administrator";
  }

  if (label.includes("medic") || label.includes("doctor")) {
    return "medic";
  }

  return "receptie";
};

/**
 * Zonele permise pe rol (prefixe de rută). "administrator" vede toate modulele clinicii;
 * zona de platformă (/platforma) rămâne separată, doar pentru superadmin.
 */
const ROLE_PATHS: Record<ClinicRole, readonly string[]> = {
  administrator: ["*"],
  // MED-CALLS-002: receptia primeste si ecranul "Cereri" (solicitarile venite din apeluri).
  receptie: ["/", "/programari", "/pacienti", "/cereri", "/mesaje", "/reveniri", "/raspunsuri"],
  medic: ["/", "/programari", "/pacienti", "/consultatii", "/zona-medicului"],
};

export const canAccessPath = (role: ClinicRole, pathname: string): boolean => {
  const allowed = ROLE_PATHS[role];

  if (allowed.includes("*")) {
    return true;
  }

  return allowed.some((prefix) =>
    prefix === "/" ? pathname === "/" : pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
};

/** Zona medicului: doar medicul și managerul clinicii (superadminul vede tot). */
export const canSeeDoctorArea = (role: ClinicRole): boolean => role === "administrator" || role === "medic";

export const roleLabelRo = (role: ClinicRole): string =>
  role === "administrator" ? "Manager" : role === "medic" ? "Medic" : "Recepție";
