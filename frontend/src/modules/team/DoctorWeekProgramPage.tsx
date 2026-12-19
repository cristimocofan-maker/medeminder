import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMobileMenu } from "../../layouts/mobile-menu.context";
import { Select } from "../../shared/ui/select";
import { ArrowLeft, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Info, MapPin, Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getDoctorById } from "../doctors/doctors.api";
import {
  deleteDoctorSchedule,
  getDoctorSchedules,
  upsertDoctorSchedule,
} from "../doctor-schedules/doctor-schedules.api";
// MED-SCHED-REC-001: programul se afiseaza doar in zilele in care chiar are loc.
import { describeScheduleRecurrenceRo, scheduleOccursOn } from "../doctor-schedules/schedule-occurrence";
import { listClinicLocations } from "../clinic-locations/clinic-locations.api";
import { CardList, FitText, GradientHeader, ListRow } from "../../shared/ui/mobile-kit";
// MED-TZ-003: ora României peste tot.
import { roAddDays, roDateKey, roIsoWeekday, roStartOfDay } from "../../shared/time/ro-time";

/**
 * MED-UI-010, ecranul 5 din mockup: programul săptămânal pe locații, cu legendă
 * colorată, intervale orare pe fiecare zi și rezumat (ore / locații / zile).
 */

const WEEKDAY_FULL = ["Duminică", "Luni", "Marți", "Miercuri", "Joi", "Vineri", "Sâmbătă"] as const;

/** Culori distincte pentru legenda locațiilor (teal / mov / portocaliu / albastru). */
const LOCATION_TONES = [
  { bg: "#E4F4F2", text: "#0B4F58", dot: "#087F8D" },
  { bg: "#EFE9F8", text: "#5B3A82", dot: "#7C5BB0" },
  { bg: "#FDF1DE", text: "#8A5A12", dot: "#E39B2E" },
  { bg: "#E7F0FB", text: "#1D5C86", dot: "#3C82BE" },
  { bg: "#FBE9EC", text: "#9B3B48", dot: "#C2636F" },
] as const;

// MED-TZ-003: zilele se calculează în ora României, nu în fusul telefonului.
const startOfWeek = (value: Date): Date => roAddDays(roStartOfDay(value), -(roIsoWeekday(value) - 1));

const addDays = (value: Date, days: number): Date => roAddDays(value, days);

const minutesBetween = (start: string, end: string): number => {
  const [startHour, startMinute] = start.split(":").map(Number);
  const [endHour, endMinute] = end.split(":").map(Number);

  return endHour * 60 + endMinute - (startHour * 60 + startMinute);
};

const hoursLabel = (minutes: number): string => `${Math.round((minutes / 60) * 10) / 10}h`;

const dayDate = (value: Date): string =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", weekday: "short", day: "2-digit", month: "2-digit" }).format(value);

/** Data „YYYY-MM-DD” (ora României) pentru regula de recurenta (aceeasi ca in backend). */
const toIsoDateValue = (value: Date): string => roDateKey(value);

/** Ziua saptamanii ISO (1 = luni … 7 = duminica), cum o asteapta API-ul. */
const isoWeekdayOfDate = (value: Date): number => roIsoWeekday(value);

export const DoctorWeekProgramPage = (): JSX.Element => {
  const { openMobileMenu } = useMobileMenu();
  const navigate = useNavigate();
  const params = useParams();
  const queryClient = useQueryClient();
  const doctorId = Number(params.doctor_id);

  const [weekOffset, setWeekOffset] = useState(0);
  const [hiddenLocations, setHiddenLocations] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<{ weekday: number; locationId: number } | null>(null);
  const [form, setForm] = useState({ start: "09:00", end: "14:00" });
  const [error, setError] = useState<string | null>(null);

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

  const schedules = schedulesQuery.data?.schedules ?? [];
  const locations = locationsQuery.data ?? [];
  const doctor = doctorQuery.data;

  const toneOf = (locationId: number): (typeof LOCATION_TONES)[number] => {
    const index = locations.findIndex((location) => location.location_id === locationId);

    return LOCATION_TONES[(index < 0 ? 0 : index) % LOCATION_TONES.length];
  };

  const days = useMemo(() => {
    // MED-UX-072: săptămîna curentă (offset 0) pornește de AZI — fără zile deja trecute;
    // săptămînile din trecut / viitor rămîn luni → duminică.
    const azi = roStartOfDay(new Date());
    const inceput = weekOffset === 0 ? azi : addDays(startOfWeek(azi), weekOffset * 7);

    return Array.from({ length: 7 }, (_value, index) => {
      const date = addDays(inceput, index);

      return { weekday: roIsoWeekday(date) % 7, date };
    });
  }, [weekOffset]);

  /** Locațiile care apar în programul medicului (nu toate locațiile clinicii). */
  const doctorLocationIds = useMemo(
    () => [...new Set(schedules.filter((schedule) => schedule.is_active).map((schedule) => schedule.location_id))],
    [schedules],
  );

  const enabledLocationIds = doctorLocationIds.filter((locationId) => !hiddenLocations.has(locationId));

  const visibleSchedules = schedules.filter(
    (schedule) => schedule.is_active && enabledLocationIds.includes(schedule.location_id),
  );

  // MED-SCHED-REC-001: sumarul se face pe zilele din saptamana afisata, dupa recurenta fiecarui program.
  const weekSchedules = visibleSchedules.filter((schedule) =>
    days.some((day) => scheduleOccursOn(schedule, toIsoDateValue(day.date))),
  );
  const weeklyMinutes = weekSchedules.reduce(
    (sum, schedule) => sum + minutesBetween(schedule.start_time, schedule.end_time),
    0,
  );
  const workingDays = new Set(weekSchedules.map((schedule) => schedule.weekday)).size;

  const locationName = (locationId: number): string =>
    locations.find((location) => location.location_id === locationId)?.name ?? "—";

  /** MED-UX-107: durata consultației nu se mai scrie 30 hardcodat; se păstrează valoarea reală. */
  const durationFor = (weekday: number, locationId: number): number | null => {
    const existent = schedules.find((item) => item.weekday === weekday && item.location_id === locationId);

    if (existent !== undefined) {
      return existent.appointment_duration_minutes;
    }

    const altProgram = schedules.find((item) => item.is_active) ?? schedules[0];

    return altProgram?.appointment_duration_minutes ?? null;
  };

  const saveMutation = useMutation({
    mutationFn: async (input: {
      weekday: number;
      locationId: number;
      start: string;
      end: string;
      durationMinutes: number;
    }) =>
      upsertDoctorSchedule(doctorId, input.weekday, {
        location_id: input.locationId,
        start_time: input.start,
        end_time: input.end,
        appointment_duration_minutes: input.durationMinutes,
        is_active: true,
      }),
    onSuccess: async () => {
      setEditing(null);
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ["doctor-profile-schedules", doctorId] });
    },
    onError: () => setError("Nu am putut salva intervalul. Încearcă din nou."),
  });

  const deleteMutation = useMutation({
    mutationFn: async (input: { weekday: number; locationId: number }) =>
      deleteDoctorSchedule(doctorId, input.weekday, input.locationId),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ["doctor-profile-schedules", doctorId] });
    },
    onError: () => setError("Nu am putut șterge intervalul. Încearcă din nou."),
  });

  const submitInterval = (): void => {
    if (editing === null) {
      return;
    }

    if (form.start >= form.end) {
      setError("Ora de sfârșit trebuie să fie după ora de început.");
      return;
    }

    const durata = durationFor(editing.weekday, editing.locationId);

    if (durata === null) {
      setError("Durata consultației nu este setată. Deschide „Program pe zile” și alege durata.");
      return;
    }

    setError(null);
    saveMutation.mutate({
      weekday: editing.weekday,
      locationId: editing.locationId,
      start: form.start,
      end: form.end,
      durationMinutes: durata,
    });
  };

  const rangeFormatter = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit", year: "numeric" });
  const rangeLabel = `${rangeFormatter.format(days[0].date)} – ${rangeFormatter.format(days[6].date)}`;

  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-32 lg:max-w-none lg:pb-28">
      <GradientHeader
        onMenu={openMobileMenu}
        eyebrow={doctor?.specialization_display_name ?? "Program"}
        title={`Dr. ${doctor?.doctor_display_name ?? "…"}`}
        subtitle="Programul săptămânal"
        overlap
        action={
          <button
            aria-label="Înapoi la profil"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/25 bg-white/15 transition active:bg-white/25"
            onClick={() => navigate(`/echipa/${doctorId}`)}
            type="button"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        }
      >
        <div className="mt-3 grid grid-cols-4 gap-1">
          {[
            { label: "General", to: `/echipa/${doctorId}?tab=general` },
            { label: "Program", to: null },
            { label: "Programări", to: `/echipa/${doctorId}?tab=programari` },
            { label: "Performanță", to: `/echipa/${doctorId}?tab=performanta` },
          ].map((option) => (
            <button
              className={`min-h-[30px] rounded-full px-1.5 py-1.5 text-center transition ${
                option.to === null
                  ? "bg-white text-vteal-800"
                  : "border border-white/25 text-white/85 active:bg-white/15"
              }`}
              key={option.label}
              onClick={() => {
                if (option.to !== null) {
                  navigate(option.to);
                }
              }}
              type="button"
            >
              <FitText className="font-normal" maxSize={14} minSize={9} text={option.label} />
            </button>
          ))}
        </div>

        <div className="mt-2.5 flex items-center justify-between rounded-[14px] border border-white/20 bg-white/12 px-1.5 py-1 ">
          <button
            aria-label="Săptămâna anterioară"
            className="grid h-7 w-7 place-items-center rounded-full text-white transition active:bg-white/20"
            onClick={() => setWeekOffset((current) => current - 1)}
            type="button"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-0 flex-1 px-1">
            <FitText className="text-center font-normal text-white" maxSize={14} minSize={9} text={rangeLabel} />
          </span>
          <button
            aria-label="Săptămâna următoare"
            className="grid h-7 w-7 place-items-center rounded-full text-white transition active:bg-white/20"
            onClick={() => setWeekOffset((current) => current + 1)}
            type="button"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </GradientHeader>

      <div className="relative z-10 -mt-6 px-4 lg:px-6">
        <div className="rounded-[18px] border border-white/60 bg-white p-2.5 ">
          <div className="flex items-center justify-between">
            <p className="text-[14px] font-normal uppercase tracking-[0.1em] text-subdued">Legendă locații</p>
            <Info className="h-3.5 w-3.5 text-subdued" strokeWidth={1.8} />
          </div>
          <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {doctorLocationIds.length === 0 ? (
              <span className="whitespace-nowrap text-[14px] font-normal text-subdued">Nicio locație în program</span>
            ) : (
              doctorLocationIds.map((locationId) => {
                const tone = toneOf(locationId);
                const visible = !hiddenLocations.has(locationId);

                return (
                  <button
                    aria-pressed={visible}
                    className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[14px] font-normal transition"
                    key={locationId}
                    onClick={() =>
                      setHiddenLocations((current) => {
                        const next = new Set(current);

                        if (next.has(locationId)) {
                          next.delete(locationId);
                        } else {
                          next.add(locationId);
                        }

                        return next;
                      })
                    }
                    style={{
                      backgroundColor: visible ? tone.bg : "#FFFFFF",
                      color: visible ? tone.text : "rgba(44,54,58,0.55)",
                      borderColor: visible ? tone.dot : "#DCE6E6",
                    }}
                    type="button"
                  >
                    <MapPin className="h-3 w-3" strokeWidth={2.2} />
                    {locationName(locationId)}
                    {visible ? <Check className="h-3 w-3" strokeWidth={2.6} /> : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      <div className="mt-3 px-4 lg:px-6">
        <CardList>
          {days.map((day, index) => {
            const isoTai = isoWeekdayOfDate(day.date);
            // MED-SCHED-REC-001: apare doar in zilele in care programul chiar are loc
            // (săptămânal / din N în N săptămâni / lunar), nu in fiecare aceeasi zi a săptămânii.
            const daySchedules = visibleSchedules.filter((schedule) => scheduleOccursOn(schedule, toIsoDateValue(day.date)));
            const isToday = roDateKey(day.date) === roDateKey(new Date());
            const isEditingDay = editing !== null && editing.weekday === isoTai;
            const addLocationId = enabledLocationIds[0] ?? doctorLocationIds[0];

            return (
              <div className={index === 0 ? "" : "border-t border-vteal-100"} key={day.weekday}>
                <div className="px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-[68px] shrink-0 whitespace-nowrap text-[14px] font-normal ${
                        isToday ? "text-vteal-800" : "text-ink"
                      }`}
                    >
                      {dayDate(day.date)}
                    </span>

                    {daySchedules.length === 0 ? (
                      <>
                        <span className="flex min-w-0 flex-1 items-center gap-1">
                          <CalendarDays className="h-3 w-3 shrink-0 text-subdued" strokeWidth={2} />
                          <span className="min-w-0">
                            <FitText className="font-normal text-subdued" maxSize={14} minSize={9} text="Liber" />
                          </span>
                        </span>
                        <span className="shrink-0 text-[14px] font-normal text-subdued">–</span>
                      </>
                    ) : (
                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        {[...new Set(daySchedules.map((schedule) => schedule.location_id))].map((locationId) => {
                          const tone = toneOf(locationId);

                          return (
                            <span
                              className="flex min-w-0 items-center gap-1 rounded-full px-2 py-1"
                              key={locationId}
                              style={{ backgroundColor: tone.bg, color: tone.text }}
                            >
                              <MapPin className="h-2.5 w-2.5 shrink-0" strokeWidth={2.4} />
                              <span className="min-w-0">
                                <FitText
                                  className="font-normal"
                                  maxSize={14}
                                  minSize={9}
                                  text={locationName(locationId)}
                                />
                              </span>
                            </span>
                          );
                        })}
                      </span>
                    )}

                    <button
                      aria-label={`Adaugă interval ${WEEKDAY_FULL[day.weekday]}`}
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-vteal-300 text-vteal-700 transition active:bg-vteal-100"
                      onClick={() => {
                        if (addLocationId === undefined) {
                          setError("Nu există nicio locație activă pentru această clinică.");
                          return;
                        }

                        setError(null);
                        setEditing({ weekday: isoWeekdayOfDate(day.date), locationId: addLocationId });
                      }}
                      type="button"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={2.6} />
                    </button>
                  </div>

                  {isEditingDay ? (
                    <div className="mt-2 rounded-[12px] border border-vteal-300 bg-white p-2.5">
                      <Select
                        ariaLabel="Locație"
                        className="w-full rounded-lg border border-cloud px-2 py-1.5 text-[14px] font-normal text-gunmetal"
                        onChange={(next) => setEditing({ weekday: isoTai, locationId: Number(next) })}
                        options={(enabledLocationIds.length > 0 ? enabledLocationIds : doctorLocationIds).map(
                          (locationId) => ({ value: String(locationId), label: locationName(locationId) }),
                        )}
                        value={String(editing.locationId)}
                      />
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          aria-label="Ora de început"
                          className="w-full rounded-lg border border-cloud px-2 py-1.5 text-[14px] font-normal tabular-nums text-gunmetal"
                          onChange={(event) => setForm((current) => ({ ...current, start: event.target.value }))}
                          type="time"
                          value={form.start}
                        />
                        <span className="text-[14px] font-normal text-subdued">–</span>
                        <input
                          aria-label="Ora de sfârșit"
                          className="w-full rounded-lg border border-cloud px-2 py-1.5 text-[14px] font-normal tabular-nums text-gunmetal"
                          onChange={(event) => setForm((current) => ({ ...current, end: event.target.value }))}
                          type="time"
                          value={form.end}
                        />
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          className="flex-1 whitespace-nowrap rounded-lg bg-vteal-800 px-3 py-1.5 text-[14px] font-normal text-white disabled:opacity-60"
                          disabled={saveMutation.isPending}
                          onClick={submitInterval}
                          type="button"
                        >
                          {saveMutation.isPending ? "Se salvează…" : "Salvează"}
                        </button>
                        <button
                          className="whitespace-nowrap rounded-lg border border-cloud px-3 py-1.5 text-[14px] font-normal text-gunmetal/70"
                          onClick={() => {
                            setEditing(null);
                            setError(null);
                          }}
                          type="button"
                        >
                          Renunță
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {daySchedules.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {daySchedules.map((schedule) => {
                        const tone = toneOf(schedule.location_id);

                        const recurenta = describeScheduleRecurrenceRo(schedule);
                        const esteRecurentaSimpla =
                          (schedule.recurrence_weeks ?? 1) <= 1 &&
                          (schedule.recurrence_month_week ?? null) === null &&
                          (schedule.recurrence_anchor_date ?? null) === null;

                        return (
                          <button
                            aria-label={`Șterge intervalul ${schedule.start_time.slice(0, 5)} – ${schedule.end_time.slice(0, 5)} din ${locationName(schedule.location_id)}`}
                            className="flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[14px] font-normal tabular-nums transition"
                            key={schedule.doctor_schedule_id}
                            onClick={() =>
                              deleteMutation.mutate({ weekday: schedule.weekday, locationId: schedule.location_id })
                            }
                            style={{ backgroundColor: `${tone.dot}1A`, color: tone.text }}
                            title={`Se repetă: ${recurenta}`}
                            type="button"
                          >
                            <Clock3 className="h-2.5 w-2.5" strokeWidth={2.4} />
                            {schedule.start_time.slice(0, 5)} – {schedule.end_time.slice(0, 5)}
                            {esteRecurentaSimpla ? null : ` · ${recurenta}`}
                            <X className="h-2.5 w-2.5" strokeWidth={2.8} />
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </CardList>

        {error === null ? null : (
          <p className="mt-2 rounded-[12px] bg-[#FBE9EC] px-3 py-2 text-[14px] font-normal text-[#9B3B48]">{error}</p>
        )}
      </div>

      <div className="mt-3 px-4 lg:px-6">
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "Total ore", value: hoursLabel(weeklyMinutes), icon: Clock3 },
            { label: "Locații", value: String(enabledLocationIds.length), icon: MapPin },
            { label: "Zile de lucru", value: String(workingDays), icon: CalendarDays },
          ].map((item) => {
            const Icon = item.icon;

            return (
              <div className="rounded-[16px] border border-cloud/60 bg-white px-2.5 py-2 text-center" key={item.label}>
                <Icon className="mx-auto h-3 w-3 text-vteal-400" strokeWidth={2} />
                <p className="mt-1 whitespace-nowrap text-[15px] font-medium leading-none text-vteal-900">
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
            );
          })}
        </div>
      </div>

      <div className="mt-3 px-4 lg:px-6">
        <CardList>
          <ListRow
            subtitle="Se numără doar zilele din săptămâna afișată, cu locațiile active în legendă"
            title="Program recurent: săptămânal, la N săptămâni sau lunar"
          />
        </CardList>
      </div>
    </div>
  );
};
