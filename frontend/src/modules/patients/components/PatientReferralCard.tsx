import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarPlus, ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiClient } from "../../../api/client";
import type { ApiSuccessResponse, PaginatedResponse } from "../../../shared/types/api";
import { getDoctorSchedules } from "../../doctor-schedules/doctor-schedules.api";
import type { DoctorScheduleDay } from "../../doctor-schedules/doctor-schedules.types";
// MED-SCHED-REC-001 / MED-SCHED-NWD-001 / MED-SCHED-OFF-001: recurenta programului,
// zilele nelucratoare ale clinicii si zilele libere ale medicului.
import { scheduleOccursOn } from "../../doctor-schedules/schedule-occurrence";
import { buildNonWorkingCalendar, getNonWorkingDays } from "../../doctor-schedules/non-working-days.api";
import { getDoctorDaysOff } from "../../doctor-schedules/doctor-days-off.api";
import { listDoctors, listSpecializationOptions } from "../../doctors/doctors.api";
import type { DoctorListItem } from "../../doctors/doctors.types";
import type { AppointmentListItem } from "../../appointments/appointments.types";
import { getSpecializationTheme } from "../../specializations/components/specialization-theme";
// MED-TZ-003: ora României peste tot.
import { roAddDays, roDateKey, roIsoWeekday, roStartOfDay } from "../../../shared/time/ro-time";

interface PatientReferralCardProps {
  initialDoctorId?: number | null;
  initialSpecializationId?: number | null;
  prefillPatientId?: number | null;
  onSelectReferralTarget?:
    | ((target: {
        doctorId: number;
        end: string;
        patientId: number | null;
        specializationId: number | null;
        start: string;
      }) => void)
    | null;
  subtitle?: string;
  title?: string;
}

interface LocalSlotItem {
  dayLabel: string;
  dayValue: string;
  end: string;
  start: string;
  timeLabel: string;
}

interface AvailabilityDay {
  value: string;
  title: string;
  display: string;
  dayNumber: string;
  fullLabel: string;
  allSlots: Array<{ start: string; end: string; label: string }>;
  availableSlots: Array<{ start: string; end: string; label: string }>;
  schedule: DoctorScheduleDay | null;
  isToday: boolean;
}

type AvailabilityViewMode = "week" | "month";

const availabilityWeekdayFormatter = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest",
  weekday: "long",
  day: "2-digit",
  month: "2-digit",
});

const availabilityWeekdayOnlyFormatter = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest",
  weekday: "long",
});

const availabilityDayMonthFormatter = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest",
  day: "2-digit",
  month: "2-digit",
});

const availabilityFullDateFormatter = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest",
  weekday: "long",
  day: "2-digit",
  month: "2-digit",
});

const availabilityPeriodLabelFormatter = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest",
  day: "2-digit",
  month: "2-digit",
});

const loadAllPages = async <TItem,>(
  path: string,
  baseParams: Record<string, string | number | boolean>,
): Promise<TItem[]> => {
  const pageSize = 100;
  let page = 1;
  let items: TItem[] = [];
  let totalCount = 0;

  do {
    const response = await apiClient.get<ApiSuccessResponse<PaginatedResponse<TItem>>>(path, {
      params: {
        ...baseParams,
        page,
        page_size: pageSize,
      },
    });

    items = items.concat(response.data.data.items);
    totalCount = response.data.data.total_count;
    page += 1;
  } while (items.length < totalCount);

  return items;
};

// MED-TZ-003: zilele se calculează în ora României, nu în fusul telefonului.
const getStartOfDay = (date: Date): Date => roStartOfDay(date);

const addDays = (date: Date, amount: number): Date => roAddDays(date, amount);

const toDateValue = (date: Date): string => roDateKey(date);

const capitalizeText = (value: string): string => {
  if (value.length === 0) {
    return value;
  }

  return value.charAt(0).toUpperCase() + value.slice(1);
};

const getScheduleWeekdayFromLocalDate = (dateValue: string): number | null => {
  if (dateValue.trim() === "") {
    return null;
  }

  const date = new Date(`${dateValue}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return roIsoWeekday(dateValue);
};

const buildQuickSlotValue = (dateValue: string, hours: number, minutes: number): string => {
  return `${dateValue}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
};

const addMinutesToLocalValue = (localValue: string, minutesToAdd: number): string => {
  const localDate = new Date(localValue);
  localDate.setMinutes(localDate.getMinutes() + minutesToAdd);

  return `${localValue.slice(0, 11)}${String(localDate.getHours()).padStart(2, "0")}:${String(localDate.getMinutes()).padStart(2, "0")}`;
};

const buildQuickSlots = (
  dateValue: string,
  schedule: Pick<DoctorScheduleDay, "start_time" | "end_time" | "appointment_duration_minutes">,
): Array<{ end: string; start: string; timeLabel: string }> => {
  const slots: Array<{ end: string; start: string; timeLabel: string }> = [];
  const [startHours, startMinutes] = schedule.start_time.split(":").map(Number);
  const [endHours, endMinutes] = schedule.end_time.split(":").map(Number);
  const startBoundaryMinutes = startHours * 60 + startMinutes;
  const endBoundaryMinutes = endHours * 60 + endMinutes;
  const slotDuration = schedule.appointment_duration_minutes;

  for (
    let currentMinutes = startBoundaryMinutes;
    currentMinutes + slotDuration <= endBoundaryMinutes;
    currentMinutes += slotDuration
  ) {
    const hours = Math.floor(currentMinutes / 60);
    const minutes = currentMinutes % 60;
    const start = buildQuickSlotValue(dateValue, hours, minutes);
    const end = addMinutesToLocalValue(start, slotDuration);

    slots.push({
      start,
      end,
      timeLabel: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`,
    });
  }

  return slots;
};

const intersectsWithAppointment = (
  slot: { start: string; end: string },
  appointment: Pick<AppointmentListItem, "start_date_time" | "end_date_time">,
): boolean => {
  const slotStart = new Date(slot.start).getTime();
  const slotEnd = new Date(slot.end).getTime();
  const appointmentStart = new Date(appointment.start_date_time).getTime();
  const appointmentEnd = new Date(appointment.end_date_time).getTime();

  return slotStart < appointmentEnd && slotEnd > appointmentStart;
};

const formatDayLabel = (dateValue: string): string => {
  return availabilityWeekdayFormatter.format(new Date(`${dateValue}T00:00:00`)).replace(/\./g, "");
};

const formatAvailabilityWeekday = (date: Date): string => {
  return capitalizeText(availabilityWeekdayOnlyFormatter.format(date).replace(/\./g, ""));
};

const formatAvailabilityDayMonth = (date: Date): string => {
  return capitalizeText(availabilityDayMonthFormatter.format(date).replace(/\./g, ""));
};

const formatAvailabilityFullLabel = (date: Date): string => {
  return capitalizeText(availabilityFullDateFormatter.format(date));
};

const buildAvailabilityRangeFromStart = (
  startDate: Date,
  dayCount: number,
): Array<{
  value: string;
  title: string;
  display: string;
  dayNumber: string;
  fullLabel: string;
  isToday: boolean;
}> => {
  const today = getStartOfDay(new Date());

  return Array.from({ length: dayCount }, (_value, index) => {
    const currentDate = addDays(startDate, index);

    return {
      value: toDateValue(currentDate),
      title: formatAvailabilityWeekday(currentDate),
      display: formatAvailabilityDayMonth(currentDate),
      dayNumber: String(currentDate.getDate()).padStart(2, "0"),
      fullLabel: formatAvailabilityFullLabel(currentDate),
      isToday: toDateValue(currentDate) === toDateValue(today),
    };
  });
};

const buildAvailabilityPeriodLabel = (days: Array<{ value: string }>): string => {
  if (days.length === 0) {
    return "";
  }

  const startDate = new Date(`${days[0].value}T00:00:00`);
  const endDate = new Date(`${days[days.length - 1].value}T00:00:00`);

  return `${capitalizeText(availabilityPeriodLabelFormatter.format(startDate).replace(/\./g, ""))} - ${capitalizeText(availabilityPeriodLabelFormatter.format(endDate).replace(/\./g, ""))}`;
};

export const PatientReferralCard = ({
  initialDoctorId = null,
  initialSpecializationId = null,
  prefillPatientId = null,
  onSelectReferralTarget = null,
  subtitle = "Selectezi specializarea țintă, medicul și primul slot liber, apoi continui direct în fluxul real de programare.",
  title = "Reprogramare / Trimitere",
}: PatientReferralCardProps): JSX.Element => {
  const navigate = useNavigate();
  const [selectedSpecializationId, setSelectedSpecializationId] = useState<number | null>(initialSpecializationId);
  const [selectedDoctorId, setSelectedDoctorId] = useState<number | null>(initialDoctorId);
  const [selectedSlot, setSelectedSlot] = useState<LocalSlotItem | null>(null);
  const [selectedAvailabilityDay, setSelectedAvailabilityDay] = useState("");
  const [availabilityViewMode, setAvailabilityViewMode] = useState<AvailabilityViewMode>("week");
  const [availabilityPeriodIndex, setAvailabilityPeriodIndex] = useState(0);

  const specializationsQuery = useQuery({
    queryKey: ["visit-specializations-options"],
    queryFn: listSpecializationOptions,
  });

  const doctorsQuery = useQuery({
    queryKey: ["appointment-doctors-options"],
    queryFn: async () =>
      listDoctors({
        page: 1,
        page_size: 100,
        sort_by: "doctor_id",
        sort_direction: "asc",
      }),
  });

  const doctors = useMemo(
    () => (doctorsQuery.data?.items ?? []).filter((doctor) => doctor.is_active),
    [doctorsQuery.data?.items],
  );
  const filteredDoctors = useMemo(() => {
    if (selectedSpecializationId === null) {
      return doctors;
    }

    return doctors.filter((doctor) => doctor.specialization_id === selectedSpecializationId);
  }, [doctors, selectedSpecializationId]);
  const selectedSpecializationName = useMemo(
    () =>
      specializationsQuery.data?.find((specialization) => specialization.specialization_id === selectedSpecializationId)
        ?.specialization_display_name ?? null,
    [selectedSpecializationId, specializationsQuery.data],
  );
  const theme = getSpecializationTheme(selectedSpecializationName);

  useEffect(() => {
    if (selectedSpecializationId === null && filteredDoctors.length > 0) {
      setSelectedSpecializationId(filteredDoctors[0].specialization_id);
      return;
    }

    if (filteredDoctors.length === 0) {
      setSelectedDoctorId(null);
      setSelectedSlot(null);
      return;
    }

    const hasCurrentDoctor =
      selectedDoctorId !== null && filteredDoctors.some((doctor) => doctor.doctor_id === selectedDoctorId);

    if (!hasCurrentDoctor) {
      setSelectedDoctorId(filteredDoctors[0].doctor_id);
      setSelectedSlot(null);
    }
  }, [filteredDoctors, selectedDoctorId, selectedSpecializationId]);

  const doctorSchedulesQuery = useQuery({
    queryKey: ["doctor-schedules", selectedDoctorId],
    queryFn: async () => getDoctorSchedules(selectedDoctorId as number),
    enabled: typeof selectedDoctorId === "number" && Number.isInteger(selectedDoctorId) && selectedDoctorId > 0,
  });

  // MED-SCHED-NWD-001 / MED-SCHED-OFF-001: zilele inchise ale clinicii si zilele libere ale medicului.
  const availabilityWindow = useMemo(() => {
    const from = getStartOfDay(new Date());
    const to = new Date(from.getTime() + 90 * 24 * 60 * 60 * 1000);

    return { from: toDateValue(from), to: toDateValue(to) };
  }, []);

  const nonWorkingDaysQuery = useQuery({
    queryKey: ["non-working-days", availabilityWindow.from, availabilityWindow.to],
    queryFn: async () => getNonWorkingDays(availabilityWindow.from, availabilityWindow.to),
  });
  const nonWorkingCalendar = useMemo(
    () => buildNonWorkingCalendar(nonWorkingDaysQuery.data),
    [nonWorkingDaysQuery.data],
  );

  const doctorDaysOffQuery = useQuery({
    queryKey: ["doctor-days-off", selectedDoctorId, availabilityWindow.from, availabilityWindow.to],
    queryFn: async () =>
      getDoctorDaysOff(selectedDoctorId as number, availabilityWindow.from, availabilityWindow.to),
    enabled: typeof selectedDoctorId === "number" && Number.isInteger(selectedDoctorId) && selectedDoctorId > 0,
  });
  const doctorDaysOffSet = useMemo(
    () => new Set((doctorDaysOffQuery.data?.days ?? []).map((zi) => zi.day_date)),
    [doctorDaysOffQuery.data],
  );

  const appointmentsAvailabilityQuery = useQuery({
    queryKey: ["appointments-availability", selectedDoctorId],
    queryFn: async () => {
      return loadAllPages<AppointmentListItem>("/appointments", {
        sort_by: "start_date_time",
        sort_direction: "asc",
      });
    },
    enabled: typeof selectedDoctorId === "number" && Number.isInteger(selectedDoctorId) && selectedDoctorId > 0,
  });

  const doctorAppointments = useMemo(() => {
    if (selectedDoctorId === null) {
      return [];
    }

    return (appointmentsAvailabilityQuery.data ?? []).filter(
      (appointment) => appointment.doctor_id === selectedDoctorId,
    );
  }, [appointmentsAvailabilityQuery.data, selectedDoctorId]);

  const availabilityAnchorDate = useMemo(() => {
    const today = getStartOfDay(new Date());

    if (selectedDoctorId === null || doctorSchedulesQuery.data === undefined) {
      return today;
    }

    const searchCandidates = buildAvailabilityRangeFromStart(today, 90);

    for (const dayOption of searchCandidates) {
      const weekday = getScheduleWeekdayFromLocalDate(dayOption.value);
      // MED-SCHED-REC-001: doar programul care chiar are loc in ziua respectiva.
      const schedule =
        doctorSchedulesQuery.data.schedules.find(
          (item) => item.weekday === weekday && item.is_active && scheduleOccursOn(item, dayOption.value),
        ) ?? null;

      if (
        schedule === null ||
        !schedule.is_active ||
        nonWorkingCalendar.isClosed(dayOption.value, schedule.location_id ?? null) ||
        doctorDaysOffSet.has(dayOption.value)
      ) {
        continue;
      }

      const nextAvailableSlots = buildQuickSlots(dayOption.value, schedule).filter((slot) => {
        const isSelectedCurrentSlot = selectedSlot?.start === slot.start && selectedSlot.end === slot.end;

        if (!isSelectedCurrentSlot && new Date(slot.start).getTime() < Date.now()) {
          return false;
        }

        return !doctorAppointments.some((appointment) => intersectsWithAppointment(slot, appointment));
      });

      if (nextAvailableSlots.length > 0) {
        return new Date(`${dayOption.value}T00:00:00`);
      }
    }

    return today;
  }, [
    doctorAppointments,
    doctorDaysOffSet,
    doctorSchedulesQuery.data,
    nonWorkingCalendar,
    selectedDoctorId,
    selectedSlot,
  ]);

  const availabilityRange = useMemo(() => {
    const periodLength = availabilityViewMode === "week" ? 7 : 30;
    const periodStart = addDays(availabilityAnchorDate, availabilityPeriodIndex * periodLength);

    return buildAvailabilityRangeFromStart(periodStart, periodLength);
  }, [availabilityAnchorDate, availabilityPeriodIndex, availabilityViewMode]);

  const availabilityDays = useMemo<AvailabilityDay[]>(() => {
    if (selectedDoctorId === null || doctorSchedulesQuery.data === undefined) {
      return [];
    }

    return availabilityRange.map((dayOption) => {
      const weekday = getScheduleWeekdayFromLocalDate(dayOption.value);
      // MED-SCHED-REC-001: doar programul care chiar are loc in ziua respectiva.
      const schedule =
        doctorSchedulesQuery.data.schedules.find(
          (item) => item.weekday === weekday && item.is_active && scheduleOccursOn(item, dayOption.value),
        ) ?? null;
      // MED-SCHED-NWD-001 / MED-SCHED-OFF-001: ziua inchisa sau ziua libera nu are ore.
      const ziInchisa =
        nonWorkingCalendar.isClosed(dayOption.value, schedule?.location_id ?? null) ||
        doctorDaysOffSet.has(dayOption.value);

      if (schedule === null || !schedule.is_active || ziInchisa) {
        return {
          ...dayOption,
          schedule: ziInchisa ? null : schedule,
          allSlots: [],
          availableSlots: [],
        };
      }

      const scheduleSlots = buildQuickSlots(dayOption.value, schedule);
      const nextAvailableSlots = scheduleSlots.filter((slot) => {
        const isSelectedCurrentSlot = selectedSlot?.start === slot.start && selectedSlot.end === slot.end;

        if (!isSelectedCurrentSlot && new Date(slot.start).getTime() < Date.now()) {
          return false;
        }

        return !doctorAppointments.some((appointment) => intersectsWithAppointment(slot, appointment));
      });

      return {
        ...dayOption,
        schedule,
        allSlots: scheduleSlots.map((slot) => ({ start: slot.start, end: slot.end, label: slot.timeLabel })),
        availableSlots: nextAvailableSlots.map((slot) => ({ start: slot.start, end: slot.end, label: slot.timeLabel })),
      };
    });
  }, [
    availabilityRange,
    doctorAppointments,
    doctorDaysOffSet,
    doctorSchedulesQuery.data,
    nonWorkingCalendar,
    selectedDoctorId,
    selectedSlot,
  ]);

  const hasAvailableSlotsInDisplayedPeriod = availabilityDays.some((day) => day.availableSlots.length > 0);
  const availabilityTimeLabels = useMemo(() => {
    const seenLabels = new Set<string>();
    const orderedLabels: string[] = [];

    availabilityDays.forEach((day) => {
      day.allSlots.forEach((slot) => {
        if (seenLabels.has(slot.label)) {
          return;
        }

        seenLabels.add(slot.label);
        orderedLabels.push(slot.label);
      });
    });

    return orderedLabels;
  }, [availabilityDays]);

  const availabilitySlotsByDay = useMemo(() => {
    return new Map(
      availabilityDays.map((day) => [
        day.value,
        {
          all: new Map(day.allSlots.map((slot) => [slot.label, slot])),
          available: new Map(day.availableSlots.map((slot) => [slot.label, slot])),
        },
      ]),
    );
  }, [availabilityDays]);

  const availabilityPeriodLabel = useMemo(() => buildAvailabilityPeriodLabel(availabilityRange), [availabilityRange]);
  const activeAvailabilityDay = selectedSlot?.dayValue ?? selectedAvailabilityDay;

  const availableSlots = useMemo<LocalSlotItem[]>(() => {
    if (selectedDoctorId === null || doctorSchedulesQuery.data === undefined) {
      return [];
    }

    const today = getStartOfDay(new Date());
    const slots: LocalSlotItem[] = [];

    for (let offset = 0; offset < 21 && slots.length < 8; offset += 1) {
      const currentDate = addDays(today, offset);
      const dateValue = toDateValue(currentDate);
      const weekday = getScheduleWeekdayFromLocalDate(dateValue);

      if (weekday === null) {
        continue;
      }

      // MED-SCHED-REC-001: doar programul care chiar are loc in ziua respectiva.
      const schedule = doctorSchedulesQuery.data.schedules.find(
        (item) => item.weekday === weekday && item.is_active && scheduleOccursOn(item, dateValue),
      );

      if (schedule === undefined) {
        continue;
      }

      // MED-SCHED-NWD-001 / MED-SCHED-OFF-001: ziua inchisa sau ziua libera nu are ore.
      if (
        nonWorkingCalendar.isClosed(dateValue, schedule.location_id ?? null) ||
        doctorDaysOffSet.has(dateValue)
      ) {
        continue;
      }

      const dailySlots = buildQuickSlots(dateValue, schedule).filter((slot) => {
        if (new Date(slot.start).getTime() < Date.now()) {
          return false;
        }

        return !doctorAppointments.some((appointment) => intersectsWithAppointment(slot, appointment));
      });

      dailySlots.forEach((slot) => {
        if (slots.length >= 8) {
          return;
        }

        slots.push({
          ...slot,
          dayLabel: formatDayLabel(dateValue),
          dayValue: dateValue,
        });
      });
    }

    return slots;
  }, [
    doctorAppointments,
    doctorDaysOffSet,
    doctorSchedulesQuery.data,
    nonWorkingCalendar,
    selectedDoctorId,
  ]);

  useEffect(() => {
    if (selectedSlot === null) {
      return;
    }

    const slotStillExists = availableSlots.some(
      (slot) => slot.start === selectedSlot.start && slot.end === selectedSlot.end,
    );

    if (!slotStillExists) {
      setSelectedSlot(null);
    }
  }, [availableSlots, selectedSlot]);

  const currentDoctor = filteredDoctors.find((doctor) => doctor.doctor_id === selectedDoctorId) ?? null;
  const isCrossSpecialization =
    initialSpecializationId !== null &&
    selectedSpecializationId !== null &&
    initialSpecializationId !== selectedSpecializationId;

  return (
    <section className={`rounded-[32px] border ${theme.borderClassName} ${theme.surfaceClassName} p-5 md:p-6`}>
      <div>
        <span
          className={`rounded-full px-3 py-1 text-[14px] font-normal uppercase tracking-[0.22em] ${theme.badgeClassName}`}
        >
          Consultația de azi
        </span>
        <h3 className="mt-4 text-xl font-medium text-ink">{title}</h3>
        <p className="mt-2 text-sm text-slate-500">{subtitle}</p>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className={`rounded-3xl border ${theme.softPanelClassName} p-4`}>
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-slate-500">Specializare</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {(specializationsQuery.data ?? []).map((specialization) => (
              <button
                className={`rounded-full border px-4 py-2 text-sm font-medium transition ${selectedSpecializationId === specialization.specialization_id ? theme.selectedChipClassName : theme.idleChipClassName}`}
                key={specialization.specialization_id}
                onClick={() => {
                  setSelectedSpecializationId(specialization.specialization_id);
                  setSelectedSlot(null);
                }}
                type="button"
              >
                {specialization.specialization_display_name}
              </button>
            ))}
          </div>
        </div>

        <div className={`rounded-3xl border ${theme.softPanelClassName} p-4`}>
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-slate-500">Medic</p>
          {filteredDoctors.length === 0 ? (
            <div className="mt-4 rounded-3xl border border-dashed border-white/70 bg-white/80 px-4 py-6">
              <p className="text-base font-medium text-ink">Nu există medici disponibili</p>
              <p className="mt-2 text-sm text-slate-500">Schimbă specializarea pentru a continua reprogramarea.</p>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              {filteredDoctors.map((doctor: DoctorListItem) => (
                <button
                  className={`rounded-full border px-4 py-2 text-sm font-medium transition ${selectedDoctorId === doctor.doctor_id ? theme.selectedChipClassName : theme.idleChipClassName}`}
                  key={doctor.doctor_id}
                  onClick={() => {
                    setSelectedDoctorId(doctor.doctor_id);
                    setSelectedSlot(null);
                  }}
                  type="button"
                >
                  {doctor.doctor_display_name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-[#E3E5DE] bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-[15px] font-medium leading-tight text-ink">Disponibilitate medic</h4>
            <p className="mt-0.5 text-[14px] text-[#5C6A6E]">Alege ziua, apoi ora liberă din orarul medicului.</p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              className="rounded-lg border border-[#E3E5DE] bg-white px-1.5 py-1 text-[#5C6A6E] transition hover:bg-[#F4F6F0]"
              onClick={() => setAvailabilityPeriodIndex((currentValue) => currentValue - 1)}
              title="Perioada anterioară"
              type="button"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="rounded-lg bg-[#F7F8F4] px-2 py-1 text-[14px] font-normal text-[#2B3438]">
              {availabilityPeriodLabel}
            </span>
            <button
              className="rounded-lg border border-[#E3E5DE] bg-white px-1.5 py-1 text-[#5C6A6E] transition hover:bg-[#F4F6F0]"
              onClick={() => setAvailabilityPeriodIndex((currentValue) => currentValue + 1)}
              title="Perioada următoare"
              type="button"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              className={`ml-1 rounded-lg border px-2 py-1 text-[14px] font-normal transition ${availabilityViewMode === "month" ? "border-primary bg-primary text-white" : "border-[#E3E5DE] bg-white text-[#5C6A6E] hover:bg-[#F4F6F0]"}`}
              onClick={() => {
                setAvailabilityViewMode(availabilityViewMode === "week" ? "month" : "week");
                setAvailabilityPeriodIndex(0);
              }}
              type="button"
            >
              {availabilityViewMode === "week" ? "Lună" : "Săptămână"}
            </button>
          </div>
        </div>

        <div className="mt-2">
          {selectedDoctorId === null ? (
            <div className="rounded-xl border border-dashed border-[#E3E5DE] bg-[#F7F8F4] px-3 py-4 text-[14px] font-normal text-[#5C6A6E]">
              Alege mai întâi medicul pentru a vedea disponibilitatea.
            </div>
          ) : doctorSchedulesQuery.isLoading || appointmentsAvailabilityQuery.isLoading ? (
            <div className="rounded-xl border border-dashed border-[#E3E5DE] bg-[#F7F8F4] px-3 py-4 text-[14px] font-normal text-[#5C6A6E]">
              Încărcăm programul medicului...
            </div>
          ) : availabilityDays.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E3E5DE] bg-[#F7F8F4] px-3 py-4 text-[14px] font-normal text-[#5C6A6E]">
              Doctorul nu are program în perioada afișată.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-7 gap-1">
                {availabilityDays.map((day) => {
                  const isSelectedDay = activeAvailabilityDay === day.value;
                  const monthLabel = day.display.startsWith(day.dayNumber)
                    ? day.display.slice(day.dayNumber.length).trim()
                    : day.display;
                  const hasFree = day.availableSlots.length > 0;

                  return (
                    <button
                      className={`rounded-lg border px-1 py-1.5 text-center transition ${isSelectedDay ? "border-primary bg-primary text-white" : hasFree ? "border-[#E3E5DE] bg-white text-[#2B3438] hover:bg-[#F4F6F0]" : "border-[#E9ECE5] bg-[#F7F8F4] text-[#A9B6B6]"}`}
                      key={`referral-day-${day.value}`}
                      onClick={() => setSelectedAvailabilityDay(day.value)}
                      type="button"
                    >
                      <span
                        className={`block text-[14px] font-normal uppercase ${isSelectedDay ? "text-white/80" : "text-[#6E8189]"}`}
                      >
                        {day.title.slice(0, 3)}
                      </span>
                      <span className="block text-[14px] font-medium leading-5">{day.dayNumber}</span>
                      <span className={`block text-[14px] ${isSelectedDay ? "text-white/70" : "text-[#8B9A9C]"}`}>
                        {monthLabel}
                      </span>
                      <span
                        className={`mt-0.5 block text-[14px] font-normal ${isSelectedDay ? "text-white/80" : hasFree ? "text-[#0F4C5C]" : "text-[#A9B6B6]"}`}
                      >
                        {hasFree ? `${day.availableSlots.length} libere` : "ocupat"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 rounded-xl border border-[#E3E5DE] bg-[#FFFFFF] p-2">
                {(() => {
                  const displayedDay =
                    availabilityDays.find((day) => day.value === activeAvailabilityDay) ??
                    availabilityDays.find((day) => day.availableSlots.length > 0) ??
                    availabilityDays[0];
                  const displayedSlots = availabilitySlotsByDay.get(displayedDay.value);
                  const allLabels = Array.from(displayedSlots?.all.keys() ?? []);

                  if (displayedDay.schedule === null || allLabels.length === 0) {
                    return (
                      <p className="text-[14px] font-normal text-[#5C6A6E]">
                        Medicul nu are program în {displayedDay.title.toLowerCase()}. Alege altă zi.
                      </p>
                    );
                  }

                  return (
                    <>
                      <p className="text-[14px] font-normal uppercase tracking-[0.12em] text-[#6E8189]">
                        Orar {displayedDay.title} · {allLabels.length} intervale
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {allLabels.map((timeLabel) => {
                          const availableSlot = displayedSlots?.available.get(timeLabel) ?? null;
                          const scheduledSlot = displayedSlots?.all.get(timeLabel) ?? null;
                          const isSelectedSlot =
                            scheduledSlot !== null &&
                            selectedSlot?.start === scheduledSlot.start &&
                            selectedSlot.end === scheduledSlot.end;

                          if (availableSlot === null) {
                            return (
                              <span
                                className="rounded-md border border-[#E9ECE5] bg-[#F7F8F4] px-1.5 py-0.5 text-[14px] font-normal text-[#A9B6B6] line-through"
                                key={`referral-busy-${displayedDay.value}-${timeLabel}`}
                                title="Interval ocupat sau în trecut"
                              >
                                {timeLabel}
                              </span>
                            );
                          }

                          return (
                            <button
                              className={`rounded-md border px-1.5 py-0.5 text-[14px] font-normal transition ${isSelectedSlot ? "border-primary bg-primary text-white" : "border-[#E3E5DE] bg-white text-[#2B3438] hover:bg-[#F4F6F0]"}`}
                              key={`referral-slot-${displayedDay.value}-${timeLabel}`}
                              onClick={() => {
                                setSelectedAvailabilityDay(displayedDay.value);
                                setSelectedSlot({
                                  dayLabel: formatDayLabel(displayedDay.value),
                                  dayValue: displayedDay.value,
                                  end: availableSlot.end,
                                  start: availableSlot.start,
                                  timeLabel: availableSlot.label,
                                });
                              }}
                              type="button"
                            >
                              {availableSlot.label}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}
              </div>

              {!hasAvailableSlotsInDisplayedPeriod ? (
                <p className="mt-2 rounded-lg bg-[#F7F8F4] px-2.5 py-1.5 text-[14px] font-normal text-[#5C6A6E]">
                  În perioada afișată toate sloturile sunt ocupate sau în trecut.
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-4 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <p className="text-sm text-slate-500">Țintă</p>
          <p className="mt-1 text-base font-medium text-ink">
            {currentDoctor !== null && selectedSlot !== null
              ? `${currentDoctor.doctor_display_name} · ${selectedSlot.dayLabel} · ${selectedSlot.timeLabel}`
              : "Selectează specializarea, medicul și slotul"}
          </p>
        </div>

        <button
          className="button-primary gap-2 whitespace-nowrap"
          disabled={selectedDoctorId === null || selectedSlot === null}
          onClick={() => {
            if (selectedDoctorId === null || selectedSlot === null) {
              return;
            }

            if (onSelectReferralTarget !== null) {
              onSelectReferralTarget({
                doctorId: selectedDoctorId,
                end: selectedSlot.end,
                patientId:
                  prefillPatientId !== null && Number.isInteger(prefillPatientId) && prefillPatientId > 0
                    ? prefillPatientId
                    : null,
                specializationId: selectedSpecializationId,
                start: selectedSlot.start,
              });
              return;
            }

            const nextSearchParams = new URLSearchParams({
              doctor_id: String(selectedDoctorId),
              start: selectedSlot.start,
              end: selectedSlot.end,
            });

            if (prefillPatientId !== null && Number.isInteger(prefillPatientId) && prefillPatientId > 0) {
              nextSearchParams.set("patient_id", String(prefillPatientId));
            }

            navigate(`/programari/nou_1?${nextSearchParams.toString()}`);
          }}
          type="button"
        >
          {isCrossSpecialization ? "Trimite către altă specializare" : "Reprogramează"}
          {isCrossSpecialization ? <ArrowRight className="h-5 w-5" /> : <CalendarPlus className="h-5 w-5" />}
        </button>
      </div>
    </section>
  );
};
