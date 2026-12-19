import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  ClipboardPlus,
  FileText,
  RefreshCw,
  Stethoscope,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useMobileMenu } from "../../layouts/mobile-menu.context";
import { Link } from "react-router-dom";
import { listAppointments } from "../appointments/appointments.api";
import type { AppointmentListItem } from "../appointments/appointments.types";
import { useAuth } from "../../auth/auth-context";
import { GradientHeader } from "../../shared/ui/mobile-kit";
import { PeriodNav, periodWindow, startOfDay } from "../../shared/ui/period-nav";
import type { PeriodMode } from "../../shared/ui/period-nav";

const formatTime = (value: string): string =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" }).format(new Date(value));

const formatMoney = (value: number): string =>
  `${new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} lei`;

const formatDay = (value: string): string =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(value));

const initials = (value: string): string => {
  const parts = value
    .trim()
    .split(/\s+/)
    .filter((part) => part !== "");

  if (parts.length === 0) {
    return "?";
  }

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toLocaleUpperCase();
  }

  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toLocaleUpperCase();
};

const statusTone = (status: AppointmentListItem["appointment_status"]): string => {
  if (status === "Anulată") {
    return "border-[#E3E5DE] bg-[#F7F8F4] text-[#5C6A6E]";
  }

  if (status === "Finalizată") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }

  if (status === "Confirmată") {
    return "border-[#b8dfdb] bg-[#eaf6f4] text-[#1f5250]";
  }

  return "border-[#EAF4F3] bg-[#EAF4F3] text-[#0F4C5C]";
};

/**
 * MED-CONSULT-001: lista consultatiilor pe intervale, cu acces direct la
 * servicii, încasare si rezultate/fișă pentru fiecare programare.
 */
export const ConsultationsPage = (): JSX.Element => {
  const { openMobileMenu } = useMobileMenu();
  // MED-DOCTOR-AREA-002: consultatiile se leaga de medicul logat, cand contul are un medic.
  const { session } = useAuth();
  const doctorId = session?.user.doctor_id ?? null;
  // MED-UX-093: aceeasi navigare pe perioade ca pe Acasa / Finante / Zona medicului.
  const [periodMode, setPeriodMode] = useState<PeriodMode>("zi");
  const [ancora, setAncora] = useState<Date>(() => startOfDay(new Date()));
  const interval = useMemo(() => periodWindow(periodMode, ancora), [periodMode, ancora]);
  const window = useMemo(() => {
    // Doar consultatii care s-au intamplat deja: capatul din dreapta nu trece de momentul curent.
    const now = Date.now();
    const to = Math.min(interval.to.getTime(), now);

    return { from: interval.from.toISOString(), to: new Date(to).toISOString() };
  }, [interval]);

  const appointmentsQuery = useQuery({
    queryKey: ["consultations", window.from, window.to, doctorId],
    queryFn: async () =>
      listAppointments({
        page: 1,
        page_size: 100,
        // MED-DOCTOR-AREA-002: medicul isi vede doar consultatiile lui.
        ...(doctorId === null ? {} : { doctor_id: doctorId }),
        sort_by: "start_date_time",
        sort_direction: "desc",
        start_date_time_from: window.from,
        start_date_time_to: window.to,
      }),
    refetchOnWindowFocus: true,
  });

  const appointments = appointmentsQuery.data?.items ?? [];

  const clinicName = session?.clinic.display_name ?? "Clinica";

  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-28 lg:max-w-none lg:pb-10">
      <GradientHeader
        onMenu={openMobileMenu}
        action={
          <button
            aria-label="Reîncarcă lista"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/25 bg-white/15 transition active:bg-white/25"
            onClick={() => void appointmentsQuery.refetch()}
            title="Reîncarcă"
            type="button"
          >
            <RefreshCw className={`h-4 w-4 ${appointmentsQuery.isFetching ? "animate-spin" : ""}`} strokeWidth={1.9} />
          </button>
        }
        eyebrow={clinicName}
        subtitle="Servicii, încasări și rezultate pentru fiecare programare"
        title="Consultații"
      >
        <PeriodNav
          ancora={ancora}
          label={interval.label}
          mode={periodMode}
          onAncoraChange={setAncora}
          onModeChange={setPeriodMode}
          trailing={`${appointments.length} ${appointments.length === 1 ? "consultație" : "consultații"}`}
        />
      </GradientHeader>

      <div className="mt-3 space-y-2 px-4 lg:px-6">
        {appointmentsQuery.isError ? (
          <div className="rounded-xl border border-danger/20 bg-orange-50 px-3 py-2 text-danger">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4" />
              <p className="text-[14px] font-normal">Nu am putut încărca lista de consultații.</p>
            </div>
          </div>
        ) : null}

        {appointmentsQuery.isLoading ? (
          <div className="rounded-[20px] border border-cloud/70 bg-white px-3 py-6 text-center text-[14px] font-normal text-[#5C6A6E]">
            Se încarcă consultațiile...
          </div>
        ) : null}

        {!appointmentsQuery.isLoading && appointments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E3E5DE] bg-[#F7F8F4] px-3 py-6 text-center text-[14px] font-normal text-[#5C6A6E]">
            Nu există consultații efectuate în intervalul selectat.
          </div>
        ) : null}

        {appointments.length > 0 ? (
          <div className="overflow-x-auto rounded-[20px] border border-cloud/70 bg-white">
            <table className="w-full min-w-[1060px] border-collapse text-left">
              <thead>
                <tr className="bg-[#F7F8F4] text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]">
                  <th className="px-2 py-1.5">Data</th>
                  <th className="px-2 py-1.5">Ora</th>
                  <th className="px-2 py-1.5">Pacient</th>
                  <th className="px-2 py-1.5">Medic</th>
                  <th className="px-2 py-1.5">Status</th>
                  <th className="px-2 py-1.5">Sosit</th>
                  <th className="px-2 py-1.5">Fișă medic</th>
                  <th className="px-2 py-1.5">Rezultate</th>
                  <th className="px-2 py-1.5 text-right">Servicii</th>
                  <th className="px-2 py-1.5">Încasat</th>
                  <th className="px-2 py-1.5 text-right">Acțiuni</th>
                </tr>
              </thead>
              <tbody>
                {appointments.map((appointment) => {
                  const outstanding = Math.max(
                    0,
                    Math.round((appointment.services_total - appointment.paid_total) * 100) / 100,
                  );

                  return (
                    <tr
                      className="border-t border-[#EDF0E8] align-middle hover:bg-[#FFFFFF]"
                      key={appointment.appointment_id}
                    >
                      <td className="whitespace-nowrap px-2 py-[7px] text-[14px] font-normal text-ink">
                        {formatDay(appointment.start_date_time)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-[7px] text-[14px] font-normal text-ink">
                        {formatTime(appointment.start_date_time)}
                      </td>
                      <td className="max-w-[190px] px-2 py-[7px]">
                        <Link
                          className="block truncate text-[14px] font-normal text-ink hover:text-[#0F4C5C]"
                          to={`/pacienti/${appointment.patient_id}`}
                        >
                          {appointment.patient_display_name}
                        </Link>
                      </td>
                      <td className="max-w-[150px] truncate px-2 py-[7px] text-[14px] text-[#2B3438]">
                        {appointment.doctor_display_name}
                      </td>
                      <td className="whitespace-nowrap px-2 py-[7px]">
                        <span
                          className={`rounded-full border px-1.5 py-0.5 text-[14px] font-normal ${statusTone(appointment.appointment_status)}`}
                        >
                          {appointment.appointment_status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-[7px]">
                        {appointment.checked_in_at === null ? (
                          <span className="text-[14px] font-normal text-[#8B9A9C]">Nepreluat</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[14px] font-normal text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" />
                            {formatTime(appointment.checked_in_at)}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-[7px]">
                        {appointment.doctor_sheet_printed_at === null ? (
                          <span className="text-[14px] font-normal text-[#8B9A9C]">Nelistată</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[14px] font-normal text-[#1E4E79]">
                            <FileText className="h-3 w-3" />
                            {formatTime(appointment.doctor_sheet_printed_at)}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-[7px]">
                        {appointment.results_saved_at === null ? (
                          <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[14px] font-normal text-amber-800">
                            Lipsă
                          </span>
                        ) : (
                          <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[14px] font-normal text-emerald-800">
                            Completate
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-[7px] text-right text-[14px] font-normal text-ink">
                        {formatMoney(appointment.services_total)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-[7px]">
                        <span
                          className={`text-[14px] font-normal ${outstanding <= 0.01 ? "text-emerald-800" : appointment.paid_total > 0 ? "text-amber-800" : "text-[#8B9A9C]"}`}
                          title={`Numerar ${formatMoney(appointment.paid_cash)} · Card ${formatMoney(appointment.paid_card)} · Transfer ${formatMoney(appointment.paid_transfer)}`}
                        >
                          N {formatMoney(appointment.paid_cash)} · C {formatMoney(appointment.paid_card)}
                          {outstanding > 0.01 ? ` · rest ${formatMoney(outstanding)}` : " · integral"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-[7px] text-right">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E3E5DE] bg-white text-[#5C6A6E] transition hover:border-primary/40 hover:bg-[#F7F8F4] hover:text-[#0F4C5C]"
                            title="Servicii efectuate"
                            to={`/programari/${appointment.appointment_id}?tab=services`}
                          >
                            <ClipboardPlus className="h-4 w-4" />
                          </Link>
                          <Link
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E3E5DE] bg-white text-[#5C6A6E] transition hover:border-primary/40 hover:bg-[#F7F8F4] hover:text-[#0F4C5C]"
                            title="Încasare"
                            to={`/programari/${appointment.appointment_id}?tab=payment`}
                          >
                            <Banknote className="h-4 w-4" />
                          </Link>
                          <Link
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-[14px] font-normal text-white transition hover:bg-primary/90"
                            title="Rezultate & fișă"
                            to={`/programari/${appointment.appointment_id}?tab=results`}
                          >
                            <FileText className="h-4 w-4" />
                            Rezultate
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {appointments.length > 0 ? (
          <p className="flex items-center gap-1.5 text-[14px] text-[#6E8189]">
            <Stethoscope className="h-3.5 w-3.5" />
            Pașii consultației: Servicii → Încasare → Rezultate & fișă.
          </p>
        ) : null}
      </div>
    </div>
  );
};
