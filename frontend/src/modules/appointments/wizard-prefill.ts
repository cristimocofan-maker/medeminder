/**
 * MED-UX-WIZ-016: datele cererii care trebuie sa ajunga in wizardul de programare.
 *
 * Ele calatoresc in URL (`?doctor_id=..&location_id=..&start=..&phone=..&name=..`), dar URL-ul
 * se pierde daca pagina se reincarca / se redeschide fara parametri (de ex. reincarcarea
 * automata declansata de `vite:preloadError` dupa un deploy). Din acest motiv, exact aceleasi
 * date se salveaza in `sessionStorage` in momentul in care se apasa „Programează” in /cereri,
 * iar wizardul le foloseste ca rezerva atunci cand URL-ul nu are niciun parametru de pre-completare.
 */
export interface WizardPrefill {
  doctorId: number | null;
  end: string;
  locationId: number | null;
  name: string;
  patientId: number | null;
  phone: string;
  start: string;
  storedAt: number;
  /** MED-VOICE-REQ-005: cererea vocală din spatele programării (se inchide la creare). */
  voiceRequestId: number | null;
}

const WIZARD_PREFILL_KEY = "medreminder.wizard-prefill";
/** O pre-completare veche nu trebuie sa „otraveasca” o programare noua pornita mai tarziu. */
const WIZARD_PREFILL_TTL_MS = 30 * 60_000;

export const saveWizardPrefill = (prefill: Omit<WizardPrefill, "storedAt">): void => {
  try {
    window.sessionStorage.setItem(WIZARD_PREFILL_KEY, JSON.stringify({ ...prefill, storedAt: Date.now() }));
  } catch {
    // sessionStorage poate fi blocat (navigare privata); URL-ul ramane calea principala.
  }
};

export const readWizardPrefill = (): WizardPrefill | null => {
  try {
    const brut = window.sessionStorage.getItem(WIZARD_PREFILL_KEY);

    if (brut === null) {
      return null;
    }

    const parsat = JSON.parse(brut) as Partial<WizardPrefill>;

    if (typeof parsat.storedAt !== "number" || Date.now() - parsat.storedAt > WIZARD_PREFILL_TTL_MS) {
      window.sessionStorage.removeItem(WIZARD_PREFILL_KEY);
      return null;
    }

    return {
      doctorId: typeof parsat.doctorId === "number" ? parsat.doctorId : null,
      end: typeof parsat.end === "string" ? parsat.end : "",
      locationId: typeof parsat.locationId === "number" ? parsat.locationId : null,
      name: typeof parsat.name === "string" ? parsat.name : "",
      patientId: typeof parsat.patientId === "number" ? parsat.patientId : null,
      phone: typeof parsat.phone === "string" ? parsat.phone : "",
      start: typeof parsat.start === "string" ? parsat.start : "",
      storedAt: parsat.storedAt,
      voiceRequestId: typeof parsat.voiceRequestId === "number" ? parsat.voiceRequestId : null,
    };
  } catch {
    return null;
  }
};

export const clearWizardPrefill = (): void => {
  try {
    window.sessionStorage.removeItem(WIZARD_PREFILL_KEY);
  } catch {
    // nimic de curatat
  }
};
