/**
 * MED-RBAC-001: rezolvarea rolului de clinica din `users.user_role_label`.
 *
 * `user_role_label` este text liber, scris din platforma ("Administrator", "Recepție",
 * "Operator", "recepționer", "Medic"...). Frontend-ul (`frontend/src/auth/permissions.ts`)
 * il rezolva deja tolerant (fara diacritice, pe radical), deci gardurile din backend trebuie
 * sa foloseasca exact aceeasi regula - altfel un cont de receptie cu eticheta "Recepție"
 * sau "Operator" vede ecranul, dar primeste 403 la fiecare actiune.
 */
export type ClinicRole = "administrator" | "receptie" | "medic";

const DIACRITICS = /[\u0300-\u036f]/g;

/** Literele cu virgula dedesubt (ș/ț) nu se descompun in NFD, deci se inlocuiesc explicit. */
const normalizeRoleLabel = (label: string): string =>
  label
    .trim()
    .toLowerCase()
    .replace(/[șş]/g, "s")
    .replace(/[țţ]/g, "t")
    .normalize("NFD")
    .replace(DIACRITICS, "");

export const resolveClinicRole = (label: string | null | undefined): ClinicRole => {
  const normalized = normalizeRoleLabel(label ?? "");

  if (normalized.includes("administ") || normalized.includes("manager") || normalized.includes("proprietar")) {
    return "administrator";
  }

  if (normalized.includes("medic") || normalized.includes("doctor")) {
    return "medic";
  }

  return "receptie";
};

/**
 * Munca de receptie (cererile din apeluri, rezervarile temporare din wizard) se face de
 * receptie - inclusiv conturile etichetate "operator"/"receptioner"/"asistent" - si de manager.
 * Medicul nu are acces la aceste operatii.
 */
export const canHandleReceptionWork = (label: string | null | undefined): boolean => {
  const role = resolveClinicRole(label);

  return role === "administrator" || role === "receptie";
};
