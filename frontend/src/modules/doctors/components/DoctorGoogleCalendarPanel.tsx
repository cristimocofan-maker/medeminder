import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import { AlertCircle, CalendarDays, CheckCircle2, LoaderCircle, Mail, Send, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "../../../shared/ui/toast-provider";
import { FloatInput } from "../../../shared/ui/float-field";
import type { ApiErrorResponse } from "../../../shared/types/api";
import {
  getGoogleCalendarStatus,
  sendGoogleCalendarInvitation,
  type GoogleCalendarDoctorStatus,
} from "../google-calendar.api";

/**
 * MED-GCAL-UI-001: panou "Google Calendar" in pagina de editare a medicului.
 *
 * Contine:
 *   - starea conexiunii (conectat / neconectat / revocat / eroare);
 *   - starea ultimei invitatii (in asteptare / expirata), fara a afisa codul;
 *   - campul de email al medicului (pre-completat din ultima invitatie);
 *   - butonul de trimitere a invitatiei, cu mesaje explicite pentru configurarile lipsa.
 *
 * Nu afiseaza niciodata tokenuri sau coduri de invitatie.
 */

interface DoctorGoogleCalendarPanelProps {
  doctorId: number;
  doctorName: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const formatDateTime = (value: string): string => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const describeConnectionState = (status: GoogleCalendarDoctorStatus): { label: string; tone: string } => {
  if (status.connection === null) {
    return { label: "Neconectat", tone: "bg-slate-100 text-slate-700 border-slate-200" };
  }

  if (status.connection.status === "active") {
    return { label: "Conectat", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  }

  if (status.connection.status === "revoked") {
    return { label: "Conexiune revocata", tone: "bg-orange-50 text-orange-700 border-orange-200" };
  }

  return { label: "Conexiune cu eroare", tone: "bg-orange-50 text-orange-700 border-orange-200" };
};

const describeInvitationState = (status: GoogleCalendarDoctorStatus): string | null => {
  const invitation = status.invitation;

  if (invitation === null) {
    return null;
  }

  if (invitation.status === "pending" && invitation.is_expired) {
    return `Invitatie expirata (${invitation.invited_email}), emisa la ${formatDateTime(invitation.created_at)}. Poti trimite una noua.`;
  }

  switch (invitation.status) {
    case "pending":
      return `Invitatie in asteptare pentru ${invitation.invited_email}, valabila pana la ${formatDateTime(invitation.expires_at)}.`;
    case "used":
      return `Invitatie consumata de ${invitation.invited_email} la ${formatDateTime(invitation.expires_at)}.`;
    case "revoked":
      return `Ultima invitatie (${invitation.invited_email}) a fost revocata.`;
    default:
      return `Ultima invitatie (${invitation.invited_email}) are statusul "${invitation.status}".`;
  }
};

const describeError = (error: AxiosError<ApiErrorResponse>): string => {
  const errorCode = error.response?.data.error_code;
  const message = error.response?.data.message;

  switch (errorCode) {
    case "GCAL_INVITE_URL_MISSING":
      return "Lipseste GOOGLE_CALENDAR_INVITE_URL in backend/.env. Adauga variabila si reporneste backend-ul.";
    case "GCAL_INVITE_EMAIL_FAILED":
      return "Invitatia a fost emisa, dar emailul nu a putut fi trimis. Verifica EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASSWORD si EMAIL_FROM in backend/.env.";
    case "GCAL_DOCTOR_NOT_FOUND":
      return "Medicul nu exista in clinica ta.";
    case "GCAL_DOCTOR_INACTIVE":
      return "Medicul este inactiv. Activeaza-l inainte de a trimite invitatia.";
    case "GCAL_TRANSACTION_UNAVAILABLE":
      return "Baza de date nu permite tranzactii. Incearca din nou.";
    case "FORBIDDEN":
      return "Doar administratorul poate trimite invitatii de calendar.";
    default:
      return message ?? "Nu am putut trimite invitatia.";
  }
};

export const DoctorGoogleCalendarPanel = ({
  doctorId,
  doctorName,
}: DoctorGoogleCalendarPanelProps): JSX.Element | null => {
  const queryClient = useQueryClient();
  const { showToast, updateToast } = useToast();
  const [email, setEmail] = useState("");
  const [isEmailDirty, setIsEmailDirty] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const statusQuery = useQuery({
    queryKey: ["google-calendar-status", doctorId],
    queryFn: async () => getGoogleCalendarStatus(doctorId),
    retry: false,
  });

  const status = statusQuery.data;
  const isForbidden = statusQuery.error instanceof AxiosError && statusQuery.error.response?.status === 403;
  const isTablesMissing =
    statusQuery.error instanceof AxiosError &&
    statusQuery.error.response?.data.error_code === "GCAL_STATUS_UNAVAILABLE";

  useEffect(() => {
    if (status === undefined || isEmailDirty) {
      return;
    }

    const suggestedEmail = status.invitation?.invited_email ?? status.connection?.google_account_email ?? "";
    setEmail(suggestedEmail);
  }, [status, isEmailDirty]);

  const mutation = useMutation({
    mutationFn: async (invitedEmail: string) => sendGoogleCalendarInvitation(doctorId, invitedEmail),
    onMutate: () => {
      const toastId = showToast({
        variant: "loading",
        title: "Trimitem invitatia",
        description: `Emitem invitatia pentru ${doctorName}.`,
      });

      return { toastId };
    },
    onSuccess: async (result, _email, context) => {
      if (context?.toastId !== undefined) {
        updateToast(context.toastId, {
          variant: "success",
          title: "Invitatie trimisa",
          description: `Email trimis. Invitatia expira la ${formatDateTime(result.expires_at)}.`,
        });
      }

      setIsEmailDirty(false);
      setLocalError(null);
      await queryClient.invalidateQueries({ queryKey: ["google-calendar-status", doctorId], refetchType: "all" });
    },
    onError: (error: AxiosError<ApiErrorResponse>, _email, context) => {
      const message = describeError(error);

      if (context?.toastId !== undefined) {
        updateToast(context.toastId, {
          variant: "error",
          title: "Nu am putut trimite invitatia",
          description: message,
        });
      }

      setLocalError(message);
    },
  });

  if (isForbidden) {
    return null;
  }

  const connectionState = status === undefined ? null : describeConnectionState(status);
  const invitationState = status === undefined ? null : describeInvitationState(status);
  const missingConfig: string[] = [];

  if (status !== undefined) {
    if (!status.config.invite_url_configured) {
      missingConfig.push("GOOGLE_CALENDAR_INVITE_URL (linkul din email)");
    }

    if (!status.config.email_configured) {
      missingConfig.push("EMAIL_HOST / EMAIL_FROM (trimiterea emailului)");
    }
  }

  const trimmedEmail = email.trim();
  const isEmailValid = EMAIL_PATTERN.test(trimmedEmail) && trimmedEmail === trimmedEmail.toLowerCase();
  const canSend = status !== undefined && missingConfig.length === 0 && isEmailValid && !mutation.isPending;

  return (
    <section className="mt-5 border-t border-[#E3E5DE] pt-4">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="badge-soft">Google Calendar</span>
          <h3 className="text-[15px] font-medium text-ink">Conexiunea calendarului medicului</h3>
        </div>

        {connectionState !== null ? (
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[14px] font-normal ${connectionState.tone}`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            {connectionState.label}
          </span>
        ) : null}
      </div>

      <p className="mt-1.5 text-[14px] leading-5 text-slate-500">
        Invitatia se trimite pe emailul de mai jos. Codul de conectare ajunge doar in email, niciodata in interfata.
      </p>

      {statusQuery.isLoading ? (
        <div className="mt-5 flex items-center gap-3 text-primary">
          <LoaderCircle className="h-5 w-5 animate-spin" />
          <span className="font-medium">Citim starea calendarului</span>
        </div>
      ) : null}

      {isTablesMissing ? (
        <div className="mt-5 flex items-start gap-3 rounded-3xl border border-amber-200 bg-amber-50 px-5 py-5 text-amber-900">
          <ShieldAlert className="mt-0.5 h-5 w-5 flex-none" />
          <div>
            <p className="font-medium">Integrarea Google Calendar nu este instalata in baza curenta</p>
            <p className="mt-2 text-sm leading-6">
              Tabelele <code>doctor_google_calendar_invitation</code> si <code>doctor_google_calendar_connection</code>{" "}
              lipsesc. Aplica migrarea din <code>backend/sql/20261021_add_doctor_google_calendar_oauth.sql</code>.
            </p>
          </div>
        </div>
      ) : null}

      {statusQuery.isError && !isTablesMissing ? (
        <div className="mt-5 flex items-start gap-3 rounded-3xl border border-danger/20 bg-orange-50 px-5 py-5 text-danger">
          <AlertCircle className="mt-0.5 h-5 w-5 flex-none" />
          <div>
            <p className="font-medium">Nu am putut citi starea calendarului</p>
            <p className="mt-2 text-sm">
              {statusQuery.error instanceof AxiosError
                ? (statusQuery.error.response?.data.message ?? "Verifica daca backend-ul ruleaza si reincearca.")
                : "Verifica daca backend-ul ruleaza si reincearca."}
            </p>
            <button className="button-secondary mt-4" onClick={() => void statusQuery.refetch()} type="button">
              Reincearca
            </button>
          </div>
        </div>
      ) : null}

      {status !== undefined ? (
        <>
          <div className="mt-3 grid grid-cols-1 gap-2 lg:grid-cols-2">
            <div className="rounded-2xl border border-[#E3E5DE] bg-[#F7F8F4] px-3 py-2.5">
              <p className="text-[14px] font-normal uppercase tracking-[0.12em] text-[#6E8189]">Conexiune</p>
              {status.connection === null ? (
                <p className="mt-1 text-[14px] leading-5 text-slate-700">
                  Medicul nu are inca un calendar conectat. Trimite o invitatie pentru a incepe conectarea.
                </p>
              ) : (
                <dl className="mt-1 space-y-0.5 text-[14px] text-slate-700">
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500">Cont Google</dt>
                    <dd className="font-medium">{status.connection.google_account_email}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500">Calendar</dt>
                    <dd className="truncate font-medium">{status.connection.google_calendar_id}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500">Conectat la</dt>
                    <dd className="font-medium">{formatDateTime(status.connection.connected_at)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500">Token de reimprospatare</dt>
                    <dd className="font-medium">{status.connection.has_refresh_token ? "prezent" : "absent"}</dd>
                  </div>
                </dl>
              )}
            </div>

            <div className="rounded-2xl border border-[#E3E5DE] bg-[#F7F8F4] px-3 py-2.5">
              <p className="text-[14px] font-normal uppercase tracking-[0.12em] text-[#6E8189]">Invitatie</p>
              <p className="mt-1 text-[14px] leading-5 text-slate-700">
                {invitationState ?? "Nu a fost emisa nicio invitatie pentru acest medic."}
              </p>
            </div>
          </div>

          {missingConfig.length > 0 ? (
            <div className="mt-5 flex items-start gap-3 rounded-3xl border border-amber-200 bg-amber-50 px-5 py-5 text-amber-900">
              <ShieldAlert className="mt-0.5 h-5 w-5 flex-none" />
              <div>
                <p className="font-medium">Trimiterea nu este inca posibila</p>
                <p className="mt-2 text-sm leading-6">
                  Lipsesc din <code>backend/.env</code>: {missingConfig.join("; ")}. Dupa completare, reporneste
                  backend-ul.
                </p>
              </div>
            </div>
          ) : null}

          <form
            className="mt-3 flex flex-col gap-2"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              setLocalError(null);

              if (!isEmailValid) {
                setLocalError("Emailul trebuie sa fie valid si scris cu minuscule.");
                return;
              }

              mutation.mutate(trimmedEmail);
            }}
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <FloatInput
                autoComplete="off"
                hint="medic@clinica.ro"
                id="google_calendar_email"
                inputClassName="pl-9"
                label="Email medic"
                onChange={(event) => {
                  setEmail(event.target.value);
                  setIsEmailDirty(true);
                }}
                type="email"
                value={email}
                wrapperClassName="w-full sm:max-w-[340px]"
              />

              <button
                className="button-primary min-h-0 shrink-0 gap-2 px-4 py-2 text-[14px]"
                disabled={!canSend}
                type="submit"
              >
                {mutation.isPending ? (
                  <>
                    Trimitem...
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  </>
                ) : (
                  <>
                    Trimite invitatia
                    <Send className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>

            <p className="text-[14px] text-slate-500">
              Se accepta doar litere mici (ex: nume@clinica.ro), la fel ca regula din baza de date.
            </p>
          </form>

          {localError !== null ? (
            <div className="mt-4 flex items-start gap-3 rounded-3xl border border-danger/20 bg-orange-50 px-4 py-4 text-danger">
              <AlertCircle className="mt-0.5 h-5 w-5 flex-none" />
              <p className="text-sm font-medium">{localError}</p>
            </div>
          ) : null}

          {status.connection?.status === "active" ? (
            <p className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              Calendarul medicului este conectat.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
};
