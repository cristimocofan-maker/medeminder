/**
 * MED-FLOW-002: starile programarii nu se mai aleg de mana, se DERIVA din
 * faptele inregistrate (raspunsul pacientului si momentele operaționale).
 *
 * Motivul: coloana appointment_status era scrisa separat de fiecare buton, asa
 * ca puteau aparea contradictii - "Finalizata" fara incasare, "Confirmata"
 * fara niciun raspuns, etc. Acum are o singura sursa de adevar.
 */

export type AppointmentStatusValue =
  | "Programată"
  | "Confirmată"
  | "Cerere de reprogramare"
  | "Anulată"
  | "Finalizată";

export interface AppointmentFlowState {
  appointment_status: string;
  confirmation_status: string;
  paid_at: string | Date | null;
  results_finalized_at: string | Date | null;
  checked_in_at: string | Date | null;
  in_cabinet_at: string | Date | null;
}

const areValoare = (valoare: string | Date | null | undefined): boolean =>
  valoare !== null && valoare !== undefined && String(valoare).trim() !== "";

/**
 * Ordinea de prioritate (prima care se potriveste castiga):
 *   1. anulata          - un fapt definitiv, nu se rescrie
 *   2. finalizata       - doar cand exista incasare (paid_at)
 *   3. reprogramare     - pacientul a cerut mutarea
 *   4. confirmata       - exista un raspuns real al pacientului
 *   5. programata       - restul
 */
export const deriveAppointmentStatus = (stare: AppointmentFlowState): AppointmentStatusValue => {
  if (stare.appointment_status === "Anulată" || stare.confirmation_status === "Răspuns NU") {
    return "Anulată";
  }

  if (areValoare(stare.paid_at)) {
    return "Finalizată";
  }

  if (stare.confirmation_status === "Răspuns REPROGRAMEAZĂ") {
    return "Cerere de reprogramare";
  }

  if (stare.confirmation_status === "Răspuns DA") {
    return "Confirmată";
  }

  return "Programată";
};

/** Pacientul a ajuns fizic in clinica. */
export const esteSosit = (stare: AppointmentFlowState): boolean => areValoare(stare.checked_in_at);

/** Pacientul este in cabinet (consult inceput). */
export const esteInCabinet = (stare: AppointmentFlowState): boolean => areValoare(stare.in_cabinet_at);

/** Rezultatul a fost emis (consult inchis). */
export const areRezultatEmis = (stare: AppointmentFlowState): boolean => areValoare(stare.results_finalized_at);

/** Vizita este platita (poate fi si partial). */
export const esteIncasat = (stare: AppointmentFlowState): boolean => areValoare(stare.paid_at);
