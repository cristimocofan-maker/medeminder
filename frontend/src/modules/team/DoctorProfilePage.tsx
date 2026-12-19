import { useQuery } from "@tanstack/react-query";
import { useMobileMenu } from "../../layouts/mobile-menu.context";
import { Select } from "../../shared/ui/select";
import {
  ArrowLeft,
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  MapPin,
  MessageSquare,
  MoreHorizontal,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getDoctorById } from "../doctors/doctors.api";
import { getDoctorSchedules } from "../doctor-schedules/doctor-schedules.api";
// MED-SCHED-REC-001: recurenta programului (săptămânal / la N săptămâni / lunar).
import { describeScheduleRecurrenceRo } from "../doctor-schedules/schedule-occurrence";
import { listAppointments } from "../appointments/appointments.api";
import { listClinicLocations } from "../clinic-locations/clinic-locations.api";
import { Avatar, CardList, FitText, GradientHeader, ListRow, OverlapCard, Pill } from "../../shared/ui/mobile-kit";
// MED-TZ-003: ora României peste tot.
import { roAddDays, roDateKey, roIsoWeekday, roStartOfDay, roTimeKey } from "../../shared/time/ro-time";

/**
 * MED-UI-010, ecranul 4 din mockup: profilul medicului cu taburile
 * General / Program / Programări / Performanță.
 */

const WEEKDAY_LABELS = ["Duminică", "Luni", "Marți", "Miercuri", "Joi", "Vineri", "Sâmbătă"] as const;
const WEEKDAY_SHORT = ["Dum", "Lun", "Mar", "Mie", "Joi", "Vin", "Sâm"] as const;

// MED-TZ-003: zilele și orele se calculează în ora României, nu în fusul telefonului.
const startOfDay = (value: Date): Date => roStartOfDay(value);

const startOfWeek = (value: Date): Date => addDays(startOfDay(value), -(roIsoWeekday(value) - 1));

const addDays = (value: Date, days: number): Date => roAddDays(value, days);

const formatMoney = (value: number): string =>
  new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 0 }).format(value);

const formatTime = (value: string): string => roTimeKey(value);

const shortDate = (value: Date): string =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit" }).format(value);

const longDay = (value: Date): string =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", weekday: "long", day: "2-digit", month: "2-digit" }).format(value);

type Tab = "general" | "program" | "programari" | "performanta";
type RangeKey = "week" | "30d" | "month" | "year";

const RANGES: ReadonlyArray<{ value: RangeKey; label: string }> = [
  { value: "week", label: "Săptămâna aceasta" },
  { value: "30d", label: "Următoarele 30 de zile" },
  { value: "month", label: "Luna aceasta" },
  { value: "year", label: "Anul acesta" },
];

const TABS: ReadonlyArray<{ value: Tab; label: string }> = [
  { value: "general", label: "General" },
  { value: "program", label: "Program" },
  { value: "programari", label: "Programări" },
  { value: "performanta", label: "Performanță" },
];

const statusOf = (confirmation: string, checkedInAt: string | null, appointmentStatus: string) => {
  if (appointmentStatus === "Anulată") {
    return { short: "Anulată", tone: "bad" as const, color: "#9B3B48" };
  }

  if (checkedInAt !== null) {
    return { short: "Sosit", tone: "teal" as const, color: "#087F8D" };
  }

  if (confirmation === "Răspuns DA") {
    return { short: "Confirmată", tone: "ok" as const, color: "#19D6A1" };
  }

  return { short: "În așteptare", tone: "warn" as const, color: "#E39B2E" };
};

export const DoctorProfilePage = (): JSX.Element => {
  const { openMobileMenu } = useMobileMenu();
  const navigate = useNavigate();
  const params = useParams();
  const doctorId = Number(params.doctor_id);
  const [tab, setTabState] = useState<Tab>(() => {
    const requested = new URLSearchParams(window.location.search).get("tab");
    const allowed: Tab[] = ["general", "program", "programari", "performanta"];

    return allowed.includes(requested as Tab) ? (requested as Tab) : "general";
  });
  const setTab = (next: Tab): void => {
    setTabState(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState({}, "", url);
  };
  const [range, setRange] = useState<RangeKey>("week");
  const [menuOpen, setMenuOpen] = useState(false);

  const doctorQuery = useQuery({
    queryKey: ["doctor-profile", doctorId],
    queryFn: () => getDoctorById(doctorId),
    enabled: Number.isFinite(doctorId) && doctorId > 0,
  });

  const schedulesQuery = useQuery({
    queryKey: ["doctor-profile-schedules", doctorId],
    queryFn: () => getDoctorSchedules(doctorId),
    enabled: Number.isFinite(doctorId) && doctorId > 0,
  });

  const locationsQuery = useQuery({
    queryKey: ["doctor-profile-locations"],
    queryFn: listClinicLocations,
    staleTime: 10 * 60_000,
  });

  const rangeWindow = useMemo(() => {
    const today = startOfDay(new Date());

    // MED-UX-072: nicio fereastră implicită să nu pornească din zile deja trecute.
    if (range === "month") {
      const [an, luna] = roDateKey(today).split("-").map(Number);
      const lunaNoua = luna === 12 ? `${an + 1}-01-01` : `${an}-${String(luna + 1).padStart(2, "0")}-01`;

      return { from: today, to: roStartOfDay(lunaNoua) };
    }

    if (range === "year") {
      const an = Number(roDateKey(today).slice(0, 4));

      return { from: today, to: roStartOfDay(`${an + 1}-01-01`) };
    }

    if (range === "30d") {
      return { from: today, to: addDays(today, 30) };
    }

    return { from: today, to: addDays(today, 7) };
  }, [range]);

  const fetchWindow = async (from: Date, to: Date) => {
    const response = await listAppointments({
      page: 1,
      page_size: 300,
      doctor_id: doctorId,
      start_date_time_from: from.toISOString(),
      start_date_time_to: to.toISOString(),
      sort_by: "start_date_time",
      sort_direction: "asc",
    });

    return response.items;
  };

  const appointmentsQuery = useQuery({
    queryKey: ["doctor-profile-appointments", doctorId, range, rangeWindow.from.toISOString()],
    queryFn: () => fetchWindow(rangeWindow.from, rangeWindow.to),
    enabled: Number.isFinite(doctorId) && doctorId > 0,
    staleTime: 60_000,
  });

  const previousQuery = useQuery({
    queryKey: ["doctor-profile-appointments-prev", doctorId, range, rangeWindow.from.toISOString()],
    queryFn: () => {
      const span = rangeWindow.to.getTime() - rangeWindow.from.getTime();

      return fetchWindow(new Date(rangeWindow.from.getTime() - span), rangeWindow.from);
    },
    enabled: Number.isFinite(doctorId) && doctorId > 0,
    staleTime: 5 * 60_000,
  });

  const doctor = doctorQuery.data;
  const schedules = schedulesQuery.data?.schedules ?? [];
  const locations = locationsQuery.data ?? [];
  const appointments = appointmentsQuery.data ?? [];
  const previous = previousQuery.data ?? [];

  const locationName = (locationId: number): string =>
    locations.find((location) => location.location_id === locationId)?.name ?? "—";

  const activeSchedules = schedules.filter((schedule) => schedule.is_active);
  const uniqueLocations = [...new Set(activeSchedules.map((schedule) => schedule.location_id))];
  const activeAppointments = appointments.filter((appointment) => appointment.appointment_status !== "Anulată");
  const previousActive = previous.filter((appointment) => appointment.appointment_status !== "Anulată");
  const uniquePatients = new Set(activeAppointments.map((appointment) => appointment.patient_id)).size;
  const previousPatients = new Set(previousActive.map((appointment) => appointment.patient_id)).size;
  const encashed = activeAppointments.reduce((sum, appointment) => sum + Number(appointment.paid_total ?? 0), 0);
  const previousEncashed = previousActive.reduce((sum, appointment) => sum + Number(appointment.paid_total ?? 0), 0);

  const trend = (current: number, before: number): string | null => {
    if (before <= 0) {
      return current > 0 ? "nou" : null;
    }

    const delta = Math.round(((current - before) / before) * 100);

    return `${delta > 0 ? "+" : ""}${delta}%`;
  };

  const kpis = [
    {
      label: "Programări",
      value: String(activeAppointments.length),
      trend: trend(activeAppointments.length, previousActive.length),
      icon: CalendarPlus,
    },
    {
      label: "Pacienți unici",
      value: String(uniquePatients),
      trend: trend(uniquePatients, previousPatients),
      icon: Users,
    },
    {
      label: "Încasări",
      value: `${formatMoney(encashed)} lei`,
      trend: trend(encashed, previousEncashed),
      icon: Wallet,
    },
  ];

  /** Aceleasi intervale orare, grupate:"Lun, Mie, Vin · 09:00 – 17:00". */
  const locationProgram = useMemo(() => {
    const nameOf = (locationId: number): string =>
      locations.find((location) => location.location_id === locationId)?.name ?? "—";

    return uniqueLocations.map((locationId) => {
      const daySchedules = activeSchedules.filter((schedule) => schedule.location_id === locationId);
      const groups = new Map<string, Set<string>>();

      for (const schedule of daySchedules) {
        const hours = `${schedule.start_time.slice(0, 5)} – ${schedule.end_time.slice(0, 5)}`;
        // MED-SCHED-REC-001: recurenta se scrie langa interval (ex. „la fiecare 2 săptămâni”).
        const recurenta = describeScheduleRecurrenceRo(schedule);
        const simpla =
          (schedule.recurrence_weeks ?? 1) <= 1 &&
          (schedule.recurrence_month_week ?? null) === null &&
          (schedule.recurrence_anchor_date ?? null) === null;
        const cheie = simpla ? hours : `${hours} · ${recurenta}`;
        const days = groups.get(cheie) ?? new Set<string>();
        // schedule.weekday este ISO (1 = luni … 7 = duminică); WEEKDAY_SHORT e indexat cu 0 = duminică.
        days.add(WEEKDAY_SHORT[schedule.weekday % 7]);
        groups.set(cheie, days);
      }

      const text = [...groups.entries()].map(([hours, days]) => `${[...days].join(",")} · ${hours}`).join("|");

      return { locationId, name: nameOf(locationId), text };
    });
  }, [uniqueLocations, activeSchedules, locations]);

  const schedulesByWeekday = useMemo(() => {
    const map = new Map<number, typeof activeSchedules>();

    for (const schedule of activeSchedules) {
      const cheie = schedule.weekday % 7;
      map.set(cheie, [...(map.get(cheie) ?? []), schedule]);
    }

    return map;
  }, [activeSchedules]);

  const groupedAppointments = useMemo(() => {
    const groups = new Map<string, typeof activeAppointments>();

    for (const appointment of activeAppointments) {
      const key = startOfDay(new Date(appointment.start_date_time)).toISOString();
      groups.set(key, [...(groups.get(key) ?? []), appointment]);
    }

    return [...groups.entries()].slice(0, 6);
  }, [activeAppointments]);

  const cancelled = appointments.filter((appointment) => appointment.appointment_status === "Anulată").length;
  const checkedIn = activeAppointments.filter((appointment) => appointment.checked_in_at !== null).length;
  const presenceRate = activeAppointments.length === 0 ? 0 : Math.round((checkedIn / activeAppointments.length) * 100);
  const averageConsult = (() => {
    const durations = activeAppointments
      .filter((appointment) => appointment.in_cabinet_at !== null && appointment.consult_finalized_at !== null)
      .map(
        (appointment) =>
          (new Date(appointment.consult_finalized_at as string).getTime() -
            new Date(appointment.in_cabinet_at as string).getTime()) /
          60_000,
      )
      .filter((value) => value > 0 && value < 480);

    return durations.length === 0
      ? null
      : Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length);
  })();

  const maxWeekdayLoad = Math.max(
    ...[1, 2, 3, 4, 5, 6, 0].map(
      (weekday) => activeAppointments.filter((a) => roIsoWeekday(a.start_date_time) % 7 === weekday).length,
    ),
    1,
  );

  const renderAppointment = (appointment: (typeof activeAppointments)[number]) => {
    const status = statusOf(appointment.confirmation_status, appointment.checked_in_at, appointment.appointment_status);

    return (
      <button
        className="flex w-full items-stretch gap-2.5 px-3 py-2.5 text-left transition active:bg-vteal-100/40"
        key={appointment.appointment_id}
        onClick={() => navigate(`/programari/${appointment.appointment_id}`)}
        type="button"
      >
        <span className="w-[3px] shrink-0 rounded-full" style={{ backgroundColor: status.color }} />
        <span className="w-[38px] shrink-0 pt-0.5 text-[14px] font-normal tabular-nums text-vteal-900">
          {formatTime(appointment.start_date_time)}
        </span>
        <span className="min-w-0 flex-1">
          <FitText
            className="font-normal leading-snug text-ink"
            maxSize={14}
            minSize={9}
            text={appointment.patient_display_name}
          />
          <span className="mt-0.5 flex items-center gap-1">
            <MapPin className="h-2.5 w-2.5 shrink-0 text-subdued" strokeWidth={2} />
            <span className="min-w-0 flex-1">
              <FitText
                className="font-normal leading-snug text-subdued"
                maxSize={14}
                minSize={9}
                text={appointment.location_name ?? "—"}
              />
            </span>
          </span>
        </span>
        <span className="shrink-0 self-center">
          <Pill label={status.short} tone={status.tone} />
        </span>
      </button>
    );
  };

  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-28 lg:max-w-none lg:pb-8">
      <GradientHeader
        onMenu={openMobileMenu}
        eyebrow={doctor?.specialization_display_name ?? "Profil medic"}
        title={`Dr. ${doctor?.doctor_display_name ?? "…"}`}
        subtitle={doctor === undefined ? undefined : doctor.is_active ? "Activ" : "Inactiv"}
        overlap
        action={
          <button
            aria-label="Înapoi la echipă"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/25 bg-white/15 transition active:bg-white/25"
            onClick={() => navigate("/echipa")}
            type="button"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        }
      >
        <div className="mt-3 flex items-center gap-1.5">
          <button
            aria-label="Trimite mesaj"
            className="grid h-8 w-8 place-items-center rounded-full border border-white/25 bg-white/15 text-white transition active:bg-white/25"
            onClick={() => navigate("/mesaje")}
            title="Trimite mesaj"
            type="button"
          >
            <MessageSquare className="h-4 w-4" strokeWidth={1.8} />
          </button>
          <button
            aria-label="Programare nouă"
            className="grid h-8 w-8 place-items-center rounded-full border border-white/25 bg-white/15 text-white transition active:bg-white/25"
            onClick={() => navigate("/programari/nou_1")}
            title="Programare nouă"
            type="button"
          >
            <CalendarPlus className="h-4 w-4" strokeWidth={1.8} />
          </button>

          <div className="relative ml-auto">
            <button
              aria-expanded={menuOpen}
              aria-label="Mai multe acțiuni"
              className="grid h-8 w-8 place-items-center rounded-full border border-white/25 bg-white/15 text-white transition active:bg-white/25"
              onClick={() => setMenuOpen((current) => !current)}
              type="button"
            >
              <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
            </button>
            {menuOpen ? (
              <div className="absolute right-0 top-9 z-20 w-[190px] overflow-hidden rounded-[14px] border border-white/60 bg-white">
                {[
                  { label: "Editează profilul", to: `/doctori/${doctorId}` },
                  { label: "Program săptămânal", to: `/echipa/${doctorId}/program` },
                  { label: "Toate programările", to: "/programari" },
                ].map((item) => (
                  <button
                    className="block w-full whitespace-nowrap border-b border-cloud/60 px-3 py-2.5 text-left text-[14px] font-normal text-gunmetal/85 last:border-b-0 active:bg-vteal-100/50"
                    key={item.to}
                    onClick={() => {
                      setMenuOpen(false);
                      navigate(item.to);
                    }}
                    type="button"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-4 gap-1">
          {TABS.map((option) => (
            <button
              className={`min-h-[30px] rounded-full px-1.5 py-1.5 text-center transition ${
                tab === option.value
                  ? "bg-white text-vteal-800"
                  : "border border-white/25 text-white/85 active:bg-white/15"
              }`}
              key={option.value}
              onClick={() => setTab(option.value)}
              type="button"
            >
              <FitText className="font-normal" maxSize={14} minSize={9} text={option.label} />
            </button>
          ))}
        </div>
      </GradientHeader>

      <div className="relative z-10 -mt-6 px-4 lg:px-6">
        <OverlapCard>
          <div className="flex items-center gap-3">
            <Avatar name={doctor?.doctor_display_name ?? "?"} size="lg" />
            <div className="min-w-0 flex-1">
              <FitText
                className="font-medium leading-snug text-vteal-900"
                maxSize={15}
                minSize={14}
                text={`Dr. ${doctor?.doctor_display_name ?? "…"}`}
              />
              <FitText
                className="mt-0.5 font-normal leading-snug text-subdued"
                maxSize={14}
                minSize={9}
                text={doctor?.specialization_display_name ?? "—"}
              />
              <div className="mt-1.5 flex items-center gap-1.5">
                {doctor === undefined ? null : (
                  <Pill label={doctor.is_active ? "Activ" : "Inactiv"} tone={doctor.is_active ? "ok" : "neutral"} />
                )}
                {uniqueLocations.length > 0 ? <Pill label={`${uniqueLocations.length} locații`} tone="teal" /> : null}
              </div>
            </div>
          </div>
        </OverlapCard>
      </div>

      <div className="mt-3 px-4 lg:px-6">
        <Select
          ariaLabel="Perioadă"
          className="h-[34px] rounded-full border border-cloud bg-white px-3 text-[14px] font-normal text-gunmetal/80"
          icon={<CalendarDays className="h-3.5 w-3.5 shrink-0 text-vteal-600" strokeWidth={1.9} />}
          onChange={(next) => setRange(next as RangeKey)}
          options={RANGES.map((option) => ({ value: option.value, label: option.label }))}
          value={range}
        />
      </div>

      {tab === "general" ? (
        <>
          <div className="mt-3 px-4 lg:px-6">
            <div className="grid grid-cols-3 gap-2">
              {kpis.map((stat) => {
                const Icon = stat.icon;
                const positive = (stat.trend ?? "").startsWith("+") || stat.trend === "nou";

                return (
                  <div className="rounded-[18px] border border-cloud/60 bg-white px-2.5 py-2.5" key={stat.label}>
                    <Icon className="h-3.5 w-3.5 text-vteal-400" strokeWidth={1.8} />
                    <p className="mt-1.5 whitespace-nowrap text-[15px] font-medium leading-none tracking-[-0.03em] text-vteal-900">
                      {stat.value}
                    </p>
                    <span className="mt-1 block">
                      <FitText
                        className="font-normal uppercase tracking-[0.04em] text-subdued"
                        maxSize={14}
                        minSize={9}
                        text={stat.label}
                      />
                    </span>
                    {stat.trend === null ? null : (
                      <p
                        className={`mt-1 flex items-center gap-0.5 whitespace-nowrap text-[14px] font-normal ${
                          positive ? "text-[#0E8F6C]" : "text-bad"
                        }`}
                      >
                        {positive ? (
                          <TrendingUp className="h-2.5 w-2.5" strokeWidth={2.4} />
                        ) : (
                          <TrendingDown className="h-2.5 w-2.5" strokeWidth={2.4} />
                        )}
                        {stat.trend}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-4 px-4 lg:px-6">
            <div className="flex items-center justify-between">
              <p className="text-[14px] font-medium text-vteal-900">Locații active & program</p>
              <button
                className="whitespace-nowrap text-[14px] font-normal text-vteal-600"
                onClick={() => navigate(`/echipa/${doctorId}/program`)}
                type="button"
              >
                Săptămânal
              </button>
            </div>
            <div className="mt-2">
              {locationProgram.length === 0 ? (
                <CardList>
                  <ListRow subtitle="Fără program definit" title="Nicio locație activă" />
                </CardList>
              ) : (
                <CardList>
                  {locationProgram.map((location, index) => (
                    <div className={index === 0 ? "" : "border-t border-vteal-100"} key={location.locationId}>
                      <ListRow
                        leading={
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-vteal-100 text-vteal-700">
                            <MapPin className="h-4 w-4" strokeWidth={1.8} />
                          </span>
                        }
                        onClick={() => navigate(`/echipa/${doctorId}/program`)}
                        subtitle={location.text === "" ? "—" : location.text}
                        title={location.name}
                        trailing={<ChevronRight className="h-4 w-4 shrink-0 text-vteal-300" strokeWidth={2} />}
                      />
                    </div>
                  ))}
                </CardList>
              )}
            </div>
          </div>

          <div className="mt-4 px-4 lg:px-6">
            <div className="flex items-center justify-between">
              <p className="text-[14px] font-medium text-vteal-900">Următoarele programări</p>
              <button
                className="whitespace-nowrap text-[14px] font-normal text-vteal-600"
                onClick={() => setTab("programari")}
                type="button"
              >
                Vezi toate
              </button>
            </div>
            <div className="mt-2">
              {activeAppointments.length === 0 ? (
                <CardList>
                  <ListRow subtitle="Intervalul selectat" title="Nicio programare" />
                </CardList>
              ) : (
                <div className="overflow-hidden rounded-[20px] border border-cloud/70 bg-white">
                  {activeAppointments.slice(0, 4).map((appointment, index) => (
                    <div className={index === 0 ? "" : "border-t border-cloud/60"} key={appointment.appointment_id}>
                      {renderAppointment(appointment)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}

      {tab === "program" ? (
        <div className="mt-4 px-4 lg:px-6">
          <div className="flex items-center justify-between">
            <p className="text-[14px] font-medium text-vteal-900">Program săptămânal</p>
            <button
              className="whitespace-nowrap rounded-full bg-vteal-800 px-3 py-1.5 text-[14px] font-normal text-white"
              onClick={() => navigate(`/echipa/${doctorId}/program`)}
              type="button"
            >
              Administrează
            </button>
          </div>

          <div className="mt-2">
            {activeSchedules.length === 0 ? (
              <CardList>
                <ListRow subtitle="Adaugă program din ecranul săptămânal" title="Fără program activ" />
              </CardList>
            ) : (
              <CardList>
                {[1, 2, 3, 4, 5, 6, 0].map((weekday, index) => {
                  const daySchedules = schedulesByWeekday.get(weekday) ?? [];
                  const isFree = daySchedules.length === 0;

                  return (
                    <div className={index === 0 ? "" : "border-t border-vteal-100"} key={weekday}>
                      <ListRow
                        subtitle={
                          isFree
                            ? "Liber"
                            : daySchedules
                                .map((schedule) => {
                                  const recurenta = describeScheduleRecurrenceRo(schedule);
                                  const simpla =
                                    (schedule.recurrence_weeks ?? 1) <= 1 &&
                                    (schedule.recurrence_month_week ?? null) === null &&
                                    (schedule.recurrence_anchor_date ?? null) === null;

                                  return `${locationName(schedule.location_id)} · ${schedule.start_time.slice(0, 5)} – ${schedule.end_time.slice(0, 5)}${simpla ? "" : ` (${recurenta})`}`;
                                })
                                .join("|")
                        }
                        title={WEEKDAY_LABELS[weekday]}
                        trailing={isFree ? <Pill label="Liber" /> : <Pill label="Programat" tone="teal" />}
                      />
                    </div>
                  );
                })}
              </CardList>
            )}
          </div>
        </div>
      ) : null}

      {tab === "programari" ? (
        <div className="mt-4 space-y-3 px-4 lg:px-6">
          {groupedAppointments.length === 0 ? (
            <CardList>
              <ListRow subtitle="Intervalul selectat" title="Nicio programare" />
            </CardList>
          ) : (
            groupedAppointments.map(([key, items]) => (
              <div key={key}>
                <p className="mb-1.5 text-[14px] font-normal uppercase tracking-[0.05em] text-subdued">
                  {longDay(new Date(key))}
                </p>
                <div className="overflow-hidden rounded-[20px] border border-cloud/70 bg-white">
                  {items.map((appointment, index) => (
                    <div className={index === 0 ? "" : "border-t border-cloud/60"} key={appointment.appointment_id}>
                      {renderAppointment(appointment)}
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === "performanta" ? (
        <div className="mt-4 px-4 lg:px-6">
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: "Rată prezență", value: `${presenceRate}%` },
              { label: "Anulări", value: String(cancelled) },
              { label: "Consult mediu", value: averageConsult === null ? "—" : `${averageConsult} min` },
              {
                label: "Încasat / programare",
                value:
                  activeAppointments.length === 0
                    ? "0 lei"
                    : `${formatMoney(Math.round(encashed / activeAppointments.length))} lei`,
              },
            ].map((item) => (
              <div className="rounded-[18px] border border-cloud/60 bg-white px-3 py-2.5" key={item.label}>
                <p className="whitespace-nowrap text-[17px] font-medium leading-none tracking-[-0.03em] text-vteal-900">
                  {item.value}
                </p>
                <span className="mt-1 block">
                  <FitText
                    className="font-normal uppercase tracking-[0.05em] text-subdued"
                    maxSize={14}
                    minSize={9}
                    text={item.label}
                  />
                </span>
              </div>
            ))}
          </div>

          <div className="mt-3 rounded-[18px] border border-cloud/60 bg-white p-3.5">
            <p className="text-[14px] font-normal text-vteal-900">Încărcare pe zile</p>
            <div className="mt-3 flex items-end justify-between gap-1.5">
              {[1, 2, 3, 4, 5, 6, 0].map((weekday) => {
                const load = activeAppointments.filter(
                  (appointment) => roIsoWeekday(appointment.start_date_time) % 7 === weekday,
                ).length;

                return (
                  <div className="flex min-w-0 flex-1 flex-col items-center gap-1" key={weekday}>
                    <span className="text-[14px] font-normal tabular-nums text-subdued">{load}</span>
                    <span
                      className="w-full rounded-t-[6px] bg-[linear-gradient(180deg,#19D6A1,#087F8D)]"
                      style={{ height: `${Math.max(4, (load / maxWeekdayLoad) * 56)}px` }}
                    />
                    <span className="text-[14px] font-normal uppercase text-subdued">
                      {WEEKDAY_SHORT[weekday].slice(0, 2)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-3 rounded-[18px] border border-cloud/60 bg-white p-3.5">
            <p className="text-[14px] font-normal text-vteal-900">Program vs. încărcare</p>
            <p className="mt-1 text-[14px] leading-snug text-subdued">
              {activeSchedules.length === 0
                ? "Medicul nu are program definit, deci nu se poate calcula gradul de ocupare."
                : `${activeSchedules.length} intervale pe săptămână în ${uniqueLocations.length} ${
                    uniqueLocations.length === 1 ? "locație" : "locații"
                  }, ${activeAppointments.length} programări în intervalul selectat.`}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
};
