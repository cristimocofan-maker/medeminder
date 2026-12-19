import { useQuery } from "@tanstack/react-query";
import { Bell, CalendarCheck, ChevronRight, Stethoscope, Users, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/auth-context";
import { listAppointments } from "../modules/appointments/appointments.api";
import type { AppointmentListItem } from "../modules/appointments/appointments.types";
// MED-UX-119: blocurile ocupate din MedSoft (aceeași sursă ca în agendă, MED-SLOT-011).
import { useMedsoftBusy } from "../modules/appointments/use-medsoft-busy";
import { listMessages } from "../modules/messages/messages.api";
import { getOverviewReport } from "../modules/reports/reports.api";
import { useNewVoiceRequestsCount } from "../modules/voice-requests/use-new-voice-requests-count";
import { CardList, FitText, GradientHeader, KpiTile, ListRow, Pill, SectionTitle } from "../shared/ui/mobile-kit";
import { PeriodNav } from "../shared/ui/period-nav";

/**
 * MED-UI-010 / ECRAN 1 — Dashboard manager.
 * Antet Deep Teal cu geometrie fluida, 4 KPI in grila 2x2 pe carduri translucide,
 * alerte apasabile si programarile zilei. Toate valorile vin din API-ul real.
 */

const startOfDay = (value: Date): Date => new Date(value.getFullYear(), value.getMonth(), value.getDate());
const addDays = (value: Date, days: number): Date =>
  new Date(value.getFullYear(), value.getMonth(), value.getDate() + days);
const toIsoDay = (value: Date): string =>
  `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
const formatMoney = (value: number): string =>
  new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 0 }).format(value);

const formatTime = (value: string): string => {
  const date = new Date(value);

  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};

/** MED-UX-119: ziua scurtă (zz.ll) pentru lista pe perioade mai mari de o zi. */
const formatDayShort = (value: string): string => {
  const date = new Date(value);

  return `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}`;
};

/** Variatia fata de perioada anterioara, calculata din aceleasi cifre de raport. */
const percentTrend = (current: number, previous: number): { text: string; positive: boolean } | null => {
  if (previous <= 0) {
    return current > 0 ? { text: "nou in perioada asta", positive: true } : null;
  }

  const delta = Math.round(((current - previous) / previous) * 100);

  if (delta === 0) {
    return { text: "la fel ca perioada anterioara", positive: true };
  }

  return {
    text: `${delta > 0 ? "+" : ""}${delta}% vs. perioada anterioara`,
    positive: delta > 0,
  };
};

const isActive = (appointment: AppointmentListItem): boolean => appointment.appointment_status !== "Anulată";

export const AcasaPage = (): JSX.Element => {
  const navigate = useNavigate();
  const { session } = useAuth();
  const today = useMemo(() => startOfDay(new Date()), []);
  // MED-UX-032: fereastra lunii curente pentru cifrele de manager (fostul „Panou”).
  const monthStart = useMemo(() => new Date(today.getFullYear(), today.getMonth(), 1), [today]);

  const loadRange = async (from: Date, to: Date): Promise<AppointmentListItem[]> => {
    const response = await listAppointments({
      page: 1,
      page_size: 300,
      start_date_time_from: from.toISOString(),
      start_date_time_to: to.toISOString(),
      sort_by: "start_date_time",
      sort_direction: "asc",
    });

    return response.items;
  };

  // MED-UX-076: aceleasi patru cifre, pe trei perioade (Zi / Săptămână / Lună), implicit Zi,
  // cu zi de referinta mutabila (sageti) si banda de 7 zile pentru „Zi”.
  const [perioada, setPerioada] = useState<"zi" | "saptamana" | "luna">("zi");
  const [ancora, setAncora] = useState<Date>(() => startOfDay(new Date()));

  const perioadaRange = useMemo(() => {
    if (perioada === "luna") {
      return {
        from: new Date(ancora.getFullYear(), ancora.getMonth(), 1),
        to: new Date(ancora.getFullYear(), ancora.getMonth() + 1, 0),
      };
    }

    if (perioada === "saptamana") {
      const zileDeLuni = (ancora.getDay() + 6) % 7;
      const luni = addDays(ancora, -zileDeLuni);
      return { from: luni, to: addDays(luni, 6) };
    }

    return { from: ancora, to: ancora };
  }, [perioada, ancora]);

  const etichetaPerioada = useMemo(() => {
    if (perioada === "luna") {
      return new Intl.DateTimeFormat("ro-RO", { month: "2-digit", year: "numeric" }).format(ancora);
    }

    if (perioada === "saptamana") {
      const scurt = new Intl.DateTimeFormat("ro-RO", { day: "2-digit", month: "2-digit" });
      return `${scurt.format(perioadaRange.from)} - ${scurt.format(perioadaRange.to)}`;
    }

    return new Intl.DateTimeFormat("ro-RO", { weekday: "long", day: "2-digit", month: "2-digit" }).format(ancora);
  }, [perioada, ancora, perioadaRange]);

  /**
   * MED-UX-118: programările din perioada aleasă (Zi / Săptămână / Lună, cu ziua mutată din săgeți).
   * Înainte lista, „Medicii cei mai ocupați”, „De făcut acum” și alertele foloseau mereu ziua de AZI,
   * indiferent de perioada selectată în antet.
   */
  const perioadaProgramariQuery = useQuery({
    queryKey: [
      "acasa-programari-perioada",
      perioada,
      perioadaRange.from.toISOString(),
      perioadaRange.to.toISOString(),
    ],
    queryFn: () => loadRange(perioadaRange.from, addDays(perioadaRange.to, 1)),
    refetchInterval: 120_000,
  });

  /**
   * MED-UX-119: blocurile ocupate din MedSoft, din exact aceeași sursă ca în agendă (MED-SLOT-011).
   * MedSoft nu expune lista programărilor (doar intervalele libere ale medicului), deci „MedSoft"
   * numără blocurile ocupate = fereastra noastră de lucru minus ce e liber la ei. Fără nume de pacient.
   */
  const zilePerioada = Math.max(
    1,
    Math.round((perioadaRange.to.getTime() - perioadaRange.from.getTime()) / 86_400_000) + 1,
  );
  const medsoftBusy = useMedsoftBusy(perioadaRange.from, zilePerioada, null);

  const esteAzi = perioada === "zi" && ancora.getTime() === today.getTime();
  const titluProgramari = esteAzi
    ? "Programări de azi"
    : perioada === "zi"
      ? "Programări în ziua aleasă"
      : perioada === "saptamana"
        ? "Programări în săptămâna aleasă"
        : "Programări în luna aleasă";

  // Cifrele perioadei vin din agregatul SQL de rapoarte (~10 ms), nu din toate programarile.
  /**
   * MED-UX-118: `/reports/overview` accepta DOAR date `YYYY-MM-DD` (vezi `normalizeDate` din
   * `reports.controller.ts`: `^\d{4}-\d{2}-\d{2}$`). Aici se trimitea `...T00:00:00` / `...T23:59:59`,
   * deci serverul răspundea 400 VALIDATION_ERROR și TOATE casetele KPI de pe Acasă rămâneau pe 0
   * (la Zi, Săptămână și Lună). Serverul adaugă singur orele: `from T00:00:00` … `to T23:59:59.999`.
   */
  const perioadaQuery = useQuery({
    queryKey: ["acasa-perioada", perioada, perioadaRange.from.toISOString()],
    queryFn: () =>
      getOverviewReport({
        from: toIsoDay(perioadaRange.from),
        to: toIsoDay(perioadaRange.to),
        locationId: "all",
      }),
    staleTime: 5 * 60_000,
  });
  const perioadaTotals = perioadaQuery.data?.totals;
  const perioadaOccupancy = perioadaQuery.data?.occupancy;
  const programariPerioada = perioadaTotals?.programari ?? 0;
  // MED-UX-119: „numere tot" = programările din aplicație + blocurile ocupate din MedSoft.
  const programariMedsoft = medsoftBusy.blocks.length;
  const totalProgramari = programariPerioada + programariMedsoft;
  const pacientiPerioada = perioadaTotals?.pacienti ?? 0;
  const incasariPerioada = perioadaTotals?.incasari ?? 0;
  const prezentaPerioada =
    perioadaOccupancy === undefined || perioadaOccupancy.total === 0
      ? 0
      : Math.round((perioadaOccupancy.onorate / perioadaOccupancy.total) * 100);
  const pacientiTrend = percentTrend(pacientiPerioada, perioadaTotals?.pacienti_anterior ?? 0);
  const incasariTrend = percentTrend(incasariPerioada, perioadaTotals?.incasari_anterior ?? 0);

  // MED-UX-063: „De făcut acum” primeste si mesajele aflate in coada (acelasi numar ca badge-ul clopotelului).
  const queuedMessagesQuery = useQuery({
    queryKey: ["acasa-mesaje-in-coada"],
    queryFn: () =>
      listMessages({
        page: 1,
        page_size: 1,
        message_status: "În coadă",
        sort_by: "created_at",
        sort_direction: "desc",
      }),
    staleTime: 60_000,
  });
  const queuedMessages = queuedMessagesQuery.data?.total_count ?? 0;
  // MED-UX-072: cererile venite din apeluri sunt munca de zi a managerului, deci apar pe Acasa.
  const cereriNoi = useNewVoiceRequestsCount();

  const appointments = perioadaProgramariQuery.data ?? [];
  const activePerioada = appointments.filter(isActive);

  const arrived = activePerioada.filter((item) => item.checked_in_at !== null).length;
  const toConfirm = activePerioada.filter((item) => item.confirmation_status !== "Răspuns DA").length;
  const pendingPayments = activePerioada.filter(
    (item) => item.consult_finalized_at !== null && item.paid_at === null,
  ).length;
  // MED-UX-004: „în cabinet” = a sosit, dar consultația nu e finalizată (pentru banda de acțiuni).
  const finalized = activePerioada.filter((item) => item.consult_finalized_at !== null).length;

  /**
   * MED-UX-119: lista din Acasă = programările noastre + blocurile ocupate din MedSoft, în ordine
   * cronologică și TOATE din perioada aleasă (înainte se tăia la 8 și lipseau cele din MedSoft).
   */
  const randuriPerioada = useMemo(() => {
    const dinAgentOk = activePerioada.map((appointment) => ({
      appointment,
      key: `agentok-${appointment.appointment_id}`,
      medsoft: null,
      start: appointment.start_date_time,
    }));
    const dinMedsoft = medsoftBusy.blocks.map((block, index) => ({
      appointment: null,
      key: `medsoft-${index}-${block.start_date_time}`,
      medsoft: block,
      start: block.start_date_time,
    }));

    return [...dinAgentOk, ...dinMedsoft].sort(
      (left, right) => new Date(left.start).getTime() - new Date(right.start).getTime(),
    );
  }, [activePerioada, medsoftBusy.blocks]);

  /**
   * MED-UX-063 + MED-UX-118 + MED-UX-119: „Medicii cei mai ocupați” — calculat din programările
   * perioadei selectate plus blocurile ocupate din MedSoft (aceeași perioadă).
   */
  const busyDoctors = useMemo(() => {
    const perDoctor = new Map<number, { doctorId: number; name: string; count: number; medsoft: number }>();

    for (const appointment of activePerioada) {
      const current = perDoctor.get(appointment.doctor_id);

      if (current === undefined) {
        perDoctor.set(appointment.doctor_id, {
          count: 1,
          doctorId: appointment.doctor_id,
          medsoft: 0,
          name: appointment.doctor_display_name,
        });
        continue;
      }

      current.count += 1;
    }

    for (const block of medsoftBusy.blocks) {
      const current = perDoctor.get(block.doctor_id);

      if (current === undefined) {
        perDoctor.set(block.doctor_id, {
          count: 1,
          doctorId: block.doctor_id,
          medsoft: 1,
          name: block.doctor_name,
        });
        continue;
      }

      current.count += 1;
      current.medsoft += 1;
    }

    return Array.from(perDoctor.values())
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name, "ro"))
      .slice(0, 4);
  }, [activePerioada, medsoftBusy.blocks]);
  const busiestDoctorMax = Math.max(1, ...busyDoctors.map((doctor) => doctor.count));

  const emailPrefix = (session?.user.email ?? "").split("@")[0];
  const rawName = emailPrefix.includes(".") ? emailPrefix.split(".")[0] : emailPrefix;
  const displayName = rawName === "" ? "" : rawName.charAt(0).toUpperCase() + rawName.slice(1);
  const clinicName = session?.clinic.display_name ?? "Clinica";

  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-32 lg:max-w-none lg:pb-8">
      <GradientHeader
        eyebrow={clinicName}
        tight
        title={displayName === "" ? "Bună ziua!" : `Bună, ${displayName}!`}
        action={
          <button
            aria-label={`Notificări${queuedMessages > 0 ? `, ${queuedMessages} mesaje în coadă` : ""}`}
            className="relative mt-1 grid h-10 w-10 place-items-center rounded-full border border-white/25 bg-white/15 transition active:bg-white/25"
            onClick={() => navigate("/mesaje")}
            type="button"
          >
            <Bell className="h-[18px] w-[18px]" strokeWidth={1.8} />
            {queuedMessages > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#D9534F] px-1 text-[14px] font-normal leading-none text-white">
                {queuedMessages > 99 ? "99+" : queuedMessages}
              </span>
            ) : null}
          </button>
        }
      >
        <PeriodNav
          ancora={ancora}
          label={etichetaPerioada}
          mode={perioada}
          onAncoraChange={setAncora}
          onModeChange={setPerioada}
          trailing={`${totalProgramari} ${totalProgramari === 1 ? "programare" : "programări"}`}
        />
      </GradientHeader>

      {/* KPI 2x2 pe carduri translucide, suprapuse peste gradient */}
      <div className="relative z-10 mt-3 px-4 lg:px-6">
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <KpiTile
            hint="Vezi programările"
            icon={<CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.8} />}
            label="Programări"
            onClick={() => navigate("/programari")}
            trend={`${programariPerioada} aplicație · ${programariMedsoft} MedSoft`}
            trendTone="muted"
            value={
              <>
                <span className="text-[#0E8F6C]">{programariPerioada}</span>
                <span className="mx-0.5 text-gunmetal/30">/</span>
                <span className="text-[#3A4B8F]">{programariMedsoft}</span>
              </>
            }
          />
          <KpiTile
            hint="Vezi pacienții clinicii"
            icon={<Users className="h-3.5 w-3.5" strokeWidth={1.8} />}
            label="Pacienți"
            onClick={() => navigate("/pacienti")}
            positive={pacientiTrend?.positive ?? true}
            trend={pacientiTrend?.text}
            value={String(pacientiPerioada)}
          />
          <KpiTile
            hint="Vezi încasările"
            icon={<Wallet className="h-3.5 w-3.5" strokeWidth={1.8} />}
            label="Încasări"
            onClick={() => navigate("/finante")}
            positive={incasariTrend?.positive ?? true}
            trend={incasariTrend?.text}
            value={`${formatMoney(incasariPerioada)} lei`}
          />
          <KpiTile
            hint="Vezi rapoartele și ocuparea"
            icon={<CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.8} />}
            label="Rată prezență"
            onClick={() => navigate("/rapoarte")}
            positive={prezentaPerioada >= 0}
            trend={
              perioadaOccupancy === undefined ? null : `${perioadaOccupancy.onorate}/${perioadaOccupancy.total} onorate`
            }
            value={`${prezentaPerioada}%`}
          />
        </div>
      </div>

      {/* MED-UX-004/063: banda „De făcut acum” — derivata din datele reale, nu din supoziții. */}
      <div className="mt-4 px-4 lg:px-6">
        <div className="rounded-[18px] border border-[#B9E7DA] bg-[#F2FBF7] px-3 py-2.5">
          <p className="text-[14px] font-normal uppercase tracking-[0.1em] text-[#12654C]">De făcut acum</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {[
              {
                count: toConfirm,
                label: toConfirm === 1 ? "programare de confirmat" : "programări de confirmat",
                to: "/programari",
              },
              {
                count: arrived - finalized,
                label: arrived - finalized === 1 ? "pacient în cabinet" : "pacienți în cabinet",
                to: "/consultatii",
              },
              {
                count: pendingPayments,
                label: pendingPayments === 1 ? "plată în așteptare" : "plăți în așteptare",
                to: "/finante",
              },
              {
                count: cereriNoi,
                label: cereriNoi === 1 ? "cerere din apeluri" : "cereri din apeluri",
                to: "/cereri",
              },
              {
                count: queuedMessages,
                label: queuedMessages === 1 ? "mesaj în coadă" : "mesaje în coadă",
                to: "/mesaje",
              },
            ]
              .filter((item) => item.count > 0)
              .map((item) => (
                <button
                  className="inline-flex items-center gap-2 rounded-[12px] border border-vteal-200 bg-white px-2.5 py-1.5 text-[14px] font-normal text-vteal-800 transition active:scale-[0.99]"
                  key={item.label}
                  onClick={() => navigate(item.to)}
                  type="button"
                >
                  <span className="grid h-5 min-w-5 place-items-center rounded-full bg-vteal-100 px-1 text-[14px] font-normal text-vteal-800">
                    {item.count}
                  </span>
                  {item.label}
                  <ChevronRight className="h-3.5 w-3.5 text-vteal-700" strokeWidth={2.2} />
                </button>
              ))}
            {toConfirm + (arrived - finalized) + pendingPayments + queuedMessages + cereriNoi === 0 ? (
              <span className="text-[14px] font-normal text-vteal-800">Totul e la zi. 👌</span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Alerte si activitati */}
      <div className="mt-6 px-4 lg:px-6">
        <SectionTitle actionLabel="Vezi toate" onAction={() => navigate("/programari")} title="Alerte & activități" />
        <div className="mt-2.5">
          <CardList>
            {[
              // MED-UX-006: „programările de confirmat” NU se mai repeta aici - sunt deja in banda
              // „Ce ai de făcut acum” de mai sus (era aceeași actiune de doua ori pe ecran).
              // MED-UX-062: rindul „0 documente de semnat” era un text fix (nu venea din date),
              // deci a fost scos pina cind exista numarul real de documente de semnat.
              {
                label: `${pendingPayments} ${pendingPayments === 1 ? "plată în așteptare" : "plăți în așteptare"}`,
                icon: <Wallet className="h-4 w-4" strokeWidth={1.8} />,
                tint: "bg-[#FDF1DE] text-[#8A5A12]",
                to: "/finante",
              },
            ].map((alert, index) => (
              <div className={index === 0 ? "" : "border-t border-cloud/70"} key={alert.label}>
                <ListRow
                  leading={
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[13px] ${alert.tint}`}>
                      {alert.icon}
                    </span>
                  }
                  onClick={() => navigate(alert.to)}
                  title={alert.label}
                  trailing={<ChevronRight className="h-4 w-4 shrink-0 text-cloud" strokeWidth={2} />}
                />
              </div>
            ))}
          </CardList>
        </div>
      </div>

      {/* MED-UX-063: „Medicii cei mai ocupați” — reluat din fostul „Panou”, calculat din programările perioadei selectate. */}
      {busyDoctors.length === 0 ? null : (
        <div className="mt-6 px-4 lg:px-6">
          <SectionTitle actionLabel="Echipă" onAction={() => navigate("/echipa")} title="Medicii cei mai ocupați" />
          <div className="mt-2.5">
            <CardList>
              {busyDoctors.map((doctor, index) => (
                <div className={index === 0 ? "" : "border-t border-cloud/70"} key={doctor.doctorId}>
                  <button
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition active:bg-vteal-100/40"
                    onClick={() => navigate(`/echipa/${doctor.doctorId}`)}
                    type="button"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[13px] bg-vteal-100 text-vteal-700">
                      <Stethoscope className="h-4 w-4" strokeWidth={1.8} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <FitText className="font-medium text-ink" maxSize={14} text={doctor.name} />
                      <span className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full bg-cloud/80">
                        <span
                          className="block h-full rounded-full bg-[#0E8F6C]"
                          style={{ width: `${Math.round((doctor.count / busiestDoctorMax) * 100)}%` }}
                        />
                      </span>
                    </span>
                    <span className="shrink-0 text-[14px] font-normal text-vteal-800">
                      {doctor.count} {doctor.count === 1 ? "programare" : "programări"}
                    </span>
                  </button>
                </div>
              ))}
            </CardList>
          </div>
        </div>
      )}

      {/* Programarile perioadei selectate */}
      <div className="mt-6 px-4 lg:px-6">
        <SectionTitle actionLabel="Agenda" onAction={() => navigate("/programari")} title={titluProgramari} />
        {/* MED-UX-004: pe desktop programările zilei se aseaza pe 2 coloane (densitate), pe mobil raman pe un rand. */}
        <div className="mt-2.5 grid grid-cols-1 gap-2 lg:grid-cols-2">
          {perioadaProgramariQuery.isPending ? (
            <div className="space-y-2">
              {[0, 1, 2].map((key) => (
                <div className="h-[70px] animate-pulse rounded-[18px] bg-white/70" key={key} />
              ))}
            </div>
          ) : randuriPerioada.length === 0 ? (
            <div className="rounded-[18px] border border-cloud/70 bg-white px-4 py-6 text-center">
              <p className="whitespace-nowrap text-[14px] font-medium text-gunmetal/70">
                Nicio programare în perioada aleasă.
              </p>
              <p className="mt-1 whitespace-nowrap text-[14px] text-subdued">Programările noi apar aici imediat.</p>
            </div>
          ) : (
            randuriPerioada.map((rand) => {
              // MED-UX-119: rândul din MedSoft — ocupat, fără nume de pacient (ca în agendă, MED-SLOT-011).
              if (rand.medsoft !== null) {
                return (
                  <button
                    className="flex w-full items-center gap-3 rounded-[18px] border border-dashed border-cloud bg-[#F6F7F9] px-3 py-2.5 text-left transition active:scale-[0.995]"
                    key={rand.key}
                    onClick={() => navigate("/programari")}
                    type="button"
                  >
                    <span className="h-11 w-[3px] shrink-0 rounded-full" style={{ backgroundColor: "#3A4B8F" }} />
                    <span className="w-12 shrink-0">
                      {perioada === "zi" ? null : (
                        <span className="block text-[11px] font-normal leading-tight text-subdued">
                          {formatDayShort(rand.start)}
                        </span>
                      )}
                      <span className="block text-[14px] font-normal tabular-nums text-ink">
                        {formatTime(rand.start)}
                      </span>
                      <span className="block text-[14px] font-normal text-subdued">
                        {formatTime(rand.medsoft.end_date_time)}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-medium leading-snug text-gunmetal/70">
                        {rand.medsoft.label}
                      </span>
                      <span className="mt-0.5 block">
                        <FitText
                          className="font-normal leading-snug text-gunmetal/60"
                          maxSize={14}
                          minSize={9}
                          text={`Dr. ${rand.medsoft.doctor_name} · fără nume de pacient`}
                        />
                      </span>
                    </span>
                    <span className="hidden shrink-0 sm:block">
                      <span className="shrink-0 whitespace-nowrap rounded-full bg-[#E9EDFB] px-2 py-[2px] text-[14px] font-normal text-[#3A4B8F]">
                        MedSoft
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-cloud" strokeWidth={2} />
                  </button>
                );
              }

              const appointment = rand.appointment;
              const confirmed = appointment.confirmation_status === "Răspuns DA";
              const isArrived = appointment.checked_in_at !== null;
              const accent = isArrived ? "#19D6A1" : confirmed ? "#008F91" : "#E39B2E";
              const statusLabel = isArrived ? "Prezent" : confirmed ? "Confirmată" : "În așteptare";

              return (
                <button
                  className="flex w-full items-center gap-3 rounded-[18px] border border-cloud/70 bg-white px-3 py-2.5 text-left transition active:scale-[0.995]"
                  key={rand.key}
                  onClick={() => navigate(`/programari/${appointment.appointment_id}`)}
                  type="button"
                >
                  <span className="h-11 w-[3px] shrink-0 rounded-full" style={{ backgroundColor: accent }} />
                  <span className="w-12 shrink-0">
                    {perioada === "zi" ? null : (
                      <span className="block text-[11px] font-normal leading-tight text-subdued">
                        {formatDayShort(rand.start)}
                      </span>
                    )}
                    <span className="block text-[14px] font-normal tabular-nums text-ink">
                      {formatTime(appointment.start_date_time)}
                    </span>
                    <span className="block text-[14px] font-normal text-subdued">
                      {formatTime(appointment.end_date_time)}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium leading-snug text-ink">
                      {appointment.patient_display_name}
                    </span>
                    <span className="mt-0.5 block">
                      <FitText
                        className="font-normal leading-snug text-gunmetal/60"
                        maxSize={14}
                        minSize={9}
                        text={`Dr. ${appointment.doctor_display_name}${
                          appointment.location_name === null || appointment.location_name === undefined
                            ? ""
                            : ` · ${appointment.location_name}`
                        }`}
                      />
                    </span>
                  </span>
                  <span className="hidden shrink-0 sm:block">
                    <Pill label={statusLabel} tone={isArrived ? "ok" : confirmed ? "teal" : "warn"} />
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-cloud" strokeWidth={2} />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
