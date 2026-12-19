import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  BellRing,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Headset,
  Hourglass,
  Info,
  MessageSquareText,
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { getCallsSummary } from "./superadmin.api";
import type { CallOutcome, CallSummaryItem, CallTrackingState } from "./superadmin.types";
import { buildPeriod, PERIOD_OPTIONS, type ReportPeriod } from "./reporting";

/**
 * MED-CALLS-001: "Apeluri" - sumarul tuturor apelurilor vocale.
 *
 * Se vad: cand a sunat, ce agent a raspuns, numarul apelantului, durata si REZULTATUL
 * (programare confirmata / rezervare neconfirmata / eroare de calendar / numar invalid /
 * simpla informare), plus motivul exact al erorii. Rezultatul este dedus din transcript,
 * deci este o eticheta de raport, nu o garantie.
 *
 * MED-CALLS-002: coloana "Urmarire" arata, cu iconite verzi/rosii/galbene, ce s-a intamplat
 * dupa apel: programarea din agenda, SMS-ul de confirmare, reminder-ul si solicitarea catre
 * receptie (callback). Programarea, SMS-ul si reminder-ul sunt verificate in baza, nu deduse
 * din ce a spus agentul.
 *
 * Sursa: ElevenLabs (toate apelurile, inclusiv cele fara urma in baza clinicii) + baza
 * platformei pentru urmarire.
 */

const OUTCOME_STYLE: Record<CallOutcome, { badge: string; icon: typeof CheckCircle2 }> = {
  programat: { badge: "bg-emerald-400/15 text-emerald-300 border-emerald-400/30", icon: CheckCircle2 },
  hold_neconfirmat: { badge: "bg-amber-400/15 text-amber-300 border-amber-400/30", icon: Hourglass },
  eroare_calendar: { badge: "bg-rose-400/15 text-rose-300 border-rose-400/30", icon: AlertTriangle },
  eroare_telefon: { badge: "bg-orange-400/15 text-orange-300 border-orange-400/30", icon: XCircle },
  eroare_sistem: { badge: "bg-fuchsia-400/15 text-fuchsia-300 border-fuchsia-400/30", icon: AlertTriangle },
  informational: { badge: "bg-sky-400/15 text-sky-300 border-sky-400/30", icon: Info },
  fara_programare: { badge: "bg-slate-400/15 text-slate-300 border-slate-400/30", icon: XCircle },
};

type StareIconita = "ok" | "asteptare" | "eroare" | "inexistent";

const STARE_CSS: Record<StareIconita, string> = {
  ok: "border-emerald-400/30 bg-emerald-400/15 text-emerald-300",
  asteptare: "border-amber-400/30 bg-amber-400/15 text-amber-300",
  eroare: "border-rose-400/30 bg-rose-400/15 text-rose-300",
  inexistent: "border-white/10 bg-white/5 text-slate-500",
};

/** Starile din backend (sent/failed/pending) devin culori de iconita. */
const stareDinApi = (stare: CallTrackingState): StareIconita => {
  if (stare === "sent") {
    return "ok";
  }

  if (stare === "pending") {
    return "asteptare";
  }

  return stare === "failed" ? "eroare" : "inexistent";
};

const IconitaUrmarire = ({
  icon: Icon,
  label,
  stare,
}: {
  icon: typeof CheckCircle2;
  label: string;
  stare: StareIconita;
}): JSX.Element => (
  <span
    className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border ${STARE_CSS[stare]}`}
    title={label}
  >
    <Icon className="h-4 w-4" />
  </span>
);

/** Textele (tooltip) pentru fiecare iconita, in functie de datele apelului. */
const describeTracking = (
  item: CallSummaryItem,
): { icon: typeof CheckCircle2; label: string; stare: StareIconita }[] => [
  {
    icon: CalendarCheck,
    stare: item.tracking.appointment ? "ok" : "eroare",
    label: item.tracking.appointment
      ? `Programare inregistrata in agenda${item.appointment_id === null ? "" : ` (ID ${item.appointment_id})`}`
      : "Apelul nu s-a finalizat cu o programare in agenda",
  },
  {
    icon: MessageSquareText,
    stare: stareDinApi(item.tracking.sms),
    label:
      item.tracking.sms === "sent"
        ? "SMS de confirmare trimis"
        : item.tracking.sms === "pending"
          ? "SMS de confirmare in coada (sau inca fara inregistrare in istoric)"
          : item.tracking.sms === "failed"
            ? "SMS de confirmare NU a plecat (eroare la trimitere)"
            : "Nu s-a incercat trimiterea unui SMS",
  },
  {
    icon: BellRing,
    stare: stareDinApi(item.tracking.reminder),
    label:
      item.tracking.reminder === "sent"
        ? "Reminder trimis"
        : item.tracking.reminder === "pending"
          ? "Reminder programat (se trimite automat inainte de programare)"
          : item.tracking.reminder === "failed"
            ? "Reminder esuat (nu s-a putut trimite)"
            : "Fara reminder (programare trecuta sau remindere oprite pe clinica)",
  },
  {
    icon: Headset,
    stare: item.tracking.callback ? "ok" : item.tracking.callback_promised_only ? "eroare" : "inexistent",
    label: item.tracking.callback
      ? "Solicitare catre receptie inregistrata (callback)"
      : item.tracking.callback_promised_only
        ? "Agentul a promis un callback, dar NU a inregistrat solicitarea"
        : "Fara solicitare de callback",
  },
];

const formatDateTime = (iso: string): string =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

const formatDuration = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

const pageSize = 25;

export const SuperAdminCallsPage = (): JSX.Element => {
  const [period, setPeriod] = useState<ReportPeriod>(() => buildPeriod("last_30_days"));
  const [page, setPage] = useState(1);

  const callsQuery = useQuery({
    queryKey: ["superadmin-calls", period.from, period.to, page],
    queryFn: async () => getCallsSummary(period.from, period.to, page, pageSize),
  });

  const data = callsQuery.data;
  const totalPages = data === undefined ? 1 : Math.max(1, Math.ceil(data.total / data.page_size));

  const distributie = useMemo(() => {
    if (data === undefined || data.summary.total === 0) {
      return "rezervari neconfirmate, erori sau simple intrebari";
    }

    return [
      `${data.summary.converted} programate`,
      `${data.summary.failed} fara programare`,
      `${data.summary.informational} informatii`,
    ].join(" · ");
  }, [data]);

  return (
    <>
      <div className="sa-panel flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-400">Apeluri</p>
          <h1 className="mt-1 text-2xl font-medium text-white">Sumarul tuturor apelurilor</h1>
          <p className="mt-1 text-sm text-slate-400">
            Cine a raspuns, cine a sunat si daca s-a reusit programarea — cu motivul exact cand nu.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-white/10 bg-white/5 p-1">
            {PERIOD_OPTIONS.map((option) => (
              <button
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  option.value === period.preset ? "bg-white/15 text-white" : "text-slate-300 hover:text-white"
                }`}
                key={option.value}
                onClick={() => {
                  setPeriod(buildPeriod(option.value));
                  setPage(1);
                }}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            className="sa-btn sa-btn-ghost"
            disabled={callsQuery.isFetching}
            onClick={() => void callsQuery.refetch()}
            type="button"
          >
            <RefreshCw className={`h-4 w-4 ${callsQuery.isFetching ? "animate-spin" : ""}`} />
            Reincarca
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="sa-kpi sa-kpi-blue">
          <p className="sa-kpi-label">Apeluri in interval</p>
          <p className="sa-kpi-value mt-2">{data?.summary.total ?? 0}</p>
          <p className="sa-kpi-hint mt-1">
            {period.from} - {period.to}
          </p>
        </div>
        <div className="sa-kpi sa-kpi-emerald">
          <p className="sa-kpi-label">Programari reusite</p>
          <p className="sa-kpi-value mt-2">{data?.summary.converted ?? 0}</p>
          <p className="sa-kpi-hint mt-1">confirmate prin confirma_programare</p>
        </div>
        <div className="sa-kpi sa-kpi-amber">
          <p className="sa-kpi-label">Fara programare</p>
          <p className="sa-kpi-value mt-2">{data?.summary.failed ?? 0}</p>
          <p className="sa-kpi-hint mt-1">{distributie}</p>
        </div>
        <div className="sa-kpi sa-kpi-violet">
          <p className="sa-kpi-label">Rata de conversie</p>
          <p className="sa-kpi-value mt-2">{data?.summary.conversion_rate ?? 0}%</p>
          <p className="sa-kpi-hint mt-1">programari / apeluri</p>
        </div>
      </div>

      {data !== undefined && data.message !== null ? (
        <div className="flex items-start gap-3 rounded-2xl border border-sky-400/30 bg-sky-400/10 p-4 text-sm text-sky-200">
          <Info className="mt-0.5 h-5 w-5 shrink-0" />
          <p>{data.message}</p>
        </div>
      ) : null}

      <div className="sa-panel overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3">
          <p className="text-sm font-medium text-white">Ultimele apeluri</p>
          <p className="text-xs text-slate-400">
            pagina {data?.page ?? page} din {totalPages}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-[0.12em] text-slate-400">
                <th className="px-4 py-3 font-medium">Data</th>
                <th className="px-4 py-3 font-medium">Agent</th>
                <th className="px-4 py-3 font-medium">Apelant</th>
                <th className="px-4 py-3 font-medium">Durata</th>
                <th className="px-4 py-3 font-medium">Rezultat</th>
                <th className="px-4 py-3 font-medium">Urmarire</th>
                <th className="px-4 py-3 font-medium">Motiv / eroare</th>
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).map((item) => {
                const stil = OUTCOME_STYLE[item.outcome] ?? OUTCOME_STYLE.fara_programare;
                const Icon = stil.icon;

                return (
                  <tr className="border-t border-white/5 align-top" key={item.conversation_id}>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-200">{formatDateTime(item.started_at)}</td>
                    <td className="px-4 py-3 text-slate-300">{item.agent_name}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-200">
                      <span className="inline-flex items-center gap-2">
                        {item.direction === "outbound" ? (
                          <PhoneOutgoing className="h-3.5 w-3.5 text-amber-300" />
                        ) : (
                          <PhoneIncoming className="h-3.5 w-3.5 text-emerald-300" />
                        )}
                        {item.caller_number ?? "-"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-300">{formatDuration(item.duration_secs)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${stil.badge}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {item.outcome_label}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1.5">
                        {describeTracking(item).map((pas) => (
                          <IconitaUrmarire icon={pas.icon} key={pas.label} label={pas.label} stare={pas.stare} />
                        ))}
                      </span>
                    </td>
                    <td className="max-w-[380px] px-4 py-3 text-xs text-slate-400">
                      {item.error_code !== null ? (
                        <span className="block font-medium text-slate-300">{item.error_code}</span>
                      ) : null}
                      {item.error_text ?? (item.tools.length > 0 ? `unelte: ${item.tools.join(", ")}` : "-")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {callsQuery.isLoading ? (
          <p className="px-5 py-6 text-sm text-slate-400">Se citesc apelurile din ElevenLabs...</p>
        ) : null}

        {!callsQuery.isLoading && (data?.items ?? []).length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-400">Nu exista apeluri in intervalul ales.</p>
        ) : null}

        <div className="flex items-center justify-between gap-3 border-t border-white/10 px-5 py-3">
          <button
            className="sa-btn sa-btn-ghost"
            disabled={page <= 1}
            onClick={() => setPage((curent) => Math.max(1, curent - 1))}
            type="button"
          >
            <ChevronLeft className="h-4 w-4" />
            Anterioare
          </button>
          <button
            className="sa-btn sa-btn-ghost"
            disabled={page >= totalPages}
            onClick={() => setPage((curent) => Math.min(totalPages, curent + 1))}
            type="button"
          >
            Urmatoarele
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <p className="flex items-start gap-2 text-xs text-slate-500">
        <PhoneCall className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Rezultatul este dedus automat din transcriptul conversatiei (uneltele chemate si ce a spus agentul). Urmarirea
        (agenda, SMS, reminder, callback) este verificata in baza platformei: verde = facut, galben = programat/in
        lucru, rosu = esuat sau promis fara inregistrare, gri = nu se aplica. Pentru programarile reale, sursa de adevar
        rămâne agenda clinicii.
      </p>
    </>
  );
};
