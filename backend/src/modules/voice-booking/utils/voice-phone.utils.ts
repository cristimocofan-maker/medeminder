/**
 * MED-VOICE-PHONE-006: ce numar salvam pentru pacient.
 *
 * Problema reala (apel 06.11.2026, 18:18): clientul a spus "numarul de pe care sun", modelul a
 * completat numarul clinicii, iar backendul a respins cererea cu PATIENT_PHONE_IS_CLINIC — agentul
 * a interpretat refuzul ca "intervalul s-a ocupat" si apelul s-a terminat fara programare.
 *
 * Regula noua: numarul spus de pacient are prioritate, dar numai daca este complet si NU este al
 * clinicii; altfel se foloseste numarul de pe care s-a primit apelul (`system__caller_id`), care
 * vine din telefonie si nu poate fi inventat de model. Abia daca nici acesta nu e utilizabil
 * rămâne null, iar fluxul cere numarul de la pacient.
 */
export const pickPatientPhone = (
  clinicPhones: readonly string[],
  spokenPhone: string | null | undefined,
  callerId: string | null | undefined,
): string | null => {
  const numereleClinicii = new Set(
    clinicPhones.map((numar) => normalizePhoneDigits(numar)).filter((cifre) => cifre !== ""),
  );

  const utilizabil = (value: string | null | undefined): string | null => {
    const curat = String(value ?? "").trim();

    if (curat === "" || !isCompleteRoPhone(curat)) {
      return null;
    }

    return numereleClinicii.has(normalizePhoneDigits(curat)) ? null : curat;
  };

  return utilizabil(spokenPhone) ?? utilizabil(callerId) ?? null;
};

/**
 * MED-VOICE-PHONE-007: apel primit prin numărul clinicii, deviat către agent.
 *
 * Sursa (utilizator, 19.12.2026): „Acest nr este deviat catre agentul nostru si trebuie sa ii
 * permita sa faca rezervarile.”
 *
 * Când apelul vine prin numărul clinicii deviat, `system__caller_id` este chiar numărul clinicii
 * (ex. 0351 430 076 = 0351430076). Numărul acesta NU poate fi telefonul pacientului, dar nici nu
 * mai are voie să oprească rezervarea (înainte: `PATIENT_PHONE_IS_CLINIC` → agentul spunea „eroare
 * tehnică”). Rămâne gol până când pacientul spune un număr personal.
 */
export const patientPhoneOrEmpty = (
  clinicPhones: readonly string[],
  spokenPhone: string | null | undefined,
  callerId: string | null | undefined,
): string => pickPatientPhone(clinicPhones, spokenPhone, callerId) ?? "";

/**
 * MED-VOICE-PHONE-003: telefonul pacientului in fluxul vocal (hold + confirmare).
 *
 * Reguli (din apelurile reale din 05-06.11):
 *  - comparatia se face DOAR pe forma internationala romaneasca: 40 + 9 cifre;
 *  - un numar national de 9 cifre care incepe cu 0 este INCOMPLET (ii lipseste o cifra)
 *    si NU are voie sa devina un numar international inventat (072733290 -> 40072733290);
 *    inainte, acest numar inventat trecea de validare si ajungea in cererea vocala;
 *  - numarul rostit se construieste din forma validata si normalizata, ca agentul sa nu
 *    poata rosti alt numar decat cel salvat ("poceala" la recapitulare);
 *  - un numar incomplet nu se rosteste deloc: se cere din nou pacientului.
 */

const SPOKEN_DIGITS_RO = ["zero", "unu", "doi", "trei", "patru", "cinci", "șase", "șapte", "opt", "nouă"];

/** Numar romanesc complet: 40 + prefix de retea (2 fix, 3 fix, 7 mobil) + 8 cifre. */
export const RO_PHONE_PATTERN = /^40[237]\d{8}$/;

/**
 * Cifrele numarului, in forma internationala cand este posibil.
 * Nu inventeaza prefixe: un 0 urmat de 8 cifre rămâne un numar incomplet.
 */
export const normalizePhoneDigits = (value: string | null | undefined): string => {
  let digits = String(value ?? "").replace(/\D/g, "");

  if (digits === "") {
    return "";
  }

  if (digits.startsWith("0040")) {
    digits = digits.slice(2);
  }

  if (digits.startsWith("40") && digits.length === 11) {
    return digits;
  }

  // Numar national complet: 0 + 9 cifre.
  if (digits.length === 10 && digits.startsWith("0")) {
    return `4${digits}`;
  }

  // Numar national fara 0 in fata: 9 cifre care incep cu prefix de retea.
  if (digits.length === 9 && /^[237]/.test(digits)) {
    return `40${digits}`;
  }

  return digits;
};

/** Numai un numar romanesc complet poate identifica un pacient. */
export const isCompleteRoPhone = (value: string | null | undefined): boolean =>
  RO_PHONE_PATTERN.test(normalizePhoneDigits(value));

/** Forma nationala rostita: 0 + 9 cifre (0727 332 908). */
export const localRoPhone = (value: string | null | undefined): string => {
  const digits = normalizePhoneDigits(value);

  return RO_PHONE_PATTERN.test(digits) ? `0${digits.slice(2)}` : "";
};

/** Un numar de tip 0700000000 / 07xxxxxxxx nu reprezinta un pacient real. */
export const isPlaceholderPhone = (value: string | null | undefined): boolean => {
  const digits = normalizePhoneDigits(value);

  if (!RO_PHONE_PATTERN.test(digits)) {
    return true;
  }

  return /0{5,}$/.test(digits) || /^40(0{5,}|1234567)/.test(digits);
};

/**
 * Numarul spus in cuvinte, cifra cu cifra, exact din forma salvata.
 * Gol daca numarul nu este complet: agentul trebuie sa intrebe din nou, nu sa rosteasca
 * un numar pe care sistemul nu il are.
 */
export const spokenPhoneWords = (rawPhone: string | null | undefined): string => {
  const digits = normalizePhoneDigits(rawPhone);
  const afisat = RO_PHONE_PATTERN.test(digits) ? `0${digits.slice(2)}` : digits;

  if (!RO_PHONE_PATTERN.test(digits) && (afisat.length < 10 || afisat.length > 15)) {
    return "";
  }

  return afisat
    .split("")
    .map((digit) => SPOKEN_DIGITS_RO[Number(digit)] ?? digit)
    .join(" ");
};
