import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Ban, CalendarPlus, Check, ChevronRight, Inbox, Phone, UserCheck, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AxiosError } from "axios";
import { getVoiceRequestById, listVoiceRequests, updateVoiceRequestStatus } from "./voice-requests.api";
import type { VoiceRequestDetails, VoiceRequestListItem, VoiceRequestTargetStatus } from "./voice-requests.types";
// MED-UX-WIZ-016: pre-completarea cererii se pastreaza si in sesiune, nu doar in URL.
import { saveWizardPrefill } from "../appointments/wizard-prefill";
import { FloatTextarea } from "../../shared/ui/float-field";

const pageSize = 20;

// MED-UX-063: filtrele sînt taburi orizontale; implicit se deschide „Noi”. „Refuzat” și „Expirat”
// nu fac parte din coada de lucru a recepției și nu se caută din Cereri.
const statusTabs = [
  { value: "nou", label: "Noi" },
  { value: "preluat", label: "Preluate" },
  { value: "confirmat", label: "Confirmate" },
  { value: "anulat", label: "Anulate" },
  { value: "", label: "Toate" },
];

const statusLabels: Record<string, string> = {
  nou: "Nou",
  preluat: "Preluat",
  confirmat: "Confirmat",
  refuzat: "Refuzat",
  anulat: "Anulat",
  expirat: "Expirat",
};

const statusBadgeClasses: Record<string, string> = {
  nou: "bg-amber-100 text-amber-800",
  preluat: "bg-sky-100 text-sky-800",
  confirmat: "bg-emerald-100 text-emerald-800",
  refuzat: "bg-rose-100 text-rose-800",
  anulat: "bg-slate-200 text-slate-700",
  expirat: "bg-slate-200 text-slate-700",
};

const allowedTargets = (status: string): VoiceRequestTargetStatus[] => {
  if (status === "nou") {
    return ["preluat", "refuzat", "anulat"];
  }

  if (status === "preluat") {
    return ["refuzat", "anulat"];
  }

  return [];
};

/** MED-CALLS-005: vechimea cererii, ca sa se vada imediat care asteapta de cel mai mult. */
const relativeAge = (value: string): string => {
  const diff = Date.now() - new Date(value).getTime();
  const minut = 60_000;
  const ora = 60 * minut;
  const zi = 24 * ora;

  if (diff < minut) {
    return "acum";
  }

  if (diff < ora) {
    return `acum ${Math.floor(diff / minut)} min`;
  }

  if (diff < zi) {
    return `acum ${Math.floor(diff / ora)} h`;
  }

  if (diff < 7 * zi) {
    return `acum ${Math.floor(diff / zi)} z`;
  }

  return new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "short" }).format(new Date(value));
};

/**
 * MED-CALLS-LOG-008: butonul „Apelează” de pe mobil — link `tel:`, ca telefonul să sune dintr-o
 * atingere. Se păstrează doar cifrele (+ dacă numărul începe cu +); sub 7 cifre nu face link.
 */
const telHref = (phone: string): string | null => {
  const brut = phone.trim();
  const cifre = brut.replace(/\D/g, "");

  if (cifre.length < 7) {
    return null;
  }

  return `tel:${brut.startsWith("+") ? "+" : ""}${cifre}`;
};

const formatDateTime = (value: string | null): string => {
  if (value === null) {
    return "-";
  }

  return new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "short", timeStyle: "short" }).format(new Date(value));
};

const formatPreferredInterval = (from: string | null, to: string | null): string => {
  if (from === null && to === null) {
    return "Fără preferință";
  }

  if (from !== null && to !== null) {
    const fromDate = new Date(from);
    const toDate = new Date(to);

    if (fromDate.toDateString() === toDate.toDateString()) {
      return `${new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "short" }).format(fromDate)} ${new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", timeStyle: "short" }).format(fromDate)} - ${new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", timeStyle: "short" }).format(toDate)}`;
    }

    return `${formatDateTime(from)} - ${formatDateTime(to)}`;
  }

  return formatDateTime(from ?? to);
};

/**
 * MED-CALLS-004: rezumat lizibil al cererii ("Vrea Proctologie · Dr. X · 10.11 17:00-18:00").
 * In tabel se vedeau doar numele si telefonul, iar receptia nu intelegea ce a cerut pacientul.
 */
const summaryOf = (item: VoiceRequestListItem): string => {
  const interval = formatPreferredInterval(item.preferred_from, item.preferred_to);

  return [
    item.requested_service_name ?? "orice serviciu",
    item.requested_doctor_name === null ? "oricare medic" : `Dr. ${item.requested_doctor_name}`,
    interval === "Fără preferință" ? "fără oră preferată" : interval,
  ].join("·");
};

const resolveErrorStatus = (error: unknown): number | null => {
  if (error instanceof AxiosError && error.response !== undefined) {
    return error.response.status;
  }

  return null;
};

const resolveServerMessage = (error: unknown): string | null => {
  if (error instanceof AxiosError && error.response !== undefined) {
    const payload = error.response.data as { message?: unknown } | undefined;

    if (payload !== undefined && typeof payload.message === "string" && payload.message.trim() !== "") {
      return payload.message;
    }
  }

  return null;
};

const describeError = (error: unknown): string => {
  const status = resolveErrorStatus(error);

  if (status === 401) {
    return "Sesiunea a expirat. Autentificați-vă din nou.";
  }

  if (status === 403) {
    return "Nu aveți acces la cererile din apeluri pentru această clinică.";
  }

  if (status === 503) {
    return "Modulul vocal nu este încă activat pentru această clinică.";
  }

  return "Eroare la încărcarea cererilor din apeluri. Încercați din nou.";
};

const describeActionError = (error: unknown): string => {
  const status = resolveErrorStatus(error);
  const serverMessage = resolveServerMessage(error);

  if (status === 409) {
    return serverMessage ?? "Cererea a fost deja modificată de un alt utilizator. Reîncărcați lista.";
  }

  if (status === 403) {
    return serverMessage ?? "Rolul dumneavoastră nu permite modificarea statusului cererilor.";
  }

  if (status === 404) {
    return "Cererea nu mai există sau aparține altei clinici.";
  }

  if (status === 400) {
    return serverMessage ?? "Datele trimise nu sunt valide.";
  }

  if (status === 401) {
    return "Sesiunea a expirat. Autentificați-vă din nou.";
  }

  return serverMessage ?? "Operațiunea nu a putut fi finalizată. Încercați din nou.";
};

const statusBadge = (status: string): JSX.Element => {
  const classes = statusBadgeClasses[status] ?? "bg-slate-200 text-slate-700";

  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[14px] font-normal ${classes}`}>
      {statusLabels[status] ?? status}
    </span>
  );
};

interface ListRowProps {
  item: VoiceRequestListItem;
  isBusy: boolean;
  onAction: (item: VoiceRequestListItem, target: VoiceRequestTargetStatus) => void;
  onSchedule: (item: VoiceRequestListItem) => void;
  onSelect: (id: number) => void;
}

/** MED-UX-094: tabelul are coloane proportionale si actiunile compacte, ca sa incapa in ecran. */
const ListRow = ({ item, isBusy, onAction, onSchedule, onSelect }: ListRowProps): JSX.Element => {
  const hasAppointment = item.appointment_id !== null;
  const canTake = item.status === "nou";

  return (
    <tr
      className={`border-t text-[14px] ${item.status === "nou" ? "border-l-4 border-l-[#E39B2E] bg-[#FDF1DE]/40" : ""}`}
      data-testid="voice-request-row"
    >
      <td className="px-2 py-1.5">
        <span className="block truncate font-medium text-slate-800" title={item.caller_name}>
          {item.caller_name}
        </span>
        <span className="block truncate text-[14px] text-slate-500">
          {item.caller_phone !== "" ? item.caller_phone : item.caller_phone_masked}
        </span>
      </td>

      <td className="px-2 py-1.5">
        <span className="block truncate text-slate-700" data-testid="voice-request-row-summary" title={summaryOf(item)}>
          {summaryOf(item)}
        </span>
        {item.notes === null || item.notes.trim() === "" ? (
          <span className="block truncate text-[14px] font-normal text-[#9B3B48]">Agentul nu a notat motivul</span>
        ) : (
          <span className="block truncate text-[14px] font-normal text-[#9B3B48]" title={item.notes}>
            Nerezolvat: {item.notes}
          </span>
        )}
        {hasAppointment ? (
          <span className="block truncate text-[14px] font-normal text-emerald-700">
            Programat:{" "}
            {item.appointment_start_date_time === null
              ? `#${item.appointment_id ?? ""}`
              : formatDateTime(item.appointment_start_date_time)}
          </span>
        ) : null}
      </td>

      <td className="whitespace-nowrap px-2 py-1.5 text-[14px] text-slate-500" title={formatDateTime(item.created_at)}>
        {relativeAge(item.created_at)}
      </td>

      <td className="whitespace-nowrap px-2 py-1.5" title={item.handled_by_user_email ?? undefined}>
        {statusBadge(item.status)}
      </td>

      <td className="px-2 py-1.5">
        <div className="flex items-center justify-end gap-1">
          <button
            className="button-primary min-h-0 items-center gap-1 px-2 py-1.5 text-[14px]"
            data-testid="voice-request-action-schedule"
            disabled={hasAppointment}
            onClick={() => onSchedule(item)}
            type="button"
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            {hasAppointment ? "Programat" : "Programează"}
          </button>
          {canTake ? (
            <button
              className="grid h-8 w-8 place-items-center rounded-lg border border-teal-200 bg-teal-50 text-teal-700 transition hover:bg-teal-100 disabled:opacity-60"
              data-testid="voice-request-action-preluare"
              disabled={isBusy}
              onClick={() => onAction(item, "preluat")}
              title="Preia cererea"
              type="button"
            >
              <UserCheck className="h-4 w-4" />
            </button>
          ) : null}
          {item.status === "nou" || item.status === "preluat" ? (
            <button
              className="grid h-8 w-8 place-items-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 transition hover:bg-rose-100 disabled:opacity-60"
              data-testid="voice-request-action-refuzare"
              disabled={isBusy}
              onClick={() => onAction(item, "refuzat")}
              title="Refuză"
              type="button"
            >
              <Ban className="h-4 w-4" />
            </button>
          ) : null}
          <button
            className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:text-slate-800"
            data-testid="voice-request-details-button"
            onClick={() => onSelect(item.voice_request_id)}
            title="Detalii"
            type="button"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
};

/**
 * MED-UX-094: pe ecrane mici tabelul cu cinci coloane iesea din ecran (derulare orizontala).
 * Sub `lg` fiecare cerere devine un card, cu aceleasi informatii si actiunile la indemana.
 */
const RequestCard = ({ item, isBusy, onAction, onSchedule, onSelect }: ListRowProps): JSX.Element => {
  const hasAppointment = item.appointment_id !== null;
  const canTake = item.status === "nou";
  const canReject = item.status === "nou" || item.status === "preluat";
  const telefon = item.caller_phone !== "" ? item.caller_phone : item.caller_phone_masked;
  const tel = telHref(telefon);

  return (
    <article
      className={`rounded-2xl border border-[#EDF0E8] bg-white p-3 ${
        item.status === "nou" ? "border-l-4 border-l-[#E39B2E]" : ""
      }`}
      data-testid="voice-request-card"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-800">{item.caller_name}</p>
          <p className="truncate text-[14px] text-slate-500">
            {telefon}
            {" · "}
            <span title={formatDateTime(item.created_at)}>{relativeAge(item.created_at)}</span>
          </p>
        </div>
        {statusBadge(item.status)}
      </div>

      <p className="mt-2 break-words text-[14px] text-slate-700">{summaryOf(item)}</p>
      {item.notes === null || item.notes.trim() === "" ? (
        <p className="mt-1 break-words text-[14px] text-[#9B3B48]">Agentul nu a notat motivul</p>
      ) : (
        <p className="mt-1 break-words text-[14px] text-[#9B3B48]">Nerezolvat: {item.notes}</p>
      )}
      {hasAppointment ? (
        <p className="mt-1 break-words text-[14px] text-emerald-700">
          Programat:{" "}
          {item.appointment_start_date_time === null
            ? `#${item.appointment_id ?? ""}`
            : formatDateTime(item.appointment_start_date_time)}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {tel === null ? null : (
          <a
            aria-label={`Apelează ${telefon}`}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-[#B9E7DA] bg-[#E4F6EE] px-3 py-2 text-[14px] font-medium text-[#12654C] transition active:bg-[#D3F0E4]"
            data-testid="voice-request-action-call"
            href={tel}
          >
            <Phone className="h-4 w-4" />
            Apelează
          </a>
        )}
        <button
          className="button-primary min-h-0 items-center gap-1 px-3 py-2 text-[14px]"
          data-testid="voice-request-action-schedule"
          disabled={hasAppointment}
          onClick={() => onSchedule(item)}
          type="button"
        >
          <CalendarPlus className="h-4 w-4" />
          {hasAppointment ? "Programat" : "Programează"}
        </button>
        {canTake ? (
          <button
            className="button-secondary min-h-0 items-center gap-1 px-3 py-2 text-[14px]"
            data-testid="voice-request-action-preluare"
            disabled={isBusy}
            onClick={() => onAction(item, "preluat")}
            type="button"
          >
            <UserCheck className="h-4 w-4" />
            Preia
          </button>
        ) : null}
        {canReject ? (
          <button
            className="button-secondary min-h-0 items-center gap-1 border-rose-200 px-3 py-2 text-[14px] text-rose-700"
            data-testid="voice-request-action-refuzare"
            disabled={isBusy}
            onClick={() => onAction(item, "refuzat")}
            type="button"
          >
            <Ban className="h-4 w-4" />
            Refuză
          </button>
        ) : null}
        <button
          className="button-secondary min-h-0 items-center gap-1 px-3 py-2 text-[14px]"
          data-testid="voice-request-details-button"
          onClick={() => onSelect(item.voice_request_id)}
          type="button"
        >
          Detalii
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </article>
  );
};

/** MED-UX-094: lista se deseneaza ca tabel doar cand are loc; sub `lg` devine lista de carduri. */
const useIsDesktop = (): boolean => {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => window.matchMedia("(min-width: 1024px)").matches);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const handleChange = (event: MediaQueryListEvent): void => setIsDesktop(event.matches);

    query.addEventListener("change", handleChange);

    return () => query.removeEventListener("change", handleChange);
  }, []);

  return isDesktop;
};

interface RejectReasonDialogProps {
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
  /** MED-UX-057: același dialog este folosit și la „Închide cererea” (notă pe cerere). */
  confirmLabel?: string;
  description?: string;
  placeholder?: string;
  title?: string;
}

/** MED-CALLS-002: motivul refuzului se cere o singura data, apoi se salveaza pe cerere. */
const RejectReasonDialog = ({
  isBusy,
  onCancel,
  onConfirm,
  confirmLabel = "Refuză cererea",
  description = "Se salvează pe cerere, ca să știe colegii ce s-a întâmplat.",
  placeholder = "Ex: nu avem disponibilitate în intervalul solicitat.",
  title = "Motivul refuzului",
}: RejectReasonDialogProps): JSX.Element => {
  const [reason, setReason] = useState("");
  const preaScurt = reason.trim().length < 3;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-6">
        <h2 className="text-lg font-medium text-slate-900">{title}</h2>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
        <FloatTextarea
          id="voice-request-reason"
          label="Notă"
          onChange={(event) => setReason(event.target.value)}
          textareaClassName="min-h-[90px]"
          value={reason}
          wrapperClassName="mt-3"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button className="button-secondary px-4 py-2" onClick={onCancel} type="button">
            Renunță
          </button>
          <button
            className="button-primary px-4 py-2"
            disabled={isBusy || preaScurt}
            onClick={() => onConfirm(reason.trim())}
            type="button"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

interface AfterTakeDialogProps {
  isBusy: boolean;
  item: VoiceRequestListItem;
  onClose: () => void;
  onReject: () => void;
  onSchedule: () => void;
}

/**
 * MED-UX-057: după „Preia” se deschide pasul următor — programezi, apelezi sau închizi cererea
 * (cu notă pe cerere). Operatorul nu mai rămîne cu cererea preluată și fără o acțiune evidentă.
 */
const AfterTakeDialog = ({ isBusy, item, onClose, onReject, onSchedule }: AfterTakeDialogProps): JSX.Element => {
  const telefon = item.caller_phone.trim();
  const tel = telHref(telefon !== "" ? telefon : item.caller_phone_masked);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4" onClick={onClose}>
      <div
        aria-modal="true"
        className="w-full max-w-md rounded-3xl bg-white p-6"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <p className="text-[14px] font-normal uppercase tracking-[0.14em] text-[#6E8189]">Cerere preluată</p>
        <h2 className="mt-1 text-lg font-medium text-slate-900">Ce faci mai departe?</h2>
        <p className="mt-1 text-sm text-slate-500">
          #{item.voice_request_id} · {item.caller_name}
          {telefon !== "" ? ` · ${telefon}` : ""} — cererea este acum a ta.
        </p>

        <div className="mt-4 flex flex-col gap-2">
          <button
            className="button-primary min-h-11 w-full justify-center gap-2"
            data-testid="voice-request-after-take-schedule"
            onClick={onSchedule}
            type="button"
          >
            <CalendarPlus className="h-4 w-4" />
            Programează
          </button>

          {tel === null ? null : (
            <a
              className="button-secondary min-h-11 w-full justify-center gap-2 border-[#B9E7DA] bg-[#E4F6EE] text-[#12654C]"
              data-testid="voice-request-after-take-call"
              href={tel}
            >
              <Phone className="h-4 w-4" />
              Apelează {telefon !== "" ? telefon : item.caller_phone_masked}
            </a>
          )}

          <button
            className="button-secondary min-h-11 w-full justify-center gap-2 border-rose-200 text-rose-700"
            data-testid="voice-request-after-take-close"
            disabled={isBusy}
            onClick={onReject}
            type="button"
          >
            <Ban className="h-4 w-4" />
            Închide cererea
          </button>

          <button
            className="min-h-10 w-full rounded-full px-4 py-2 text-[14px] font-normal text-[#5C6A6E] transition hover:bg-[#F7F8F4]"
            data-testid="voice-request-after-take-later"
            onClick={onClose}
            type="button"
          >
            Mai tîrziu
          </button>
        </div>
      </div>
    </div>
  );
};

interface VoiceRequestDetailsDialogProps {
  isBusy: boolean;
  onAction: (target: VoiceRequestTargetStatus) => void;
  onClose: () => void;
  voiceRequestId: number;
}

/** Detaliile complete ale unei cereri, cu actiunile de status. */
const VoiceRequestDetailsDialog = ({
  isBusy,
  onAction,
  onClose,
  voiceRequestId,
}: VoiceRequestDetailsDialogProps): JSX.Element => {
  const detailsQuery = useQuery({
    queryKey: ["voice-request", voiceRequestId],
    queryFn: () => getVoiceRequestById(voiceRequestId),
  });
  const detalii = detailsQuery.data;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-medium text-slate-900">Cerere #{voiceRequestId}</h2>
          <button
            className="grid h-8 w-8 place-items-center rounded-full text-slate-400 transition hover:bg-slate-100"
            onClick={onClose}
            title="Închide"
            type="button"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {detailsQuery.isPending ? <p className="mt-3 text-sm text-slate-500">Se încarcă…</p> : null}
        {detailsQuery.isError ? (
          <p className="mt-3 text-sm text-rose-600">Detaliile nu au putut fi încărcate.</p>
        ) : null}

        {detalii === undefined ? null : (
          <dl className="mt-4 space-y-2 text-[14px]">
            <div className="flex items-start justify-between gap-3">
              <dt className="text-slate-500">Apelant</dt>
              <dd className="text-right font-medium text-slate-800">{detalii.caller_name}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-slate-500">Telefon</dt>
              <dd className="text-right font-medium tabular-nums text-slate-800">
                {telHref(detalii.caller_phone) === null ? (
                  detalii.caller_phone
                ) : (
                  <a
                    aria-label={`Apelează ${detalii.caller_phone}`}
                    className="inline-flex items-center gap-1 text-teal-700 underline decoration-teal-300 decoration-dotted underline-offset-4"
                    href={telHref(detalii.caller_phone) ?? undefined}
                  >
                    <Phone className="h-3.5 w-3.5" />
                    {detalii.caller_phone}
                  </a>
                )}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-slate-500">Ce dorește</dt>
              <dd className="max-w-[60%] text-right font-medium text-slate-800">
                {[
                  detalii.requested_service_name ?? "orice serviciu",
                  detalii.requested_doctor_name === null ? "oricare medic" : `Dr. ${detalii.requested_doctor_name}`,
                  formatPreferredInterval(detalii.preferred_from, detalii.preferred_to),
                ].join("·")}
              </dd>
            </div>
            {detalii.notes === null ? null : (
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500">Note din apel</dt>
                <dd className="max-w-[60%] text-right text-slate-700">{detalii.notes}</dd>
              </div>
            )}
            <div className="flex items-start justify-between gap-3">
              <dt className="text-slate-500">Primită</dt>
              <dd className="text-right text-slate-700" title={formatDateTime(detalii.created_at)}>
                {relativeAge(detalii.created_at)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500">Status</dt>
              <dd>{statusBadge(detalii.status)}</dd>
            </div>
            {detalii.rejection_reason === null ? null : (
              <div className="flex items-start justify-between gap-3">
                <dt className="text-slate-500">Motiv refuz</dt>
                <dd className="max-w-[60%] text-right text-slate-700">{detalii.rejection_reason}</dd>
              </div>
            )}
          </dl>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          {detalii === undefined
            ? null
            : allowedTargets(detalii.status).map((target) => (
                <button
                  className="button-secondary px-3 py-2"
                  disabled={isBusy}
                  key={target}
                  onClick={() => onAction(target)}
                  type="button"
                >
                  {target === "preluat" ? "Marchează preluat" : target === "refuzat" ? "Refuză" : "Anulează"}
                </button>
              ))}
          <button className="button-primary px-4 py-2" onClick={onClose} type="button">
            Închide
          </button>
        </div>
      </div>
    </div>
  );
};

export const VoiceRequestsPanel = ({
  createdFrom,
  createdTo,
  toateZilele,
  onToateZilele,
  periodLabel,
}: {
  /** Intervalul ales din antetul paginii; `undefined` = fara filtrare pe data primirii. */
  createdFrom?: string;
  createdTo?: string;
  /** MED-UX-082: pastila „Toate zilele” scoate filtrul de data fara sa piarda statusul. */
  toateZilele: boolean;
  onToateZilele: (next: boolean) => void;
  /** Perioada afisata in antet, ca sa se vada pe ce interval se Numara cererile. */
  periodLabel: string;
}): JSX.Element => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("nou");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [rejectTarget, setRejectTarget] = useState<number | null>(null);
  /** MED-UX-057: cererea tocmai preluată — se deschide meniul cu pașii următori. */
  const [takenItem, setTakenItem] = useState<VoiceRequestListItem | null>(null);
  /** MED-UX-057: „Închide cererea” cere o notă care rămîne pe cerere. */
  const [closeTarget, setCloseTarget] = useState<number | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const requestsQuery = useQuery({
    queryKey: ["voice-requests", page, status, createdFrom, createdTo],
    queryFn: async () =>
      listVoiceRequests({
        page,
        page_size: pageSize,
        ...(status === "" ? {} : { status }),
        ...(createdFrom === undefined ? {} : { created_from: createdFrom }),
        ...(createdTo === undefined ? {} : { created_to: createdTo }),
        sort: status === "nou" ? "oldest" : "newest",
      }),
  });

  const statusMutation = useMutation({
    mutationFn: async (variables: {
      voiceRequestId: number;
      target: VoiceRequestTargetStatus;
      reason?: string;
      itemSnapshot?: VoiceRequestListItem;
    }) =>
      updateVoiceRequestStatus(
        variables.voiceRequestId,
        variables.target === "refuzat"
          ? { status: "refuzat", rejection_reason: variables.reason ?? "" }
          : { status: variables.target },
      ),
    onMutate: () => {
      setActionError(null);
      setActionMessage(null);
    },
    onSuccess: async (data, variables) => {
      setActionMessage(
        `Cererea #${data.voice_request_id} are acum statusul"${
          statusLabels[data.status] ?? data.status
        }"(responsabil: ${data.handled_by_user_email ?? "necunoscut"}).`,
      );
      setRejectTarget(null);
      setCloseTarget(null);

      // MED-UX-057: imediat după „Preia” se deschide meniul cu ce urmează (programare / apel / închidere).
      if (variables.target === "preluat" && variables.itemSnapshot !== undefined) {
        setTakenItem(variables.itemSnapshot);
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["voice-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["voice-requests-new-count"] }),
        queryClient.invalidateQueries({ queryKey: ["voice-request-details"] }),
      ]);
    },
    onError: (error) => {
      setActionError(describeActionError(error));
      void queryClient.invalidateQueries({ queryKey: ["voice-requests"] });
      void queryClient.invalidateQueries({ queryKey: ["voice-requests-new-count"] });
      void queryClient.invalidateQueries({ queryKey: ["voice-request-details"] });
    },
  });

  const handleAction = (item: VoiceRequestListItem, target: VoiceRequestTargetStatus): void => {
    if (target === "refuzat") {
      setRejectTarget(item.voice_request_id);
      return;
    }

    statusMutation.mutate({
      voiceRequestId: item.voice_request_id,
      itemSnapshot: target === "preluat" ? item : undefined,
      target,
    });
  };

  /**
   * MED-CALLS-004:"Programeaza"duce direct in wizard-ul de programare, cu intervalul dorit
   * din apel deja completat (wizard-ul citeste `start` / `end` din URL).
   */
  const scheduleRequest = (item: VoiceRequestListItem): void => {
    const params = new URLSearchParams();

    // MED-VOICE-REQ-005: cererea se inchide (status 'confirmat' + appointment_id) cand
    // programarea se creeaza din wizard — il trimitem ca sa ogeasca programarea de cerere.
    params.set("voice_request_id", String(item.voice_request_id));

    // MED-UX-WIZ-001: „Programeaza” duce in wizard cu tot ce stie deja cererea: medicul,
    // intervalul, numele și telefonul pacientului. Operatorul nu mai scrie nimic.
    if (item.requested_doctor_id !== null && item.requested_doctor_id !== undefined) {
      params.set("doctor_id", String(item.requested_doctor_id));
    }

    // MED-UX-WIZ-002: daca cererea are deja o locatie (orasul identificat in apel), o trimitem
    // ca wizardul sa porneasca deja filtrat pe ea.
    if (item.location_id !== null && item.location_id !== undefined) {
      params.set("location_id", String(item.location_id));
    }

    if (item.preferred_from !== null) {
      params.set("start", item.preferred_from);
    }

    if (item.preferred_to !== null) {
      params.set("end", item.preferred_to);
    }

    if (item.caller_phone.trim() !== "") {
      params.set("phone", item.caller_phone.trim());
    }

    if (item.caller_name.trim() !== "") {
      params.set("name", item.caller_name.trim());
    }

    // MED-UX-WIZ-016: aceleasi date se salveaza si in sesiune — daca pagina se reincarca
    // (ex. reincarcarea automata dupa un deploy) si URL-ul rămîne fara parametri,
    // wizardul pre-completeaza pacientul din cerere de aici.
    saveWizardPrefill({
      doctorId: item.requested_doctor_id ?? null,
      end: item.preferred_to ?? "",
      locationId: item.location_id ?? null,
      name: item.caller_name.trim(),
      patientId: null,
      phone: item.caller_phone.trim(),
      start: item.preferred_from ?? "",
      voiceRequestId: item.voice_request_id,
    });

    const interogare = params.toString();

    navigate(`/programari/nou_1${interogare === "" ? "" : `?${interogare}`}`);
  };

  const handleDialogAction = (target: VoiceRequestTargetStatus): void => {
    if (selectedId === null) {
      return;
    }

    if (target === "refuzat") {
      setRejectTarget(selectedId);
      return;
    }

    statusMutation.mutate({ voiceRequestId: selectedId, target });
  };

  const data = requestsQuery.data;
  const items = data?.items ?? [];
  const totalCount = data?.total_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const hasFilters = status !== "" || !toateZilele;

  const resetFilters = (): void => {
    setStatus("");
    onToateZilele(true);
    setPage(1);
  };

  if (requestsQuery.isLoading) {
    return (
      <div className="panel p-6" data-testid="voice-requests-loading">
        <h2 className="text-lg font-medium">Se încarcă cererile din apeluri...</h2>
      </div>
    );
  }

  if (requestsQuery.isError) {
    const statusCode = resolveErrorStatus(requestsQuery.error);

    return (
      <div className="panel p-6" data-testid="voice-requests-error">
        <div className="flex items-center gap-2 text-red-600">
          <AlertCircle className="h-5 w-5" />
          <span data-testid="voice-requests-error-message">{describeError(requestsQuery.error)}</span>
        </div>
        <p className="mt-2 text-sm text-slate-500">Cod stare: {statusCode ?? "necunoscut"}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {actionError !== null ? (
        <div className="panel flex items-start gap-2 p-4 text-sm text-red-600" data-testid="voice-request-action-error">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      ) : null}

      {actionMessage !== null ? (
        <div
          className="panel flex items-start gap-2 p-4 text-sm text-emerald-700"
          data-testid="voice-request-action-success"
        >
          <Check className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionMessage}</span>
        </div>
      ) : null}

      <div className="panel overflow-hidden" data-testid="voice-requests-panel">
        <div className="flex flex-col gap-4 border-b border-slate-100 px-4 pb-4 pt-10 md:px-6 md:pt-11 lg:px-8">
          {/* MED-UX-063: taburi orizontale în loc de dropdown; implicit „Noi”. */}
          <div className="flex flex-col gap-2">
            <div
              className="flex w-full gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              role="tablist"
            >
              {statusTabs.map((tab) => (
                <button
                  aria-pressed={status === tab.value}
                  className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-[14px] font-normal transition ${status === tab.value ? "border-primary bg-primary text-white" : "border-[#E3E5DE] bg-white text-[#5C6A6E] hover:bg-[#F7F8F4]"}`}
                  data-testid={`voice-requests-tab-${tab.value === "" ? "toate" : tab.value}`}
                  key={tab.value}
                  onClick={() => {
                    setStatus(tab.value);
                    setPage(1);
                  }}
                  role="tab"
                  type="button"
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-sm text-slate-500" data-testid="voice-requests-total">
                {totalCount} cereri
              </span>
              <button
                className="button-secondary shrink-0 px-4 py-2 text-sm"
                disabled={!hasFilters}
                onClick={resetFilters}
                type="button"
              >
                Resetează
              </button>
            </div>
          </div>

          {/* MED-UX-082: intervalul vine din antetul paginii; pastila „Toate zilele” il scoate,
 ca vechile cereri sa poata fi vazute fara sa schimbi perioada. */}
          <div className="flex items-center gap-2 border-t border-slate-100 pt-3">
            <span className="min-w-0 truncate text-sm font-medium text-slate-500">
              {toateZilele ? "Primite: oricând" : `Primite: ${periodLabel}`}
            </span>
            <button
              aria-pressed={toateZilele}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[14px] font-normal transition ${
                toateZilele ? "bg-vteal-800 text-white" : "border border-cloud bg-white text-gunmetal/70"
              }`}
              onClick={() => {
                onToateZilele(!toateZilele);
                setPage(1);
              }}
              type="button"
            >
              Toate zilele
            </button>
          </div>
        </div>

        {items.length === 0 ? (
          <div
            className="flex flex-col items-center gap-2 px-6 py-12 text-center md:px-8"
            data-testid="voice-requests-empty"
          >
            <Inbox className="h-8 w-8 text-slate-300" />
            <p className="text-sm text-slate-500">
              {hasFilters
                ? "Nu există cereri din apeluri pentru filtrele selectate."
                : "Nu există încă cereri din apeluri pentru această clinică."}
            </p>
          </div>
        ) : isDesktop ? (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed border-collapse">
              <thead className="bg-gray-100">
                <tr>
                  <th className="w-[22%] px-2 py-2 text-left text-[14px] uppercase tracking-wide">Cerere</th>
                  <th className="w-[36%] px-2 py-2 text-left text-[14px] uppercase tracking-wide">Ce dorește</th>
                  <th className="w-[10%] px-2 py-2 text-left text-[14px] uppercase tracking-wide">Primită</th>
                  <th className="w-[10%] px-2 py-2 text-left text-[14px] uppercase tracking-wide">Status</th>
                  <th className="w-[22%] px-2 py-2 text-right text-[14px] uppercase tracking-wide">Acțiune</th>
                </tr>
              </thead>

              <tbody>
                {items.map((item) => (
                  <ListRow
                    isBusy={statusMutation.isPending}
                    item={item}
                    key={item.voice_request_id}
                    onAction={handleAction}
                    onSchedule={scheduleRequest}
                    onSelect={setSelectedId}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-2 p-3">
            {items.map((item) => (
              <RequestCard
                isBusy={statusMutation.isPending}
                item={item}
                key={item.voice_request_id}
                onAction={handleAction}
                onSchedule={scheduleRequest}
                onSelect={setSelectedId}
              />
            ))}
          </div>
        )}

        <div className="flex items-center justify-between border-t p-4">
          <button
            className="button-secondary px-4 py-2"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            type="button"
          >
            Înapoi
          </button>

          <span className="text-sm text-slate-500" data-testid="voice-requests-page">
            Pagina {page} / {totalPages}
          </span>

          <button
            className="button-primary px-4 py-2"
            disabled={page >= totalPages || items.length === 0}
            onClick={() => setPage(page + 1)}
            type="button"
          >
            Înainte
          </button>
        </div>
      </div>

      {selectedId !== null ? (
        <VoiceRequestDetailsDialog
          isBusy={statusMutation.isPending}
          onAction={handleDialogAction}
          onClose={() => setSelectedId(null)}
          voiceRequestId={selectedId}
        />
      ) : null}

      {rejectTarget !== null ? (
        <RejectReasonDialog
          isBusy={statusMutation.isPending}
          onCancel={() => setRejectTarget(null)}
          onConfirm={(reason) => statusMutation.mutate({ voiceRequestId: rejectTarget, target: "refuzat", reason })}
        />
      ) : null}

      {takenItem !== null ? (
        <AfterTakeDialog
          isBusy={statusMutation.isPending}
          item={takenItem}
          onClose={() => setTakenItem(null)}
          onReject={() => {
            const id = takenItem.voice_request_id;
            setTakenItem(null);
            setCloseTarget(id);
          }}
          onSchedule={() => {
            const item = takenItem;
            setTakenItem(null);
            scheduleRequest(item);
          }}
        />
      ) : null}

      {closeTarget !== null ? (
        <RejectReasonDialog
          confirmLabel="Închide cererea"
          description="Nota rămîne pe cerere, ca să știe colegii de ce a fost închisă."
          isBusy={statusMutation.isPending}
          onCancel={() => setCloseTarget(null)}
          onConfirm={(reason) => statusMutation.mutate({ voiceRequestId: closeTarget, target: "refuzat", reason })}
          placeholder="Ex.: pacientul a fost programat altfel / nu mai dorește."
          title="Închide cererea"
        />
      ) : null}
    </div>
  );
};
