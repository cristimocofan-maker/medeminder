import { CalendarClock, Check, FileText, LoaderCircle, Mail, Printer } from "lucide-react";
import { Select } from "../../../shared/ui/select";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentClinicProfile } from "../../clinics/clinics.api";
import { buildDocumentHtml } from "../../../shared/documents/document-template";
import { getAppointmentResults, saveAppointmentResults, sendAppointmentResultsEmail } from "../appointment-results.api";
import { FollowUpDateField } from "./FollowUpDateField";
// MED-TZ-003: ora României peste tot.
import { roAddDays, roDateKey } from "../../../shared/time/ro-time";

export interface VisitResultsWorkspaceProps {
  appointmentId: number | null;
  doctorId: number | null;
  doctorName: string;
  patientBirthDate: string | null;
  patientCity: string | null;
  patientCnp: string | null;
  patientEmail: string | null;
  patientName: string;
  patientPhone: string | null;
  specializationName: string | null;
  visitAgeLabel: string | null;
  visitLabel: string;
  /** MED-FLOW-001: "Emite rezultatul" - inchide consultatia si duce la incasare.
   *  MED-FLOW-003: la re-emitere, motivul corectiei e obligatoriu (se trimite mai departe). */
  onEmitResult?: (motiv?: string) => Promise<void> | void;
  /** true dupa ce rezultatul a fost emis (consult inchis). */
  resultsFinalizedAt?: string | null;
}

interface VisitResultDraft {
  symptoms: string;
  diagnosis: string;
  investigations: string;
  observations: string;
  recommendations: string;
  treatment: string;
  followUpEnabled: boolean;
  followUpDate: string;
  followUpTime: string;
  notificationLeadDays: string;
}

const EMPTY_VISIT_RESULT: VisitResultDraft = {
  symptoms: "",
  diagnosis: "",
  investigations: "",
  observations: "",
  recommendations: "",
  treatment: "",
  followUpEnabled: false,
  followUpDate: "",
  followUpTime: "",
  notificationLeadDays: "3",
};

const NOTIFICATION_LEAD_OPTIONS = [
  { value: "1", label: "Cu 1 zi înainte" },
  { value: "3", label: "Cu 3 zile înainte" },
  { value: "7", label: "Cu 7 zile înainte" },
  { value: "14", label: "Cu 14 zile înainte" },
] as const;

/** Presetari rapide pentru control: nimeni nu trebuie să tasteze o dată. */
const FOLLOW_UP_PRESETS = [
  { label: "10 zile", days: 10 },
  { label: "1 lună", months: 1 },
  { label: "2 luni", months: 2 },
  { label: "3 luni", months: 3 },
  { label: "6 luni", months: 6 },
  { label: "1 an", months: 12 },
] as const;

const toIsoDate = (date: Date): string => roDateKey(date);

/**
 * MED-FLOW-005: controlul urmator se propune automat, pe specialitate, ca sa nu
 * fie tastat de mana si sa nu fie uitat (dupa emiterea rezultatului el ramane
 * temperatura pe care clinica o pierde cel mai usor).
 */
const suggestFollowUpDate = (specializationName: string | null): string => {
  const nume = (specializationName ?? "").toLowerCase();
  const zile = nume.includes("ortodon")
    ? 30
    : nume.includes("implant") || nume.includes("chirurg")
      ? 10
      : nume.includes("parodont")
        ? 90
        : nume.includes("pediat") || nume.includes("copii")
          ? 180
          : 90;
  const data = new Date();
  data.setDate(data.getDate() + zile);

  return toIsoDate(data);
};

const computePresetDate = (preset: { days?: number; months?: number }): string => {
  const date = new Date();

  if (preset.months !== undefined) {
    date.setMonth(date.getMonth() + preset.months);
  }

  if (preset.days !== undefined) {
    date.setDate(date.getDate() + preset.days);
  }

  return toIsoDate(date);
};

const STORAGE_PREFIX = "medreminder.visit-result.";

const formatRomanianDate = (isoDate: string): string => {
  if (isoDate.trim() === "") {
    return "-";
  }

  const parsed = new Date(isoDate);

  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit", year: "numeric" }).format(parsed);
};

/** Data la care trebuie trimisa notificarea = data controalelor minus zilele alese. */
const computeNotificationDate = (followUpDate: string, leadDays: string): string => {
  if (followUpDate.trim() === "") {
    return "";
  }

  const parsed = new Date(followUpDate);

  if (Number.isNaN(parsed.getTime())) {
    return "";
  }

  // MED-TZ-003: data se scade pe ziua din ora României, nu pe ziua din UTC (elimina decalajul de o zi).
  return roDateKey(roAddDays(followUpDate.slice(0, 10), -Number(leadDays || "0")));
};

const readStoredDraft = (appointmentId: number | null): VisitResultDraft => {
  if (appointmentId === null) {
    return EMPTY_VISIT_RESULT;
  }

  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${appointmentId}`);

    if (raw === null) {
      return EMPTY_VISIT_RESULT;
    }

    const parsed = JSON.parse(raw) as Partial<VisitResultDraft>;
    const merged: VisitResultDraft = { ...EMPTY_VISIT_RESULT, ...parsed };

    if (typeof parsed.followUpEnabled !== "boolean") {
      merged.followUpEnabled = merged.followUpDate.trim() !== "";
    }

    return merged;
  } catch {
    return EMPTY_VISIT_RESULT;
  }
};

export const VisitResultsWorkspace = ({
  appointmentId,
  doctorId,
  doctorName,
  patientBirthDate,
  patientCity,
  patientCnp,
  patientEmail,
  patientName,
  patientPhone,
  specializationName,
  visitAgeLabel,
  visitLabel,
  onEmitResult,
  resultsFinalizedAt = null,
}: VisitResultsWorkspaceProps): JSX.Element => {
  const [draft, setDraft] = useState<VisitResultDraft>(() => readStoredDraft(appointmentId));
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [emailState, setEmailState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [emailError, setEmailError] = useState("");
  const [emitState, setEmitState] = useState<"idle" | "emitting" | "error">("idle");
  const skipNextSaveRef = useRef(true);
  const clinicProfileQuery = useQuery({
    queryKey: ["clinic-profile"],
    queryFn: getCurrentClinicProfile,
  });
  const clinicProfile = clinicProfileQuery.data ?? null;

  // MED-RESULTS-001: rezultatele vin din DB; localStorage ramane doar fallback offline.
  const storedResultsQuery = useQuery({
    queryKey: ["appointment-results", appointmentId],
    queryFn: async () => getAppointmentResults(appointmentId as number),
    enabled: appointmentId !== null,
  });

  useEffect(() => {
    if (appointmentId === null) {
      setDraft(EMPTY_VISIT_RESULT);
      return;
    }

    const remote = storedResultsQuery.data;
    skipNextSaveRef.current = true;

    if (remote === undefined || remote === null) {
      const local = readStoredDraft(appointmentId);

      /* MED-FLOW-005: consult nou, fara control stabilit -> propunem noi data. */
      if (resultsFinalizedAt === null && local.followUpDate.trim() === "") {
        local.followUpEnabled = true;
        local.followUpDate = suggestFollowUpDate(specializationName);
      }

      setDraft(local);
      return;
    }

    setDraft({
      symptoms: remote.symptoms ?? "",
      diagnosis: remote.diagnosis ?? "",
      investigations: remote.investigations ?? "",
      observations: remote.observations ?? "",
      recommendations: remote.recommendations ?? "",
      treatment: remote.treatment ?? "",
      followUpEnabled:
        remote.follow_up_enabled || (resultsFinalizedAt === null && (remote.follow_up_date ?? "").trim() === ""),
      followUpDate:
        (remote.follow_up_date ?? "").trim() !== ""
          ? (remote.follow_up_date as string)
          : resultsFinalizedAt === null
            ? suggestFollowUpDate(specializationName)
            : "",
      followUpTime: remote.follow_up_time ?? "",
      notificationLeadDays: remote.notification_lead_days ?? "3",
    });
  }, [appointmentId, storedResultsQuery.data, resultsFinalizedAt, specializationName]);

  useEffect(() => {
    if (appointmentId === null) {
      return;
    }

    window.localStorage.setItem(`${STORAGE_PREFIX}${appointmentId}`, JSON.stringify(draft));
  }, [appointmentId, draft]);

  // Salvare automata in DB, cu debounce, dupa fiecare modificare reala.
  useEffect(() => {
    if (appointmentId === null) {
      return;
    }

    // MED-FLOW-004 (C3): dupa emitere, rezultatul este blocat; nu mai salvam automat.
    if (resultsFinalizedAt !== null) {
      return;
    }

    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    setSaveState("saving");
    const timeoutId = window.setTimeout(async () => {
      try {
        await saveAppointmentResults(appointmentId, {
          symptoms: draft.symptoms,
          diagnosis: draft.diagnosis,
          investigations: draft.investigations,
          observations: draft.observations,
          recommendations: draft.recommendations,
          treatment: draft.treatment,
          follow_up_enabled: draft.followUpEnabled,
          follow_up_date: draft.followUpDate.trim() === "" ? null : draft.followUpDate,
          follow_up_time: draft.followUpTime.trim() === "" ? null : draft.followUpTime,
          notification_lead_days: draft.notificationLeadDays,
        });
        setSaveState("saved");
      } catch {
        setSaveState("error");
      }
    }, 900);

    return () => window.clearTimeout(timeoutId);
  }, [appointmentId, draft]);

  const notificationDate = useMemo(
    () => computeNotificationDate(draft.followUpDate, draft.notificationLeadDays),
    [draft.followUpDate, draft.notificationLeadDays],
  );

  const hasEmail = patientEmail !== null && patientEmail.trim() !== "";

  const updateField = <K extends keyof VisitResultDraft>(key: K, value: VisitResultDraft[K]): void => {
    setDraft((currentValue) => ({ ...currentValue, [key]: value }));
  };

  const buildSheetHtml = (): string => {
    const clinic = clinicProfile ?? null;
    const controlLabel = draft.followUpEnabled
      ? draft.followUpDate.trim() === ""
        ? null
        : `${formatRomanianDate(draft.followUpDate)}${draft.followUpTime === "" ? "" : `, ora ${draft.followUpTime}`}`
      : null;
    const contentSections: Array<{ body: string; title: string }> = [
      { body: draft.symptoms, title: "Motivul prezentării / simptome" },
      { body: draft.investigations, title: "Investigații și rezultate" },
      { body: draft.diagnosis, title: "Diagnostic" },
      { body: draft.observations, title: "Observații clinice" },
      { body: draft.recommendations, title: "Recomandări" },
      { body: draft.treatment, title: "Plan de tratament" },
    ].filter((section) => section.body.trim() !== "");

    return buildDocumentHtml({
      clinic: {
        address: clinic?.address ?? null,
        displayName: clinic?.display_name ?? "Clinica",
        email: clinic?.email ?? null,
        legalName: clinic?.legal_name ?? null,
        phone: clinic?.phone ?? null,
        registrationNumber: clinic?.registration_number ?? null,
        website: clinic?.website ?? null,
      },
      docNumber: appointmentId === null ? null : `Consultație #${appointmentId}`,
      docSubtitle: visitLabel,
      docTitle: "Fișă de consultație",
      footerNotes: [
        "Document medical generat electronic; valabil cu semnătura și parafa medicului curant.",
        "Prezentul document conține date cu caracter personal, prelucrate conform GDPR.",
      ],
      highlight:
        controlLabel === null
          ? { label: "Control recomandat", note: "Nu a fost stabilită o dată de revenire.", value: "Fără revenire" }
          : {
              label: "Control recomandat",
              note: "Programați-vă telefonic la recepție sau online.",
              value: controlLabel,
            },
      parties: [
        {
          rows: [
            { label: "Nume și prenume", value: patientName },
            { label: "CNP", value: patientCnp ?? "" },
            { label: "Data nașterii", value: patientBirthDate ?? "" },
            { label: "Vârstă", value: visitAgeLabel ?? "" },
            { label: "Telefon", value: patientPhone ?? "" },
            { label: "Email", value: patientEmail ?? "" },
            { label: "Localitate", value: patientCity ?? "" },
          ].filter((row) => row.value.trim() !== ""),
          title: "Pacient",
        },
        {
          rows: [
            { label: "Medic curant", value: doctorName },
            { label: "Specialitate", value: specializationName ?? "" },
            { label: "Unitate", value: clinic?.display_name ?? "" },
            { label: "Consultația din", value: visitLabel },
          ].filter((row) => row.value.trim() !== ""),
          title: "Medic curant",
        },
      ],
      printLabel: "Printează fișa",
      sections:
        contentSections.length === 0
          ? [{ body: "Consultație fără mențiuni înregistrate în fișă.", title: "Mențiuni" }]
          : contentSections,
      signatures: [
        { hint: specializationName ?? undefined, label: "Semnătura și parafa medicului" },
        { hint: "Am primit un exemplar", label: "Semnătura pacientului" },
      ],
      title: `Fișă de consultație - ${patientName}`,
    });
  };

  const handlePrintSheet = (): void => {
    const sheetWindow = window.open("", "_blank", "width=900,height=1000");

    if (sheetWindow === null) {
      return;
    }

    sheetWindow.document.write(buildSheetHtml());
    sheetWindow.document.close();
    sheetWindow.focus();
  };

  // MED-FLOW-001: "Emite rezultatul" - inchide consultatia si trimite fluxul la incasare.
  const handleEmitResult = async (): Promise<void> => {
    if (appointmentId === null || onEmitResult === undefined || emitState === "emitting") {
      return;
    }

    setEmitState("emitting");

    try {
      /* MED-FLOW-003: daca rezultatul exista deja, corectia cere un motiv scris. */
      let motiv: string | undefined;

      if (resultsFinalizedAt !== null) {
        const raspuns = window.prompt("Rezultatul a fost deja emis. Scrie motivul corectiei (minim 5 caractere):", "");

        if (raspuns === null) {
          setEmitState("idle");
          return;
        }

        if (raspuns.trim().length < 5) {
          window.alert("Motivul trebuie sa aiba minim 5 caractere.");
          setEmitState("idle");
          return;
        }

        motiv = raspuns.trim();
      }

      await saveAppointmentResults(appointmentId, {
        symptoms: draft.symptoms,
        diagnosis: draft.diagnosis,
        investigations: draft.investigations,
        observations: draft.observations,
        recommendations: draft.recommendations,
        treatment: draft.treatment,
        follow_up_enabled: draft.followUpEnabled,
        follow_up_date: draft.followUpDate.trim() === "" ? null : draft.followUpDate,
        follow_up_time: draft.followUpTime.trim() === "" ? null : draft.followUpTime,
        notification_lead_days: draft.notificationLeadDays,
      });

      await onEmitResult(motiv);
      setSaveState("saved");
      setEmitState("idle");
    } catch {
      setEmitState("error");
    }
  };

  const handleSendEmail = async (): Promise<void> => {
    if (!hasEmail || appointmentId === null || emailState === "sending") {
      return;
    }

    setEmailState("sending");
    setEmailError("");

    try {
      // Trimitem exact ce se vede acum pe ecran, nu ultima varianta salvata automat.
      await saveAppointmentResults(appointmentId, {
        symptoms: draft.symptoms,
        diagnosis: draft.diagnosis,
        investigations: draft.investigations,
        observations: draft.observations,
        recommendations: draft.recommendations,
        treatment: draft.treatment,
        follow_up_enabled: draft.followUpEnabled,
        follow_up_date: draft.followUpDate.trim() === "" ? null : draft.followUpDate,
        follow_up_time: draft.followUpTime.trim() === "" ? null : draft.followUpTime,
        notification_lead_days: draft.notificationLeadDays,
      });

      const result = await sendAppointmentResultsEmail(appointmentId);

      if (result.sent) {
        setSaveState("saved");
        setEmailState("sent");
        return;
      }

      setEmailState("error");
      setEmailError(result.error ?? "Emailul nu a putut fi trimis.");
    } catch (error) {
      setEmailState("error");
      setEmailError(error instanceof Error ? error.message : "Emailul nu a putut fi trimis.");
    }
  };

  return (
    <section className="rounded-3xl border border-[#E3E5DE] bg-white p-3 md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="rounded-full bg-[#EAF4F3] px-2.5 py-0.5 text-[14px] font-normal uppercase tracking-[0.16em] text-[#0F4C5C]">
            Consultația de azi
          </span>
          <h3 className="mt-2 text-lg font-medium leading-tight text-ink">Rezultate, recomandări și fișă</h3>
          <p className="mt-1 inline-flex items-center gap-1.5 text-[14px] font-normal">
            {saveState === "saving" ? (
              <span className="inline-flex items-center gap-1 text-[#5C6A6E]">
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                Se salvează în fișa pacientului...
              </span>
            ) : saveState === "saved" ? (
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <Check className="h-3.5 w-3.5" />
                Salvat în fișa pacientului
              </span>
            ) : saveState === "error" ? (
              <span className="text-rose-700">Nu s-a putut salva — se păstrează local, reîncearcă.</span>
            ) : (
              <span className="text-[#6E8189]">Se salvează automat în fișa pacientului.</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="inline-flex items-center gap-2 rounded-xl border border-[#E9ECE5] bg-white px-3 py-2 text-[14px] font-normal text-[#5C6A6E] transition hover:bg-[#F7F8F4]"
            onClick={handlePrintSheet}
            type="button"
          >
            <Printer className="h-4 w-4" />
            Generează fișa
          </button>
          <button
            className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-[14px] font-normal transition ${hasEmail && emailState !== "sending" ? "bg-primary text-white hover:bg-primary/90" : "cursor-not-allowed border border-[#E9ECE5] bg-[#F7F8F4] text-[#8B9A9C]"}`}
            disabled={!hasEmail || emailState === "sending"}
            onClick={handleSendEmail}
            title={hasEmail ? `Trimite pe ${patientEmail}` : "Pacientul nu are email completat"}
            type="button"
          >
            {emailState === "sending" ? (
              <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : (
              <Mail className="h-4 w-4" />
            )}
            {emailState === "sending"
              ? "Se trimite..."
              : emailState === "sent"
                ? "Trimite din nou"
                : "Trimite pe email"}
          </button>
          {onEmitResult !== undefined ? (
            <button
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-[14px] font-normal text-white transition hover:bg-emerald-700 disabled:opacity-60"
              disabled={emitState === "emitting"}
              onClick={() => void handleEmitResult()}
              title="Inchide consultatia si trece la incasare"
              type="button"
            >
              {emitState === "emitting" ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {resultsFinalizedAt === null ? "Emite rezultatul" : "Re-emite rezultatul"}
            </button>
          ) : null}
        </div>
      </div>

      {resultsFinalizedAt !== null ? (
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-[14px] font-normal text-emerald-700">
          <Check className="h-3.5 w-3.5" />
          Rezultat emis la{" "}
          {new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "short", timeStyle: "short" }).format(
            new Date(resultsFinalizedAt),
          )}
          . Pentru modificări, redeschide consultația din bara de pași.
        </p>
      ) : null}

      {emitState === "error" ? (
        <p className="mt-2 rounded-xl bg-[#EAF4F3] px-3 py-2 text-[14px] font-normal text-[#0F4C5C]">
          Rezultatul nu a putut fi emis. Incearca din nou.
        </p>
      ) : null}

      {emailState === "sent" ? (
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-[14px] font-normal text-emerald-700">
          <Check className="h-3.5 w-3.5" />
          Rezultatele au fost trimise pe {patientEmail}.
        </p>
      ) : null}

      {emailState === "error" ? (
        <p className="mt-2 rounded-xl bg-[#EAF4F3] px-3 py-2 text-[14px] font-normal text-[#0F4C5C]">
          Emailul nu a putut fi trimis: {emailError}
        </p>
      ) : null}

      {!hasEmail ? (
        <p className="mt-2 rounded-xl bg-[#F7F8F4] px-3 py-2 text-[14px] font-normal text-[#5C6A6E]">
          Pacientul nu are email în fișă — fișa se poate doar printa. Emailul se completează din fișa pacientului.
        </p>
      ) : (
        <p className="mt-2 text-[14px] text-[#5C6A6E]">Email disponibil: {patientEmail}</p>
      )}

      <div
        className={`mt-3 grid gap-3 xl:grid-cols-2 ${resultsFinalizedAt !== null ? "pointer-events-none opacity-60" : ""}`}
      >
        <div className="rounded-2xl border border-[#E3E5DE] bg-[#FFFFFF] p-3">
          <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-[#6E8189]">Rezultate și observații</p>
          <div className="mt-2 grid gap-2.5">
            <label className="block text-[14px] font-normal text-[#2B3438]" htmlFor="visit-symptoms">
              Simptome
              <textarea
                className="mt-1 block w-full resize-y rounded-xl border border-[#E3E5DE] bg-white px-3 py-2 text-[14px] text-ink focus:border-primary"
                id="visit-symptoms"
                onChange={(event) => updateField("symptoms", event.target.value)}
                rows={2}
                value={draft.symptoms}
              />
            </label>
            <label className="block text-[14px] font-normal text-[#2B3438]" htmlFor="visit-diagnosis">
              Diagnostic
              <textarea
                className="mt-1 block w-full resize-y rounded-xl border border-[#E3E5DE] bg-white px-3 py-2 text-[14px] text-ink focus:border-primary"
                id="visit-diagnosis"
                onChange={(event) => updateField("diagnosis", event.target.value)}
                rows={2}
                value={draft.diagnosis}
              />
            </label>
            <label className="block text-[14px] font-normal text-[#2B3438]" htmlFor="visit-investigations">
              Rezultate investigații
              <textarea
                className="mt-1 block w-full resize-y rounded-xl border border-[#E3E5DE] bg-white px-3 py-2 text-[14px] text-ink focus:border-primary"
                id="visit-investigations"
                onChange={(event) => updateField("investigations", event.target.value)}
                rows={2}
                value={draft.investigations}
              />
            </label>
            <label className="block text-[14px] font-normal text-[#2B3438]" htmlFor="visit-observations">
              Observații
              <textarea
                className="mt-1 block w-full resize-y rounded-xl border border-[#E3E5DE] bg-white px-3 py-2 text-[14px] text-ink focus:border-primary"
                id="visit-observations"
                onChange={(event) => updateField("observations", event.target.value)}
                rows={2}
                value={draft.observations}
              />
            </label>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E3E5DE] bg-[#FFFFFF] p-3">
          <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-[#6E8189]">Recomandări și revenire</p>
          <div className="mt-2 grid gap-2.5">
            <label className="block text-[14px] font-normal text-[#2B3438]" htmlFor="visit-recommendations">
              Recomandări
              <textarea
                className="mt-1 block w-full resize-y rounded-xl border border-[#E3E5DE] bg-white px-3 py-2 text-[14px] text-ink focus:border-primary"
                id="visit-recommendations"
                onChange={(event) => updateField("recommendations", event.target.value)}
                rows={2}
                value={draft.recommendations}
              />
            </label>
            <label className="block text-[14px] font-normal text-[#2B3438]" htmlFor="visit-treatment">
              Plan de tratament
              <textarea
                className="mt-1 block w-full resize-y rounded-xl border border-[#E3E5DE] bg-white px-3 py-2 text-[14px] text-ink focus:border-primary"
                id="visit-treatment"
                onChange={(event) => updateField("treatment", event.target.value)}
                rows={2}
                value={draft.treatment}
              />
            </label>

            <div className="rounded-xl border border-[#E9ECE5] bg-[#F7F8F4] p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-[#0F4C5C]" />
                  <p className="text-[14px] font-normal text-[#2B3438]">Revenire la control</p>
                </div>
                <button
                  className={`rounded-lg border px-2.5 py-1 text-[14px] font-normal transition ${draft.followUpEnabled ? "border-[#E3E5DE] bg-white text-[#0F4C5C] hover:bg-[#EAF4F3]" : "border-primary bg-primary text-white hover:bg-primary/90"}`}
                  onClick={() => {
                    if (draft.followUpEnabled) {
                      updateField("followUpEnabled", false);
                      updateField("followUpDate", "");
                      updateField("followUpTime", "");
                      return;
                    }

                    updateField("followUpEnabled", true);
                  }}
                  type="button"
                >
                  {draft.followUpEnabled ? "Fără revenire" : "Setează revenire"}
                </button>
              </div>

              {!draft.followUpEnabled ? (
                <p className="mt-1.5 text-[14px] font-normal text-[#5C6A6E]">Fără revenire la control (implicit).</p>
              ) : (
                <>
                  <label
                    className="mt-2 block text-[14px] font-normal uppercase tracking-[0.12em] text-[#6E8189]"
                    htmlFor="visit-follow-up-lead"
                  >
                    Trimitem notificarea
                    <Select
                      className="mt-1 block w-full rounded-xl border border-[#E3E5DE] bg-white px-2.5 py-1.5 text-[14px] font-normal text-ink focus:border-primary"
                      id="visit-follow-up-lead"
                      onChange={(next) => updateField("notificationLeadDays", next)}
                      options={NOTIFICATION_LEAD_OPTIONS}
                      value={draft.notificationLeadDays}
                    />
                  </label>

                  <p className="mt-2 text-[14px] font-normal text-[#5C6A6E]">
                    {notificationDate === ""
                      ? "Alege data controlului pentru a calcula notificarea."
                      : `Notificare programată pe ${formatRomanianDate(notificationDate)}.`}
                  </p>
                </>
              )}
            </div>

            {draft.followUpEnabled ? (
              <>
                <FollowUpDateField
                  doctorId={doctorId}
                  onChange={(nextDate) => updateField("followUpDate", nextDate)}
                  onChangeTime={(nextTime) => updateField("followUpTime", nextTime)}
                  value={draft.followUpDate}
                  valueTime={draft.followUpTime}
                />
                <p className="mt-1 text-[14px] text-[#5C6A6E]">
                  Propus automat pentru {specializationName ?? "aceasta specialitate"}: control la{" "}
                  {formatRomanianDate(draft.followUpDate)}. Poti schimba data sau alege un preset.
                </p>

                <div className="flex flex-wrap gap-1.5">
                  {FOLLOW_UP_PRESETS.map((preset) => {
                    const presetDate = computePresetDate(preset);
                    const isActive = draft.followUpDate === presetDate;

                    return (
                      <button
                        className={`rounded-full border px-2.5 py-1 text-[14px] font-normal transition ${isActive ? "border-primary bg-primary text-white" : "border-[#E3E5DE] bg-white text-[#5C6A6E] hover:bg-[#F4F6F0]"}`}
                        key={preset.label}
                        onClick={() => updateField("followUpDate", presetDate)}
                        type="button"
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <p className="mt-3 flex items-center gap-2 text-[14px] text-[#5C6A6E]">
        <FileText className="h-4 w-4" />
        Rezultatele se salvează automat în fișa pacientului. Emailul pleacă direct de pe server, către adresa din fișă.
      </p>
    </section>
  );
};
