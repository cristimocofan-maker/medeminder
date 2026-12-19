import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { listAppointments } from "../../appointments/appointments.api";
import { getDoctorSchedules } from "../../doctor-schedules/doctor-schedules.api";
// MED-SCHED-REC-001 / MED-SCHED-NWD-001 / MED-SCHED-OFF-001: recurenta programului,
// zilele nelucratoare ale clinicii si zilele libere ale medicului.
import { scheduleOccursOn } from "../../doctor-schedules/schedule-occurrence";
import { buildNonWorkingCalendar, getNonWorkingDays } from "../../doctor-schedules/non-working-days.api";
import { getDoctorDaysOff } from "../../doctor-schedules/doctor-days-off.api";

interface FollowUpDateFieldProps {
  doctorId: number | null;
  onChange: (isoDate: string) => void;
  onChangeTime: (time: string) => void;
  value: string;
  valueTime: string;
}

const WEEKDAY_LABELS = ["Dum", "Lun", "Mar", "Mie", "Joi", "Vin", "Sâm"];

const toIsoDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

const parseIsoDate = (value: string): Date => {
  if (value.trim() === "") {
    return new Date();
  }

  const parsed = new Date(`${value}T00:00:00`);

  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
};

const addDays = (date: Date, days: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);

  return next;
};

const formatLongDate = (value: string): string => {
  if (value.trim() === "") {
    return "-";
  }

  return new Intl.DateTimeFormat("ro-RO", { day: "2-digit", month: "2-digit", year: "numeric" }).format(
    parseIsoDate(value),
  );
};

const minutesFromTime = (value: string): number => {
  const [hours, minutes] = value.split(":").map(Number);

  return hours * 60 + minutes;
};

/** Intervalele orare ale medicului pentru o zi, cu orele deja ocupate marcate. */
const buildDaySlots = (
  startTime: string,
  endTime: string,
  durationMinutes: number,
  busyRanges: Array<{ start: number; end: number }>,
): Array<{ label: string; isBusy: boolean }> => {
  const start = minutesFromTime(startTime);
  const end = minutesFromTime(endTime);
  const step = durationMinutes > 0 ? durationMinutes : 30;
  const slots: Array<{ label: string; isBusy: boolean }> = [];

  for (let cursor = start; cursor + step <= end; cursor += step) {
    const isBusy = busyRanges.some((range) => cursor < range.end && cursor + step > range.start);
    const hours = String(Math.floor(cursor / 60)).padStart(2, "0");
    const minutes = String(cursor % 60).padStart(2, "0");

    slots.push({ label: `${hours}:${minutes}`, isBusy });
  }

  return slots;
};

/**
 * MED-FOLLOWUP-001: alegerea datei de revenire fara calendar nativ -
 * ziua curenta +- 3 zile, plus programul real al medicului pentru ziua aleasa.
 */
export const FollowUpDateField = ({
  doctorId,
  onChange,
  onChangeTime,
  value,
  valueTime,
}: FollowUpDateFieldProps): JSX.Element => {
  const anchorDate = parseIsoDate(value);
  const stripDays = useMemo(() => {
    const base = parseIsoDate(value);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return Array.from({ length: 7 }, (_, index) => {
      const date = addDays(base, index - 3);

      return {
        iso: toIsoDate(date),
        isToday: toIsoDate(date) === toIsoDate(today),
        label: WEEKDAY_LABELS[date.getDay()],
        dayNumber: String(date.getDate()).padStart(2, "0"),
        monthLabel: String(date.getMonth() + 1).padStart(2, "0"),
      };
    });
  }, [value]);

  const selectedIso = value;
  const doctorSchedulesQuery = useQuery({
    queryKey: ["doctor-schedules", doctorId],
    queryFn: async () => getDoctorSchedules(doctorId as number),
    enabled: doctorId !== null,
  });

  const dayAppointmentsQuery = useQuery({
    queryKey: ["follow-up-day-appointments", doctorId, selectedIso],
    queryFn: async () =>
      listAppointments({
        page: 1,
        page_size: 100,
        doctor_id: doctorId as number,
        start_date_time_from: `${selectedIso}T00:00:00`,
        start_date_time_to: `${selectedIso}T23:59:59`,
        sort_by: "start_date_time",
        sort_direction: "asc",
      }),
    enabled: doctorId !== null && selectedIso.trim() !== "",
  });

  // MED-SCHED-NWD-001 / MED-SCHED-OFF-001: zilele inchise ale clinicii si zilele libere ale medicului.
  const nonWorkingDaysQuery = useQuery({
    queryKey: ["non-working-days", selectedIso, selectedIso],
    queryFn: async () => getNonWorkingDays(selectedIso, selectedIso),
    enabled: doctorId !== null && selectedIso.trim() !== "",
  });
  const nonWorkingCalendar = useMemo(
    () => buildNonWorkingCalendar(nonWorkingDaysQuery.data),
    [nonWorkingDaysQuery.data],
  );

  const doctorDaysOffQuery = useQuery({
    queryKey: ["doctor-days-off", doctorId, selectedIso, selectedIso],
    queryFn: async () => getDoctorDaysOff(doctorId as number, selectedIso, selectedIso),
    enabled: doctorId !== null && selectedIso.trim() !== "",
  });
  const ziLibera = (doctorDaysOffQuery.data?.days.length ?? 0) > 0;

  const scheduleForDay = useMemo(() => {
    if (selectedIso.trim() === "" || doctorSchedulesQuery.data === undefined) {
      return null;
    }

    const weekday = parseIsoDate(selectedIso).getDay();

    return (
      doctorSchedulesQuery.data.schedules.find(
        (schedule) =>
          schedule.is_active &&
          Number(schedule.weekday) % 7 === weekday &&
          // MED-SCHED-REC-001: programul trebuie sa aiba loc in ziua concretă.
          scheduleOccursOn(schedule, selectedIso),
      ) ?? null
    );
  }, [doctorSchedulesQuery.data, selectedIso]);

  const busyRanges = useMemo(() => {
    return (dayAppointmentsQuery.data?.items ?? []).map((appointment) => {
      const start = new Date(appointment.start_date_time);
      const end = new Date(appointment.end_date_time);

      return {
        start: start.getHours() * 60 + start.getMinutes(),
        end: end.getHours() * 60 + end.getMinutes(),
      };
    });
  }, [dayAppointmentsQuery.data?.items]);

  const daySlots = useMemo(() => {
    if (
      scheduleForDay === null ||
      ziLibera ||
      nonWorkingCalendar.isClosed(selectedIso, scheduleForDay.location_id ?? null)
    ) {
      return [];
    }

    return buildDaySlots(
      scheduleForDay.start_time.slice(0, 5),
      scheduleForDay.end_time.slice(0, 5),
      scheduleForDay.appointment_duration_minutes,
      busyRanges,
    );
  }, [busyRanges, nonWorkingCalendar, scheduleForDay, selectedIso, ziLibera]);

  const freeSlots = daySlots.filter((slot) => !slot.isBusy);

  return (
    <div className="rounded-xl border border-[#E9ECE5] bg-[#F7F8F4] p-2.5">
      <div className="flex items-center gap-2">
        <CalendarDays className="h-4 w-4 text-[#0F4C5C]" />
        <p className="text-[14px] font-normal text-[#2B3438]">Revenire la control</p>
      </div>

      <div className="mt-2 flex items-center gap-1.5">
        <button
          className="rounded-lg border border-[#E3E5DE] bg-white px-1.5 py-1 text-[#5C6A6E] transition hover:bg-[#F4F6F0]"
          onClick={() => onChange(toIsoDate(addDays(anchorDate, -7)))}
          title="Săptămâna anterioară"
          type="button"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>

        <div className="grid min-w-0 flex-1 grid-cols-7 gap-1">
          {stripDays.map((day) => {
            const isSelected = day.iso === selectedIso;

            return (
              <button
                className={`rounded-lg border px-1 py-1.5 text-center transition ${isSelected ? "border-primary bg-primary text-white" : "border-[#E3E5DE] bg-white text-[#2B3438] hover:bg-[#F4F6F0]"}`}
                key={day.iso}
                onClick={() => {
                  onChange(day.iso);
                  onChangeTime("");
                }}
                type="button"
              >
                <span
                  className={`block text-[14px] font-normal uppercase ${isSelected ? "text-white/80" : "text-[#6E8189]"}`}
                >
                  {day.label}
                </span>
                <span className="block text-[14px] font-medium leading-5">{day.dayNumber}</span>
                <span className={`block text-[14px] ${isSelected ? "text-white/70" : "text-[#8B9A9C]"}`}>
                  {day.monthLabel}
                </span>
              </button>
            );
          })}
        </div>

        <button
          className="rounded-lg border border-[#E3E5DE] bg-white px-1.5 py-1 text-[#5C6A6E] transition hover:bg-[#F4F6F0]"
          onClick={() => onChange(toIsoDate(addDays(anchorDate, 7)))}
          title="Săptămâna următoare"
          type="button"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <p className="mt-1.5 text-[14px] font-normal text-[#5C6A6E]">
        Control propus: {formatLongDate(value)}
        {valueTime !== "" ? `, ora ${valueTime}` : ""}
      </p>

      <div className="mt-2 rounded-lg border border-[#E3E5DE] bg-white p-2">
        <p className="text-[14px] font-normal uppercase tracking-[0.12em] text-[#6E8189]">
          Orarul medicului în ziua aleasă
        </p>

        {doctorId === null ? (
          <p className="mt-1 text-[14px] text-[#5C6A6E]">Nu există medic pe programare.</p>
        ) : doctorSchedulesQuery.isLoading ? (
          <p className="mt-1 text-[14px] text-[#5C6A6E]">Se încarcă orarul...</p>
        ) : scheduleForDay === null ? (
          <p className="mt-1 text-[14px] text-[#5C6A6E]">Medicul nu are program în această zi. Alege altă zi.</p>
        ) : (
          <>
            <p className="mt-1 text-[14px] font-normal text-[#2B3438]">
              {scheduleForDay.start_time.slice(0, 5)}–{scheduleForDay.end_time.slice(0, 5)} · {freeSlots.length}{" "}
              intervale libere din {daySlots.length}
            </p>
            <div className="mt-1.5 flex max-h-[84px] flex-wrap gap-1 overflow-y-auto">
              {daySlots.map((slot) => {
                const isSelected = valueTime === slot.label;

                return (
                  <button
                    className={`rounded-md border px-1.5 py-0.5 text-[14px] font-normal transition ${slot.isBusy ? "cursor-not-allowed border-[#E9ECE5] bg-[#F7F8F4] text-[#A9B6B6]" : isSelected ? "border-primary bg-primary text-white" : "border-[#E3E5DE] bg-white text-[#2B3438] hover:bg-[#F4F6F0]"}`}
                    disabled={slot.isBusy}
                    key={slot.label}
                    onClick={() => onChangeTime(isSelected ? "" : slot.label)}
                    title={slot.isBusy ? "Interval ocupat" : "Alege ora controlului"}
                    type="button"
                  >
                    {slot.label}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
