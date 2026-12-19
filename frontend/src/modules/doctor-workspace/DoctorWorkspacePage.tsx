import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AudioLines,
  BadgeCheck,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FileText,
  Headset,
  LoaderCircle,
  RefreshCw,
  Stethoscope,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useToast } from "../../shared/ui/toast-provider";
import { useAuth } from "../../auth/auth-context";
// MED-SLOT-011: intervalele ocupate din MedSoft, afisate ca randuri in agenda medicului.
import { useMedsoftBusy } from "../appointments/use-medsoft-busy";
import { Avatar, FitText, GradientHeader } from "../../shared/ui/mobile-kit";
import { PeriodNav, addDays, periodWindow, startOfDay } from "../../shared/ui/period-nav";
import { listClinicLocations } from "../clinic-locations/clinic-locations.api";
import { getDoctorSchedules } from "../doctor-schedules/doctor-schedules.api";
import type { PeriodMode } from "../../shared/ui/period-nav";
import {
  cancelAppointment,
  checkInAppointment,
  finalizeConsultAppointment,
  listAppointments,
  startConsultAppointment,
  undoCheckInAppointment,
} from "../appointments/appointments.api";
import { openDoctorArrivalSheet } from "../appointments/doctor-arrival-sheet";
import type { AppointmentListItem } from "../appointments/appointments.types";

/**
 * MED-DOCTOR-AREA-001 / MED-UI-010: zona medicului, în limbajul ecranelor din mockup.
 * Antet cu gradient, taburi pe stadiu (Așteaptă / La cabinet / În consult / Finalizate),
 * KPI compacte și carduri de pacient cu acțiunile fluxului: preia, începe consultația,
 * emite rezultatul, fișa medicului și deschiderea consultației.
 * MED-DOCTOR-CANCEL-001: în meniul „···” medicul are și „Anulează programarea”.
 */

type DoctorTab = "toti" | "asteapta" | "laCabinet" | "cabinet" | "finalizate";
type StatusTone = "warn" | "teal" | "cabinet" | "ok";

const TONE_CLASS: Record<StatusTone, string> = {
  warn: "bg-[#FDF1DE] text-[#8A5A12]",
  teal: "bg-vteal-100 text-vteal-800",
  cabinet: "bg-[#E9EDFB] text-[#3A4B8F]",
  ok: "bg-[#E4F6EE] text-[#12654C]",
};

const SECONDARY_BUTTON =
  "inline-flex items-center gap-1 rounded-full border border-cloud bg-white px-2.5 py-1 text-[14px] font-normal text-vteal-800 transition active:bg-vteal-100/60";

const formatTime = (value: string): string =>
  new Intl.DateTimeFormat("ro-RO", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));

/** Acord cu numarul: 1 programare / 3 programari, ca textul sa sune corect. */
const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

const formatCheckedIn = (value: string | null): string | null => {
  if (value === null) {
    return null;
  }

  return new Intl.DateTimeFormat("ro-RO", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
};

/** Tile compact pe stadiul fluxului, in stilul cardurilor din mockup. */
/**
 * MED-UX-060: aceleasi patru cifre erau afisate de doua ori (control segmentat in antet + casete).
 * Casetele devin filtrul: atingi „Asteapta” si lista arata doar acele programari.
 */
const StatTile = ({
  label,
  value,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: string;
  tone: string;
  active: boolean;
  onClick: () => void;
}): JSX.Element => (
  <button
    aria-pressed={active}
    className={`min-w-0 overflow-hidden rounded-[16px] border bg-white p-1.5 text-left shadow-[0_1px_2px_rgba(11,58,72,0.10)] transition sm:p-2 ${
      active ? "border-vteal-500 ring-2 ring-vteal-500/30" : "border-[#C9D6D4] hover:border-vteal-400"
    } `}
    onClick={onClick}
    type="button"
  >
    <p className={`text-[18px] font-medium leading-none tracking-[-0.03em] ${tone}`}>{value}</p>
    <p className="mt-1 break-words text-[11px] font-medium uppercase leading-[1.1] tracking-[0.02em] text-gunmetal/80">{label}</p>
  </button>
);

export const DoctorWorkspacePage = (): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  // MED-DOCTOR-AREA-002: ecranul medicului se leaga de medicul logat (contul poate fi si manager).
  const { session } = useAuth();
  const doctorId = session?.user.doctor_id ?? null;
  // MED-UX-092: medicul poate privi si alte zile, nu doar azi - aceeasi navigare ca pe Acasa/Finante.
  const [periodMode, setPeriodMode] = useState<PeriodMode>("zi");
  const [ancora, setAncora] = useState<Date>(() => startOfDay(new Date()));
  const interval = useMemo(() => periodWindow(periodMode, ancora), [periodMode, ancora]);
  const [tab, setTab] = useState<DoctorTab>("toti");
  const [locatieFiltru, setLocatieFiltru] = useState<number | null>(null);
  const azi = useMemo(() => startOfDay(new Date()), []);
  const maine = useMemo(() => addDays(azi, 1), [azi]);

  // MED-UX-065: carduri de filtrare cu locațiile în care lucrează medicul (din programul lui).
  const locatiiQuery = useQuery({
    queryKey: ["doctor-workspace-locatii", doctorId],
    queryFn: async () => {
      const [locatii, program] = await Promise.all([
        listClinicLocations(),
        doctorId === null ? Promise.resolve(null) : getDoctorSchedules(doctorId).catch(() => null),
      ]);
      const idsDinProgram = new Set<number>();

      for (const zi of program?.schedules ?? []) {
        if (zi.is_active) {
          idsDinProgram.add(zi.location_id);
        }
      }

      return doctorId === null || idsDinProgram.size === 0
        ? locatii
        : locatii.filter((locatie) => idsDinProgram.has(locatie.location_id));
    },
    staleTime: 5 * 60_000,
  });
  const locatiiDoctor = locatiiQuery.data ?? [];
  const esteZiSiAncora = (zi: Date): boolean =>
    periodMode === "zi" && startOfDay(ancora).getTime() === startOfDay(zi).getTime();

  // MED-UX-064: cardul «Următoarea programare» — prima programare viitoare a medicului.
  const nextAppointmentQuery = useQuery({
    queryKey: ["doctor-workspace-next-appointment", doctorId],
    queryFn: async () => {
      const response = await listAppointments({
        page: 1,
        page_size: 1,
        ...(doctorId === null ? {} : { doctor_id: doctorId }),
        sort_by: "start_date_time",
        sort_direction: "asc",
        start_date_time_from: new Date().toISOString(),
      });

      return response.items[0] ?? null;
    },
    refetchInterval: 60_000,
  });
  const urmatoarea = nextAppointmentQuery.data ?? null;

  const appointmentsQuery = useQuery({
    queryKey: ["doctor-workspace-appointments", interval.from.toISOString(), doctorId],
    queryFn: async () => {
      const response = await listAppointments({
        page: 1,
        page_size: 200,
        // MED-DOCTOR-AREA-002: fara acest filtru medicul vedea toata agenda clinicii.
        ...(doctorId === null ? {} : { doctor_id: doctorId }),
        sort_by: "start_date_time",
        sort_direction: "asc",
        start_date_time_from: interval.from.toISOString(),
        start_date_time_to: interval.to.toISOString(),
      });

      return response.items;
    },
    refetchInterval: 30_000,
  });

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["doctor-workspace-appointments"] });
    void queryClient.invalidateQueries({ queryKey: ["reception-appointments"] });
    void queryClient.invalidateQueries({ queryKey: ["appointments"] });
  };

  const checkInMutation = useMutation({
    mutationFn: async (appointmentId: number) => checkInAppointment(appointmentId),
    onSuccess: (appointment) => {
      invalidate();
      showToast({
        variant: "success",
        title: "Pacient preluat",
        description: `${appointment.patient_display_name} apare la medic.`,
      });
    },
    onError: () => showToast({ variant: "error", title: "Preluarea a eșuat" }),
  });

  const undoCheckInMutation = useMutation({
    mutationFn: async (appointmentId: number) => undoCheckInAppointment(appointmentId),
    onSuccess: (appointment) => {
      invalidate();
      showToast({
        variant: "success",
        title: "Sosire anulată",
        description: `${appointment.patient_display_name} nu mai apare la medic.`,
      });
    },
    onError: () => showToast({ variant: "error", title: "Nu am putut anula sosirea" }),
  });

  const handleDoctorSheet = async (appointment: AppointmentListItem): Promise<void> => {
    const result = await openDoctorArrivalSheet(appointment);

    if (result === "blocked") {
      showToast({
        variant: "error",
        title: "Fereastra de tipărire a fost blocată",
        description: "Permite ferestrele pop-up.",
      });
      return;
    }

    if (result === "error") {
      showToast({ variant: "error", title: "Fișa nu a putut fi generată" });
    }
  };

  // MED-FLOW-001: medicul preia pacientul in cabinet sau inchide consultatia.
  const startConsultMutation = useMutation({
    mutationFn: async (appointmentId: number) => startConsultAppointment(appointmentId),
    onSuccess: (appointment) => {
      invalidate();
      showToast({
        variant: "success",
        title: "Consultatie pornita",
        description: `${appointment.patient_display_name} este in cabinet.`,
      });
    },
    onError: () => showToast({ variant: "error", title: "Consultatia nu a putut fi pornita" }),
  });

  const finalizeConsultMutation = useMutation({
    mutationFn: async (appointmentId: number) => finalizeConsultAppointment(appointmentId),
    onSuccess: (appointment) => {
      invalidate();
      showToast({
        variant: "success",
        title: "Rezultat emis",
        description: `${appointment.patient_display_name} merge la incasare.`,
      });
    },
    onError: () => showToast({ variant: "error", title: "Rezultatul nu a putut fi emis" }),
  });

  /**
   * MED-DOCTOR-CANCEL-001: medicul isi poate anula o programare (cererea utilizatorului,
   * 19.12.2026: „Un medic ar trebui sa poate si el sa-si anuleze o programare”). Foloseste
   * aceeasi ruta ca receptia (`POST /appointments/:id/cancel`): ora devine libera, evenimentul
   * se sterge din calendar, iar pacientul primeste SMS-ul de anulare.
   */
  const cancelAppointmentMutation = useMutation({
    mutationFn: async (appointmentId: number) => cancelAppointment(appointmentId),
    onSuccess: (appointment) => {
      invalidate();
      showToast({
        variant: "success",
        title: "Programare anulată",
        description: `${appointment.patient_display_name} — ora a devenit liberă, pacientul primește SMS.`,
      });
    },
    onError: (error) => {
      const mesaj = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
      showToast({
        variant: "error",
        title: "Programarea nu a putut fi anulată",
        ...(typeof mesaj === "string" && mesaj.trim() !== "" ? { description: mesaj } : {}),
      });
    },
  });

  const appointments = (appointmentsQuery.data ?? []).filter(
    (appointment) => locatieFiltru === null || appointment.location_id === locatieFiltru,
  );
  const byStartTime = (left: AppointmentListItem, right: AppointmentListItem): number =>
    new Date(left.start_date_time).getTime() - new Date(right.start_date_time).getTime();

  // MED-DOCTOR-AREA-001: ordinea la cabinet = ora programării, nu ora sosirii, ca rândul să nu se schimbe.
  const active = appointments
    .filter((appointment) => appointment.appointment_status !== "Anulată")
    .slice()
    .sort(byStartTime);
  const waiting = active.filter((appointment) => appointment.checked_in_at === null);
  const atCabinet = active.filter(
    (appointment) => appointment.checked_in_at !== null && appointment.in_cabinet_at === null,
  );
  const inCabinet = active.filter(
    (appointment) =>
      appointment.checked_in_at !== null &&
      appointment.in_cabinet_at !== null &&
      appointment.results_finalized_at === null,
  );
  const finalized = active.filter((appointment) => appointment.results_finalized_at !== null);
  const visible =
    tab === "asteapta"
      ? waiting
      : tab === "laCabinet"
        ? atCabinet
        : tab === "cabinet"
          ? inCabinet
          : tab === "finalizate"
            ? finalized
            : active;

  /**
   * MED-SLOT-011: si medicul vede ca ziua are programari in MedSoft (fara nume de pacient).
   * Blocurile apar doar in tabul „Toți”, ca filtrele de flux sa rămână corecte.
   * MED-UX-067: se cer pentru toată perioada aleasă (azi / mâine / săptămâna / luna), nu doar azi,
   * si se filtrează dupa locația selectată.
   */
  const zileMedsoft = Math.min(
    31,
    Math.max(1, Math.round((interval.to.getTime() - interval.from.getTime()) / 86_400_000)),
  );
  const medsoftBusyQuery = useMedsoftBusy(interval.from, zileMedsoft, doctorId);
  const medsoftItems = medsoftBusyQuery.blocks
    .filter((block) => locatieFiltru === null || block.location_id === locatieFiltru)
    .map((block, index) => ({
      appointment_id: -(index + 1),
      patient_display_name: "",
      doctor_display_name: block.doctor_name,
      start_date_time: block.start_date_time,
      end_date_time: block.end_date_time,
      location_id: block.location_id ?? null,
      checked_in_at: null,
      in_cabinet_at: null,
      results_finalized_at: null,
      appointment_status: "Ocupat",
    })) as unknown as AppointmentListItem[];
  const renderedList =
    tab === "toti"
      ? [...visible, ...medsoftItems].sort(
          (left, right) => new Date(left.start_date_time).getTime() - new Date(right.start_date_time).getTime(),
        )
      : visible;

  const statusOf = (appointment: AppointmentListItem): { label: string; tone: StatusTone } => {
    if (appointment.results_finalized_at !== null) {
      return { label: "Rezultat emis", tone: "ok" };
    }

    if (appointment.in_cabinet_at !== null) {
      return { label: "În consult", tone: "cabinet" };
    }

    if (appointment.checked_in_at !== null) {
      return { label: "La cabinet", tone: "teal" };
    }

    return { label: "Așteaptă sosirea", tone: "warn" };
  };

  const renderCard = (appointment: AppointmentListItem): JSX.Element => {
    // MED-SLOT-011: rand din MedSoft — ocupat, fara nume, doar informativ.
    if (appointment.appointment_id < 0) {
      return (
        <li
          className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[18px] border border-dashed border-[#D6DEE6] bg-[#F6F7F9] px-3 py-2.5"
          key={`medsoft-${appointment.appointment_id}`}
        >
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E7EAF0] px-2 py-[2px] text-[14px] font-normal uppercase tracking-[0.04em] text-[#4A5568]">
            <Headset className="h-3 w-3" strokeWidth={2} />
            MedSoft
          </span>
          <span className="text-[14px] font-normal tabular-nums text-[#3D4B57]">
            {formatTime(appointment.start_date_time)}–{formatTime(appointment.end_date_time)}
          </span>
          <span className="text-[14px] font-normal text-gunmetal/80">— fără nume —</span>
          <span className="ml-auto rounded-full bg-[#E7EAF0] px-2 py-[1px] text-[14px] font-normal text-[#4A5568]">
            Ocupat
          </span>
        </li>
      );
    }

    const status = statusOf(appointment);
    const checkedInLabel = formatCheckedIn(appointment.checked_in_at);
    const waitedMinutes =
      appointment.checked_in_at === null
        ? null
        : Math.max(0, Math.floor((Date.now() - new Date(appointment.checked_in_at).getTime()) / 60_000));

    return (
      <div className="rounded-[20px] border border-[#C9D6D4] bg-white p-3 shadow-[0_1px_3px_rgba(11,58,72,0.10)]" key={appointment.appointment_id}>
        <div className="flex items-start gap-2.5">
          <span className="w-10 shrink-0 pt-0.5">
            <span className="block text-[14px] font-medium leading-none tabular-nums text-ink">
              {formatTime(appointment.start_date_time)}
            </span>
            <span className="mt-0.5 block text-[14px] font-normal leading-none text-subdued">
              {formatTime(appointment.end_date_time)}
            </span>
          </span>

          <Avatar name={appointment.patient_display_name} />

          <span className="min-w-0 flex-1">
            <span className="flex items-start justify-between gap-1">
              <Link
                className="block min-w-0 truncate text-[14px] font-medium leading-snug text-ink"
                to={`/programari/${appointment.appointment_id}`}
              >
                {appointment.patient_display_name}
              </Link>
              <span
                className={`shrink-0 whitespace-nowrap rounded-full px-1.5 py-[1px] text-[14px] font-normal ${
                  TONE_CLASS[status.tone]
                }`}
              >
                {status.label}
              </span>
            </span>

            <span className="mt-0.5 block">
              <FitText
                className="font-normal leading-snug text-gunmetal/85"
                maxSize={14}
                minSize={9}
                text={
                  // MED-UX-064: pe pagina medicului conteaza locatia; „Dr. X” e redundant acolo.
                  doctorId !== null &&
                  appointment.location_name !== null &&
                  appointment.location_name !== undefined
                    ? appointment.location_name
                    : `Dr. ${appointment.doctor_display_name}${
                        appointment.location_name === null || appointment.location_name === undefined
                          ? ""
                          : ` · ${appointment.location_name}`
                      }`
                }
              />
            </span>

            {/* MED-UX-013: sursa programarii si confirmarea, direct pe randul medicului. */}
            <span className="mt-1 flex items-center gap-1 text-[14px] font-normal tracking-[0.02em] text-subdued">
              {(appointment.appointment_notes ?? "").trim().startsWith("[voice:") ? (
                <>
                  <AudioLines className="h-3 w-3 text-vteal-600" strokeWidth={2.2} />
                  Agent vocal
                </>
              ) : (
                <>
                  <Headset className="h-3 w-3 text-gunmetal/70" strokeWidth={2.2} />
                  Recepție
                </>
              )}
              {appointment.confirmation_status === "Răspuns DA" ? (
                <>
                  <BadgeCheck className="ml-1 h-3 w-3 text-[#0E8F6C]" strokeWidth={2.2} />
                  Confirmat
                </>
              ) : null}
            </span>

            {checkedInLabel === null ? null : (
              <span className="mt-0.5 flex items-center gap-1 text-[14px] font-normal text-subdued">
                <Clock3 className="h-2.5 w-2.5 shrink-0" strokeWidth={2} />
                {`preluat ${checkedInLabel}${
                  waitedMinutes === null || waitedMinutes === 0 ? "" : ` · așteaptă ${waitedMinutes} min`
                }`}
              </span>
            )}
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {appointment.checked_in_at === null ? (
            <button
              className="inline-flex items-center gap-1 rounded-full bg-vteal-700 px-2.5 py-1 text-[14px] font-normal text-white transition active:opacity-90 disabled:opacity-60"
              disabled={checkInMutation.isPending || undoCheckInMutation.isPending}
              onClick={() => checkInMutation.mutate(appointment.appointment_id)}
              type="button"
            >
              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2.2} />
              Preia pacient
            </button>
          ) : null}

          {appointment.checked_in_at !== null && appointment.in_cabinet_at === null ? (
            <button
              /* MED-UX-010: „Incepe consultatia” are culoare proprie (chihlimbar), ca sa nu se
 confunde cu „Preia pacient” (teal) - sunt doi pasi diferiti ai fluxului:
 preluare (teal) -> consultatie (chihlimbar) -> rezultat (verde). */
              className="inline-flex items-center gap-1 rounded-full bg-[#B26A00] px-2.5 py-1 text-[14px] font-normal text-white transition hover:bg-[#96590A] active:opacity-90 disabled:opacity-60"
              disabled={startConsultMutation.isPending}
              onClick={() => startConsultMutation.mutate(appointment.appointment_id)}
              type="button"
            >
              {startConsultMutation.isPending ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Stethoscope className="h-3.5 w-3.5" strokeWidth={2.2} />
              )}
              Începe consultația
            </button>
          ) : null}

          {appointment.in_cabinet_at !== null && appointment.results_finalized_at === null ? (
            <button
              className="inline-flex items-center gap-1 rounded-full bg-[#0E8F6C] px-2.5 py-1 text-[14px] font-normal text-white transition active:opacity-90 disabled:opacity-60"
              disabled={finalizeConsultMutation.isPending}
              onClick={() => finalizeConsultMutation.mutate(appointment.appointment_id)}
              type="button"
            >
              {finalizeConsultMutation.isPending ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2.2} />
              )}
              Emite rezultatul
            </button>
          ) : null}

          <Link className={SECONDARY_BUTTON} to={`/programari/${appointment.appointment_id}?tab=results`}>
            Deschide fișa
          </Link>

          {/**
           * MED-UX-009: actiunile secundare nu mai umplu randul (erau 5-6 butoane pe fiecare pacient).
           * Rămâne un singur CTA dominant (Preia / Incepe consultatia / Emite rezultatul) + „Deschide
           * fisa”, iar restul intra in meniul „···” de langa.
           */}
          <details className="relative ml-auto">
            <summary
              className="inline-flex cursor-pointer list-none items-center gap-1 rounded-full border border-[#C9D6D4] bg-white px-2.5 py-1 text-[14px] font-normal text-gunmetal/90 transition select-none hover:border-primary/40"
              title="Mai multe actiuni"
            >
              ···
            </summary>
            <div className="absolute right-0 z-20 mt-1 flex w-max flex-col items-stretch gap-1 rounded-[14px] border border-cloud bg-white p-1.5">
              <Link
                className={`${SECONDARY_BUTTON} justify-center`}
                to={`/programari/${appointment.appointment_id}?tab=services`}
              >
                Servicii
              </Link>
              <button
                className={`${SECONDARY_BUTTON} justify-center`}
                onClick={() => void handleDoctorSheet(appointment)}
                type="button"
              >
                <FileText className="h-3.5 w-3.5" strokeWidth={2} />
                Fișă medic
              </button>

              {appointment.checked_in_at === null ? null : (
                <button
                  className="inline-flex items-center justify-center gap-1 rounded-full border border-cloud bg-white px-2.5 py-1 text-[14px] font-normal text-gunmetal/80 transition active:bg-cloud/40 disabled:opacity-60"
                  disabled={checkInMutation.isPending || undoCheckInMutation.isPending}
                  onClick={() => undoCheckInMutation.mutate(appointment.appointment_id)}
                  type="button"
                >
                  Anulează sosirea
                </button>
              )}

              {/* MED-DOCTOR-CANCEL-001: anularea programarii de catre medic. */}
              {appointment.appointment_status !== "Anulată" &&
              appointment.paid_at === null &&
              appointment.results_finalized_at === null ? (
                <button
                  className="inline-flex items-center justify-center gap-1 rounded-full border border-[#F3D6DA] bg-[#FBE9EC] px-2.5 py-1 text-[14px] font-normal text-[#9B3B48] transition active:opacity-80 disabled:opacity-60"
                  disabled={cancelAppointmentMutation.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Anulezi programarea lui ${appointment.patient_display_name}? Pacientul primește SMS de anulare, iar ora devine liberă.`,
                      )
                    ) {
                      cancelAppointmentMutation.mutate(appointment.appointment_id);
                    }
                  }}
                  title="Anulează programarea și anunță pacientul prin SMS."
                  type="button"
                >
                  Anulează programarea
                </button>
              ) : null}
            </div>
          </details>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-28 lg:max-w-none lg:pb-10">
      <GradientHeader
        action={
          <button
            aria-label="Actualizează lista"
            className="mt-1 grid h-10 w-10 place-items-center rounded-full border border-white/25 bg-white/15 transition active:bg-white/25"
            onClick={() => void appointmentsQuery.refetch()}
            type="button"
          >
            {appointmentsQuery.isFetching ? (
              <LoaderCircle className="h-[18px] w-[18px] animate-spin" strokeWidth={2} />
            ) : (
              <RefreshCw className="h-[18px] w-[18px]" strokeWidth={2} />
            )}
          </button>
        }
        eyebrow="Zona medicului"
        subtitle={`${plural(active.length, "pacient", "pacienți")} · ${plural(
          finalized.length,
          "consultație finalizată",
          "consultații finalizate",
        )}`}
        title={doctorId === null ? "Pacienții clinicii" : "Pacienții mei"}
      >
        <PeriodNav
          ancora={ancora}
          label={interval.label}
          mode={periodMode}
          onAncoraChange={setAncora}
          onModeChange={setPeriodMode}
          trailing={`${plural(active.length, "programare", "programări")}`}
        />
        {/* MED-UX-064: carduri rapide — implicit „Azi”; apoi „Mâine”, „Săptămâna asta” și
            „Următoarea programare” (sare direct la data primei programări viitoare). */}
        <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {[
            {
              cheie: "azi",
              eticheta: "Azi",
              activ: esteZiSiAncora(azi),
              onClick: () => {
                setPeriodMode("zi");
                setAncora(azi);
              },
            },
            {
              cheie: "maine",
              eticheta: "Mâine",
              activ: esteZiSiAncora(maine),
              onClick: () => {
                setPeriodMode("zi");
                setAncora(maine);
              },
            },
            {
              cheie: "saptamana",
              eticheta: "Săptămâna asta",
              activ: periodMode === "saptamana",
              onClick: () => {
                setPeriodMode("saptamana");
                setAncora(azi);
              },
            },
          ].map((card) => (
            <button
              aria-pressed={card.activ}
              className={`rounded-[14px] border px-2.5 py-1.5 text-[14px] font-normal transition ${card.activ ? "border-white bg-white text-vteal-900" : "border-white/25 bg-white/15 text-white active:bg-white/25"}`}
              data-testid={`doctor-workspace-card-${card.cheie}`}
              key={card.cheie}
              onClick={card.onClick}
              type="button"
            >
              {card.eticheta}
            </button>
          ))}
          <button
            className="col-span-2 rounded-[14px] border border-white/25 bg-white/15 px-2.5 py-1.5 text-left text-white transition active:bg-white/25 disabled:opacity-60 sm:col-span-1"
            data-testid="doctor-workspace-card-urmatoarea"
            disabled={urmatoarea === null}
            onClick={() => {
              if (urmatoarea === null) {
                return;
              }

              setPeriodMode("zi");
              setAncora(startOfDay(new Date(urmatoarea.start_date_time)));
              setTab("toti");
            }}
            type="button"
          >
            <span className="block text-[11px] font-normal uppercase tracking-[0.08em] text-white/75">
              Următoarea programare
            </span>
            <span className="block truncate text-[14px] font-medium">
              {urmatoarea === null
                ? "—"
                : `${new Intl.DateTimeFormat("ro-RO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(urmatoarea.start_date_time))} · ${urmatoarea.patient_display_name}`}
            </span>
          </button>
        </div>
        {/* MED-UX-065: carduri de filtrare cu locațiile medicului (orizontal, fără bară de scroll). */}
        {locatiiDoctor.length === 0 ? null : (
          <div className="mt-2 flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button
              aria-pressed={locatieFiltru === null}
              className={`shrink-0 whitespace-nowrap rounded-[12px] border px-2.5 py-1 text-left text-[13px] font-normal leading-tight transition ${locatieFiltru === null ? "border-white bg-white text-vteal-900" : "border-white/25 bg-white/15 text-white active:bg-white/25"}`}
              data-testid="doctor-workspace-locatie-toate"
              onClick={() => setLocatieFiltru(null)}
              type="button"
            >
              Toate locațiile
            </button>
            {locatiiDoctor.map((locatie) => {
              const oraș = (locatie.city ?? "").trim();
              const activa = locatieFiltru === locatie.location_id;

              return (
                <button
                  aria-pressed={activa}
                  className={`min-w-[92px] shrink-0 whitespace-nowrap rounded-[12px] border px-2.5 py-1 text-left transition ${activa ? "border-white bg-white text-vteal-900" : "border-white/25 bg-white/15 text-white active:bg-white/25"}`}
                  data-testid="doctor-workspace-locatie-card"
                  key={locatie.location_id}
                  onClick={() => setLocatieFiltru(activa ? null : locatie.location_id)}
                  type="button"
                >
                  <span className="block max-w-[150px] truncate text-[13px] font-medium leading-tight">
                    {locatie.name}
                  </span>
                  {oraș !== "" && oraș !== locatie.name ? (
                    <span
                      className={`block max-w-[150px] truncate text-[11px] font-normal leading-tight ${activa ? "text-vteal-900/70" : "text-white/70"}`}
                    >
                      {oraș}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
        {/* MED-RBAC-004: cererea utilizatorului din 19.12.2026: „ca un medic vede butoanele sa isi poate
            modifica programul de pe mobil”. Butonul duce la programul propriu (editabil pe telefon). */}
        {doctorId === null ? null : (
          <Link
            className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1.5 text-[14px] font-normal text-white transition active:bg-white/25"
            to={`/doctori/${doctorId}/program`}
          >
            <CalendarDays className="h-4 w-4" strokeWidth={2} />
            Programul meu
          </Link>
        )}
      </GradientHeader>

      {/* MED-UX-060: casetele sînt filtrul (un singur control, nu control segmentat + casete). */}
      <div className="mt-3 grid grid-cols-4 gap-1.5 px-4 lg:gap-2.5 lg:px-6">
        <StatTile
          active={tab === "asteapta"}
          label="Așteaptă"
          onClick={() => setTab(tab === "asteapta" ? "toti" : "asteapta")}
          tone="text-[#8A5A12]"
          value={String(waiting.length)}
        />
        <StatTile
          active={tab === "laCabinet"}
          label="La cabinet"
          onClick={() => setTab(tab === "laCabinet" ? "toti" : "laCabinet")}
          tone="text-vteal-700"
          value={String(atCabinet.length)}
        />
        <StatTile
          active={tab === "cabinet"}
          label="În consult"
          onClick={() => setTab(tab === "cabinet" ? "toti" : "cabinet")}
          tone="text-[#3A4B8F]"
          value={String(inCabinet.length)}
        />
        <StatTile
          active={tab === "finalizate"}
          label="Finalizate"
          onClick={() => setTab(tab === "finalizate" ? "toti" : "finalizate")}
          tone="text-[#0E8F6C]"
          value={String(finalized.length)}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 lg:px-6">
        <h2 className="min-w-0 text-[16px] font-medium leading-tight tracking-[-0.015em] text-ink">
          {tab === "asteapta"
            ? "Așteaptă sosirea"
            : tab === "laCabinet"
              ? "Sosiți, la cabinet"
              : tab === "cabinet"
                ? "În consult acum"
                : tab === "finalizate"
                  ? "Consultații finalizate"
                  : "Toți pacienții"}
        </h2>
        {tab === "toti" ? (
          <span className="whitespace-nowrap text-[14px] font-normal text-vteal-700">
            {plural(visible.length, "programare", "programări")}
          </span>
        ) : (
          <button
            className="whitespace-nowrap rounded-full border border-cloud bg-white px-2.5 py-1 text-[14px] font-normal text-vteal-800"
            onClick={() => setTab("toti")}
            type="button"
          >
            Vezi toți ({visible.length})
          </button>
        )}
      </div>

      <div className="mt-2.5 space-y-2 px-4 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0 lg:px-6 2xl:grid-cols-3">
        {appointmentsQuery.isPending ? (
          [0, 1, 2].map((key) => <div className="h-[104px] animate-pulse rounded-[20px] bg-white/70" key={key} />)
        ) : appointmentsQuery.isError ? (
          <div className="rounded-[20px] border border-[#C9D6D4] bg-white px-4 py-6 text-center shadow-[0_1px_3px_rgba(11,58,72,0.10)]">
            <p className="text-[14px] font-medium text-ink">Nu am putut încărca programările</p>
            <p className="mt-1 text-[14px] text-subdued">Verifică conexiunea cu serverul și încearcă din nou.</p>
            <button
              className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-cloud bg-white px-3 py-1.5 text-[14px] font-normal text-vteal-800"
              onClick={() => void appointmentsQuery.refetch()}
              type="button"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} />
              Reîncearcă
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-[20px] border border-[#C9D6D4] bg-white px-4 py-6 text-center shadow-[0_1px_3px_rgba(11,58,72,0.10)]">
            <p className="text-[14px] font-medium text-ink">
              {tab === "asteapta"
                ? "Toți pacienții au fost preluați"
                : tab === "laCabinet"
                  ? "Nimeni nu așteaptă la cabinet"
                  : tab === "cabinet"
                    ? "Niciun pacient în consult acum"
                    : tab === "finalizate"
                      ? "Nicio consultație finalizată încă"
                      : "Nu sunt programări în perioada aleasă"}
            </p>
            <p className="mt-1 text-[14px] text-subdued">
              {tab === "toti"
                ? "Programările perioadei apar aici imediat ce recepția le înregistrează."
                : "Lista se actualizează automat la fiecare 30 de secunde."}
            </p>
          </div>
        ) : (
          renderedList.map(renderCard)
        )}
      </div>

      <p className="mt-3 px-4 text-[14px] leading-snug text-subdued lg:px-6">
        Ordinea este ora programării, ca rândurile să nu se schimbe când recepția preia pacienți. Lista se
        reîmprospătează automat la 30 de secunde.
      </p>
    </div>
  );
};
