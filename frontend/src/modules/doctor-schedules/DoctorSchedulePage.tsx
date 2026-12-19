import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Select } from "../../shared/ui/select";
import { AxiosError } from "axios";
import { AlertCircle, ArrowLeft, CalendarOff, LoaderCircle, Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getDoctorById } from "../doctors/doctors.api";
import { listClinicLocations, type ClinicLocation } from "../clinic-locations/clinic-locations.api";
import { listLocationSpecializations } from "../clinic-locations/clinic-locations.api";
import { getDoctorSchedules, upsertDoctorSchedule, deleteDoctorSchedule } from "./doctor-schedules.api";
import type { DoctorScheduleDay, UpsertDoctorSchedulePayload } from "./doctor-schedules.types";
import { useToast } from "../../shared/ui/toast-provider";
import type { ApiErrorResponse } from "../../shared/types/api";
import { describeScheduleRecurrenceRo, isoWeekdayOfIsoDate, weekdayNameRo } from "./schedule-occurrence";
import { addNonWorkingDay, deleteNonWorkingDay, getNonWorkingDays } from "./non-working-days.api";
import { addDoctorDayOff, deleteDoctorDayOff, getDoctorDaysOff } from "./doctor-days-off.api";

interface DayFormState {
  start_time: string;
  end_time: string;
  appointment_duration_minutes: string;
  is_active: boolean;
  /** MED-SCHED-REC-001: „1” = în fiecare săptămână, „2”..„4” = din N în N săptămâni; cu lună = gol. */
  recurrence_weeks: string;
  recurrence_anchor_date: string;
  /** 1..4 = a N-a <zi> din lună; 5 = ultima <zi> din lună; gol = fără regulă lunară. */
  recurrence_month_week: string;
}

const weekdayLabels = [
  { value: 1, label: "Luni" },
  { value: 2, label: "Marți" },
  { value: 3, label: "Miercuri" },
  { value: 4, label: "Joi" },
  { value: 5, label: "Vineri" },
  { value: 6, label: "Sâmbătă" },
  { value: 7, label: "Duminică" },
] as const;

/**
 * MED-UX-106: orele din program se aleg din 5 in 5 minute, nu din 30 in 30.
 * Programele reale pot incepe la orice multiplu de 5 (ex. dr. Dudu: 18:40 si 18:25, pasul grilei 5 min).
 * Cu lista din 30 in 30, o asemenea ora nu exista intre optiuni: selectorul aparea gol si nu se putea alege.
 */
const TIME_OPTIONS_STEP_MINUTES = 5;

const buildTimeOptions = (): string[] => {
  const timeOptions: string[] = [];

  for (let totalMinutes = 0; totalMinutes < 24 * 60; totalMinutes += TIME_OPTIONS_STEP_MINUTES) {
    timeOptions.push(formatMinutesAsTime(totalMinutes));
  }

  return timeOptions;
};

/** Pastreaza ora salvata in lista chiar daca nu se incadreaza in pasul standard (date vechi). */
const withCurrentTime = (timeOptions: string[], currentTime: string): string[] => {
  if (currentTime === "" || timeOptions.includes(currentTime)) {
    return timeOptions;
  }

  return [...timeOptions, currentTime].sort((left, right) => left.localeCompare(right));
};

/** Duratele de consultatie oferite in program (5 si 15 minute sunt cerute explicit de clinici). */
const DURATION_MINUTES_OPTIONS = ["5", "10", "15", "20", "25", "30", "35", "40", "45", "50", "60"];

const defaultInactiveStartTime = "09:00";
const defaultInactiveEndTime = "10:00";

/** Locatia aleasa ultima data se pastreaza, ca programul sa nu"sara"pe alta locatie dupa refresh. */
const LOCATION_STORAGE_KEY = "medreminder.program.locatie";

const buildDayState = (schedule: DoctorScheduleDay | undefined): DayFormState => {
  return {
    start_time: schedule?.start_time ?? "",
    end_time: schedule?.end_time ?? "",
    appointment_duration_minutes: schedule === undefined ? "30" : String(schedule.appointment_duration_minutes),
    is_active: schedule?.is_active ?? false,
    recurrence_weeks: schedule === undefined ? "1" : String(schedule.recurrence_weeks ?? 1),
    recurrence_anchor_date: schedule?.recurrence_anchor_date ?? "",
    recurrence_month_week:
      schedule?.recurrence_month_week === null || schedule?.recurrence_month_week === undefined
        ? ""
        : String(schedule.recurrence_month_week),
  };
};

/** MED-SCHED-REC-001: valoarea din selectorul „Recurență” — „lunar” sau numărul de săptămâni. */
const recurrenceModeOf = (dayState: DayFormState): string =>
  dayState.recurrence_month_week !== "" ? "lunar" : dayState.recurrence_weeks === "" ? "1" : dayState.recurrence_weeks;

/** Verifică recurența unei zile: „din N în N săptămâni” are nevoie de data primei apariții, în aceeași zi. */
const isRecurrenceValid = (weekday: number, dayState: DayFormState | undefined): boolean => {
  if (dayState === undefined || isDayStateBlank(dayState)) {
    return true;
  }

  const weeks = Number(dayState.recurrence_weeks === "" ? "1" : dayState.recurrence_weeks);
  const monthWeek = dayState.recurrence_month_week === "" ? null : Number(dayState.recurrence_month_week);
  const anchor = dayState.recurrence_anchor_date.trim();

  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) {
    return false;
  }

  if (monthWeek !== null && (!Number.isInteger(monthWeek) || monthWeek < 1 || monthWeek > 5)) {
    return false;
  }

  if (weeks > 1 && anchor === "") {
    return false;
  }

  if (anchor !== "" && isoWeekdayOfIsoDate(anchor) !== weekday) {
    return false;
  }

  return true;
};

const buildRecurrencePayload = (
  dayState: DayFormState,
): Pick<UpsertDoctorSchedulePayload, "recurrence_weeks" | "recurrence_anchor_date" | "recurrence_month_week"> => {
  const weeksBrute = Number(dayState.recurrence_weeks === "" ? "1" : dayState.recurrence_weeks);
  const weeks = Number.isInteger(weeksBrute) && weeksBrute > 1 ? weeksBrute : 1;
  const monthWeek = dayState.recurrence_month_week === "" ? null : Number(dayState.recurrence_month_week);
  const anchor = dayState.recurrence_anchor_date.trim();

  return {
    recurrence_weeks: weeks,
    recurrence_anchor_date: anchor === "" ? null : anchor,
    recurrence_month_week: weeks > 1 ? null : monthWeek,
  };
};

/** Data locală „YYYY-MM-DD” (ca programul din UI să nu treacă prin UTC). */
const toIsoLocalDate = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const addDaysIsoLocal = (dateIso: string, days: number): string => {
  const [an, luna, zi] = dateIso.split("-").map(Number);
  const data = new Date(an, luna - 1, zi);

  data.setDate(data.getDate() + days);

  return toIsoLocalDate(data);
};

const formatRoDateIso = (dateIso: string): string => {
  const [an, luna, zi] = dateIso.split("-");

  return `${zi}.${luna}.${an}`;
};

const isDayStateComplete = (dayState: DayFormState | undefined): boolean => {
  if (dayState === undefined) {
    return false;
  }

  if (dayState.start_time === "" || dayState.end_time === "" || dayState.appointment_duration_minutes.trim() === "") {
    return false;
  }

  const duration = Number(dayState.appointment_duration_minutes);

  return Number.isInteger(duration) && duration > 0;
};

const isDayStateBlank = (dayState: DayFormState | undefined): boolean => {
  if (dayState === undefined) {
    return true;
  }

  return dayState.start_time === "" && dayState.end_time === "";
};

const isDayStatePersistable = (dayState: DayFormState | undefined): boolean => {
  if (dayState === undefined) {
    return false;
  }

  if (isDayStateBlank(dayState)) {
    return true;
  }

  if (dayState.start_time === "" || dayState.end_time === "") {
    return false;
  }

  const startMinutes = convertTimeToMinutes(dayState.start_time);
  const endMinutes = convertTimeToMinutes(dayState.end_time);

  return startMinutes !== null && endMinutes !== null && endMinutes > startMinutes;
};

const convertTimeToMinutes = (timeValue: string): number | null => {
  const [hours, minutes] = timeValue.split(":").map(Number);

  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) {
    return null;
  }

  return hours * 60 + minutes;
};

const formatMinutesAsTime = (totalMinutes: number): string => {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
};

const buildGeneratedSlots = (dayState: DayFormState): string[] => {
  const startMinutes = convertTimeToMinutes(dayState.start_time);
  const endMinutes = convertTimeToMinutes(dayState.end_time);
  const durationMinutes = Number(dayState.appointment_duration_minutes);

  if (
    startMinutes === null ||
    endMinutes === null ||
    !Number.isInteger(durationMinutes) ||
    durationMinutes <= 0 ||
    endMinutes <= startMinutes
  ) {
    return [];
  }

  const slots: string[] = [];

  for (
    let currentMinutes = startMinutes;
    currentMinutes + durationMinutes <= endMinutes;
    currentMinutes += durationMinutes
  ) {
    slots.push(formatMinutesAsTime(currentMinutes));
  }

  return slots;
};

const getSlotDensityMessage = (durationMinutes: number, slotsCount: number): string => {
  if (slotsCount === 0) {
    return "Cu setările curente nu rezultă niciun slot valid în această zi.";
  }

  if (durationMinutes <= 20) {
    return "Durata este scurtă, deci ziua va avea multe consultații scurte și rotație rapidă.";
  }

  if (durationMinutes >= 45) {
    return "Durata este mare, deci ziua va avea mai puține consultații, dar intervale mai lungi per pacient.";
  }

  return "Durata selectată păstrează un echilibru bun între numărul de consultații și timpul alocat fiecărui pacient.";
};

const areDayStatesEqual = (
  leftDayState: DayFormState | undefined,
  rightDayState: DayFormState | undefined,
): boolean => {
  if (leftDayState === undefined || rightDayState === undefined) {
    return leftDayState === rightDayState;
  }

  return (
    leftDayState.start_time === rightDayState.start_time &&
    leftDayState.end_time === rightDayState.end_time &&
    leftDayState.appointment_duration_minutes === rightDayState.appointment_duration_minutes &&
    leftDayState.is_active === rightDayState.is_active &&
    leftDayState.recurrence_weeks === rightDayState.recurrence_weeks &&
    leftDayState.recurrence_anchor_date === rightDayState.recurrence_anchor_date &&
    leftDayState.recurrence_month_week === rightDayState.recurrence_month_week
  );
};

export const DoctorSchedulePage = (): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast, updateToast } = useToast();
  const params = useParams();
  const doctorId = params.doctor_id === undefined ? null : Number(params.doctor_id);
  const [formStateByWeekday, setFormStateByWeekday] = useState<Record<number, DayFormState>>({});
  const [initialFormStateByWeekday, setInitialFormStateByWeekday] = useState<Record<number, DayFormState>>({});
  const [dirtyWeekdays, setDirtyWeekdays] = useState<number[]>([]);
  const [globalDurationMinutes, setGlobalDurationMinutes] = useState("30");
  const [initialGlobalDurationMinutes, setInitialGlobalDurationMinutes] = useState("30");
  /** MED-LOC-001: programul se tine separat pe fiecare locatie a clinicii. */
  const [locationId, setLocationId] = useState<number | null>(null);
  const timeOptions = useMemo(() => buildTimeOptions(), []);

  // durata curenta poate fi si o valoare veche (ex. 12 min), ca sa nu dispara din lista
  const durationOptions = useMemo(() => {
    const valori = new Set(DURATION_MINUTES_OPTIONS);

    if (globalDurationMinutes !== "") {
      valori.add(globalDurationMinutes);
    }

    return Array.from(valori).sort((left, right) => Number(left) - Number(right));
  }, [globalDurationMinutes]);

  const locationsQuery = useQuery({
    queryKey: ["clinic-locations"],
    queryFn: listClinicLocations,
  });

  useEffect(() => {
    if (locationId !== null || locationsQuery.data === undefined) {
      return;
    }

    const active = locationsQuery.data.filter((locatie: ClinicLocation) => locatie.is_active);
    const salvat = window.localStorage.getItem(LOCATION_STORAGE_KEY);
    const salvatId = salvat === null ? null : Number(salvat);
    const preferata = locationsQuery.data.find(
      (locatie: ClinicLocation) => locatie.location_id === salvatId && locatie.is_active,
    );
    const prima = preferata ?? active[0] ?? locationsQuery.data[0];

    if (prima !== undefined) {
      setLocationId(prima.location_id);
    }
  }, [locationId, locationsQuery.data]);

  useEffect(() => {
    if (locationId === null) {
      return;
    }

    window.localStorage.setItem(LOCATION_STORAGE_KEY, String(locationId));
  }, [locationId]);

  const doctorQuery = useQuery({
    queryKey: ["doctor", doctorId],
    queryFn: async () => getDoctorById(doctorId as number),
    enabled: doctorId !== null && Number.isInteger(doctorId) && doctorId > 0,
  });

  /** MED-LOC-002: o locatie poate oferi doar o parte din specializarile clinicii. */
  const locationSpecializationsQuery = useQuery({
    queryKey: ["location-specializations", locationId],
    queryFn: async () => listLocationSpecializations(locationId as number),
    enabled: locationId !== null,
  });

  const specializationNeoferita = useMemo(() => {
    const doctor = doctorQuery.data;
    const rows = locationSpecializationsQuery.data?.specializations;

    if (doctor === undefined || rows === undefined) {
      return null;
    }

    const row = rows.find((item) => item.specialization_id === doctor.specialization_id);

    if (row === undefined || row.is_offered) {
      return null;
    }

    return row.specialization_name;
  }, [doctorQuery.data, locationSpecializationsQuery.data]);

  const schedulesQuery = useQuery({
    queryKey: ["doctor-schedules", doctorId, locationId],
    queryFn: async () => getDoctorSchedules(doctorId as number, locationId ?? undefined),
    enabled: doctorId !== null && Number.isInteger(doctorId) && doctorId > 0 && locationId !== null,
  });

  // la schimbarea locatiei formularul se goleste imediat (altfel s-ar salva orele altei locatii)
  useEffect(() => {
    setFormStateByWeekday({});
    setInitialFormStateByWeekday({});
    setDirtyWeekdays([]);
  }, [locationId]);

  useEffect(() => {
    if (schedulesQuery.data === undefined) {
      return;
    }

    const scheduleMap = new Map<number, DoctorScheduleDay>();

    schedulesQuery.data.schedules.forEach((schedule) => {
      scheduleMap.set(schedule.weekday, schedule);
    });

    setFormStateByWeekday(
      Object.fromEntries(
        weekdayLabels.map((weekday) => [weekday.value, buildDayState(scheduleMap.get(weekday.value))]),
      ),
    );
    setInitialFormStateByWeekday(
      Object.fromEntries(
        weekdayLabels.map((weekday) => [weekday.value, buildDayState(scheduleMap.get(weekday.value))]),
      ),
    );
    setDirtyWeekdays([]);

    const firstConfiguredSchedule = weekdayLabels
      .map((weekday) => buildDayState(scheduleMap.get(weekday.value)))
      .find((dayState) => isDayStateComplete(dayState));

    const nextGlobalDurationMinutes = firstConfiguredSchedule?.appointment_duration_minutes ?? "30";
    setGlobalDurationMinutes(nextGlobalDurationMinutes);
    setInitialGlobalDurationMinutes(nextGlobalDurationMinutes);
  }, [schedulesQuery.data, locationId]);

  const mutation = useMutation({
    mutationFn: async () => {
      const weekdaysToSave = Array.from(
        new Set([
          ...dirtyWeekdays,
          ...(globalDurationMinutes !== initialGlobalDurationMinutes
            ? weekdayLabels
                .map((weekday) => weekday.value)
                .filter((weekday) => !isDayStateBlank(formStateByWeekday[weekday]))
            : []),
        ]),
      ).filter((weekday) => canSaveWeekday(weekday));

      return Promise.all(
        weekdaysToSave.map(async (weekday) => {
          const dayState = formStateByWeekday[weekday];
          const isActive = !isDayStateBlank(dayState) && isDayStatePersistable(dayState);

          // ziua a fost golita: stergem programul de pe locatie (nu salvam un interval inventat)
          if (!isActive) {
            return deleteDoctorSchedule(doctorId as number, weekday, locationId as number);
          }

          const payload: UpsertDoctorSchedulePayload = {
            location_id: locationId as number,
            start_time: dayState.start_time,
            end_time: dayState.end_time,
            appointment_duration_minutes: Number(globalDurationMinutes),
            is_active: true,
            ...buildRecurrencePayload(dayState),
          };

          return upsertDoctorSchedule(doctorId as number, weekday, payload);
        }),
      );
    },
    onMutate: () => {
      const toastId = showToast({
        variant: "loading",
        title: "Salvăm toate modificările",
        description: "Trimitem doar zilele modificate local către backend.",
      });

      return { toastId };
    },
    onSuccess: async (_data, _variables, context) => {
      setInitialFormStateByWeekday((currentState) => {
        return Object.fromEntries(
          weekdayLabels.map((weekday) => {
            const dayState =
              formStateByWeekday[weekday.value] ?? currentState[weekday.value] ?? buildDayState(undefined);

            return [
              weekday.value,
              {
                ...dayState,
                appointment_duration_minutes: globalDurationMinutes,
                is_active: !isDayStateBlank(dayState) && isDayStatePersistable(dayState),
              },
            ];
          }),
        );
      });
      setGlobalDurationMinutes(globalDurationMinutes);
      setInitialGlobalDurationMinutes(globalDurationMinutes);
      setDirtyWeekdays([]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["doctor-schedules", doctorId], refetchType: "all" }),
        queryClient.invalidateQueries({ queryKey: ["appointment-doctors-options"], refetchType: "all" }),
        queryClient.invalidateQueries({ queryKey: ["appointment-specializations-options"], refetchType: "all" }),
      ]);
      if (context?.toastId !== undefined) {
        updateToast(context.toastId, {
          variant: "success",
          title: "Programul doctorului a fost salvat",
          description: "Doar zilele modificate au fost reîncărcate din API-ul real.",
        });
      }
    },
    onError: (error: AxiosError<ApiErrorResponse>, _variables, context) => {
      if (context?.toastId !== undefined) {
        updateToast(context.toastId, {
          variant: "error",
          title: "Nu am putut salva programul doctorului",
          description: error.response?.data.message ?? "Verifică valorile introduse și încearcă din nou.",
        });
      }
    },
  });

  const hasValidDoctorId = doctorId !== null && Number.isInteger(doctorId) && doctorId > 0;

  // MED-SCHED-OFF-001: zilele libere / de concediu alese de medic (nu se fac programari).
  const todayIso = useMemo(() => toIsoLocalDate(new Date()), []);
  const horizonEndIso = useMemo(() => addDaysIsoLocal(todayIso, 180), [todayIso]);
  const [dayOffDate, setDayOffDate] = useState("");
  const [dayOffName, setDayOffName] = useState("Concediu");
  const [nonWorkingDate, setNonWorkingDate] = useState("");
  const [nonWorkingName, setNonWorkingName] = useState("");
  const [nonWorkingLocationId, setNonWorkingLocationId] = useState("");

  const daysOffQuery = useQuery({
    queryKey: ["doctor-days-off", doctorId, todayIso, horizonEndIso],
    queryFn: async () => getDoctorDaysOff(doctorId as number, todayIso, horizonEndIso),
    enabled: hasValidDoctorId,
  });

  const nonWorkingQuery = useQuery({
    queryKey: ["non-working-days", todayIso, horizonEndIso],
    queryFn: async () => getNonWorkingDays(todayIso, horizonEndIso),
    enabled: hasValidDoctorId,
  });

  const addDayOffMutation = useMutation({
    mutationFn: async () =>
      addDoctorDayOff({
        doctor_id: doctorId as number,
        day_date: dayOffDate,
        name: dayOffName.trim() === "" ? "Concediu" : dayOffName.trim(),
      }),
    onSuccess: async () => {
      setDayOffDate("");
      await queryClient.invalidateQueries({ queryKey: ["doctor-days-off", doctorId] });
      showToast({
        variant: "success",
        title: "Zi liberă adăugată",
        description: "În ziua aceea nu se mai fac programări (nici la agentul vocal).",
      });
    },
    onError: (error: AxiosError<ApiErrorResponse>) => {
      showToast({
        variant: "error",
        title: "Nu am putut adăuga ziua liberă",
        description: error.response?.data.message ?? "Verifică data și încearcă din nou.",
      });
    },
  });

  const deleteDayOffMutation = useMutation({
    mutationFn: async (dayDate: string) => deleteDoctorDayOff(doctorId as number, dayDate),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["doctor-days-off", doctorId] });
      showToast({
        variant: "success",
        title: "Zi liberă ștearsă",
        description: "Ziua revine la programul normal.",
      });
    },
    onError: (error: AxiosError<ApiErrorResponse>) => {
      showToast({
        variant: "error",
        title: "Nu am putut șterge ziua liberă",
        description: error.response?.data.message ?? "Încearcă din nou.",
      });
    },
  });

  const addNonWorkingMutation = useMutation({
    mutationFn: async (payload: {
      day_date: string;
      name: string;
      location_id?: number | null;
      is_working_day?: boolean;
    }) => addNonWorkingDay(payload),
    onSuccess: async () => {
      setNonWorkingDate("");
      setNonWorkingName("");
      await queryClient.invalidateQueries({ queryKey: ["non-working-days"] });
    },
    onError: (error: AxiosError<ApiErrorResponse>) => {
      showToast({
        variant: "error",
        title: "Nu am putut salva ziua nelucrătoare",
        description: error.response?.data.message ?? "Încearcă din nou.",
      });
    },
  });

  const deleteNonWorkingMutation = useMutation({
    mutationFn: async (nonWorkingDayId: number) => deleteNonWorkingDay(nonWorkingDayId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["non-working-days"] });
    },
    onError: (error: AxiosError<ApiErrorResponse>) => {
      showToast({
        variant: "error",
        title: "Nu am putut șterge ziua",
        description: error.response?.data.message ?? "Încearcă din nou.",
      });
    },
  });

  const canSaveWeekday = (weekday: number): boolean => {
    return isDayStatePersistable(formStateByWeekday[weekday]) && isRecurrenceValid(weekday, formStateByWeekday[weekday]);
  };

  const syncDirtyWeekday = (weekday: number, nextDayState: DayFormState): void => {
    const initialDayState = initialFormStateByWeekday[weekday];
    const isDirty = !areDayStatesEqual(nextDayState, initialDayState);

    setDirtyWeekdays((currentDirtyWeekdays) => {
      if (isDirty) {
        return currentDirtyWeekdays.includes(weekday) ? currentDirtyWeekdays : [...currentDirtyWeekdays, weekday];
      }

      return currentDirtyWeekdays.filter((currentWeekday) => currentWeekday !== weekday);
    });
  };

  const handleFieldChange = (weekday: number, nextPartialState: Partial<DayFormState>): void => {
    setFormStateByWeekday((currentState) => {
      const currentDayState = currentState[weekday] ?? buildDayState(undefined);
      const mergedDayState = {
        ...currentDayState,
        ...nextPartialState,
      };
      const nextState = {
        ...currentState,
        [weekday]: {
          ...mergedDayState,
          appointment_duration_minutes: globalDurationMinutes,
          is_active: !isDayStateBlank(mergedDayState) && isDayStatePersistable(mergedDayState),
        },
      };

      syncDirtyWeekday(weekday, nextState[weekday]);

      return nextState;
    });
  };

  const handleGlobalDurationChange = (nextDurationMinutes: string): void => {
    setGlobalDurationMinutes(nextDurationMinutes);
    setFormStateByWeekday((currentState) => {
      const nextState = Object.fromEntries(
        weekdayLabels.map((weekday) => {
          const currentDayState = currentState[weekday.value] ?? buildDayState(undefined);
          const nextDayState = {
            ...currentDayState,
            appointment_duration_minutes: nextDurationMinutes,
          };

          syncDirtyWeekday(weekday.value, nextDayState);

          return [weekday.value, nextDayState];
        }),
      );

      return nextState;
    });
  };

  const pageTitle = useMemo(() => {
    if (doctorQuery.data !== undefined) {
      return `Program pentru ${doctorQuery.data.doctor_display_name}`;
    }

    return "Program";
  }, [doctorQuery.data]);

  const hasDirtyWeekdays = dirtyWeekdays.length > 0;
  const hasInvalidDirtyWeekday = dirtyWeekdays.some((weekday) => !canSaveWeekday(weekday));

  if (!hasValidDoctorId) {
    return (
      <section className="panel p-6 md:p-8">
        <span className="badge-soft">Program</span>
        <h2 className="mt-4">ID-ul doctorului nu este valid</h2>
        <Link className="button-secondary mt-6 inline-flex gap-2" to="/doctori">
          <ArrowLeft className="h-5 w-5" />
          Înapoi la doctori
        </Link>
      </section>
    );
  }

  if (doctorQuery.isLoading || schedulesQuery.isLoading) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-center gap-3 text-primary">
          <LoaderCircle className="h-5 w-5 animate-spin" />
          <span className="font-medium">Încărcăm programul real al doctorului</span>
        </div>
        <p className="mt-3">Preluăm exclusiv datele reale din `/doctor-schedules/:doctor_id`.</p>
      </section>
    );
  }

  if (doctorQuery.isError || schedulesQuery.isError) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-start gap-3 text-danger">
          <AlertCircle className="mt-0.5 h-5 w-5" />
          <div>
            <span className="badge-soft">Program</span>
            <h2 className="mt-4">Nu am putut încărca programul doctorului</h2>
            <p className="mt-3">Verifică conexiunea cu backend-ul și încearcă din nou.</p>
          </div>
        </div>
        <div className="mt-6 flex flex-col gap-3 md:flex-row">
          <button
            className="button-primary"
            onClick={() => {
              void doctorQuery.refetch();
              void schedulesQuery.refetch();
            }}
            type="button"
          >
            Reîncearcă
          </button>
          <Link className="button-secondary inline-flex gap-2" to="/doctori">
            <ArrowLeft className="h-5 w-5" />
            Înapoi la doctori
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="sticky top-3 z-10 rounded-[28px] border border-slate-200 bg-white p-4 ">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start gap-2">
            <Link
              aria-label="Înapoi la doctori"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-accent/50 hover:text-primary"
              title="Înapoi la doctori"
              to="/doctori"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0 max-w-3xl">
              <span className="badge-soft">Program</span>
              <h2 className="mt-3">{pageTitle}</h2>
            </div>
          </div>

          <div className="flex flex-col gap-3 xl:items-end">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-600">
              Locație
              <Select
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700"
                onChange={(next) => setLocationId(Number(next))}
                options={(locationsQuery.data ?? []).map((locatie) => ({
                  value: String(locatie.location_id),
                  label: `${locatie.name}${locatie.city === null ? "" : ` · ${locatie.city}`}${locatie.is_active ? "" : " (inactiva)"}`,
                }))}
                value={locationId === null ? "" : String(locationId)}
              />
            </label>
            {specializationNeoferita === null ? null : (
              <p className="max-w-md rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[14px] font-normal text-amber-700">
                Atentie: specializarea {specializationNeoferita} nu este oferita la aceasta locatie. Bifeaz-o din Setari
                - Locatii daca medicul lucreaza aici.
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-[28px] border border-primary/10 bg-gradient-to-r from-primarySoft via-white to-emerald-50 p-4">
        <div className="rounded-[24px] border border-slate-200 bg-white p-4">
          <div className="space-y-4">
            <div>
              <h3 className="text-base font-medium text-ink">Program pe zile</h3>
              <p className="mt-2 text-sm text-slate-600">
                Configurezi fiecare zi separat, cu interval orar și durată a consultației.
              </p>
            </div>

            <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <label className="text-sm font-medium text-ink" htmlFor="global-duration-minutes">
                Durată consultație
              </label>
              <Select
                className="input-base w-auto min-w-[120px] rounded-2xl px-4 py-2"
                id="global-duration-minutes"
                onChange={(next) => handleGlobalDurationChange(next)}
                options={durationOptions.map((durationOption) => ({
                  value: String(durationOption),
                  label: `${durationOption} min`,
                }))}
                value={String(globalDurationMinutes)}
              />
            </div>

            <div className="hidden rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 lg:grid lg:grid-cols-[140px_minmax(0,1fr)] lg:items-center lg:gap-4">
              <span className="text-sm font-medium text-slate-500">Zi</span>
              <span className="text-sm font-medium text-slate-500">Interval</span>
            </div>

            <div className="space-y-3">
              {weekdayLabels.map((weekday) => {
                const dayState = formStateByWeekday[weekday.value] ?? buildDayState(undefined);

                return (
                  <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3" key={weekday.value}>
                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[140px_minmax(0,1fr)] lg:items-center">
                      <div>
                        <p className="text-sm font-medium text-ink">{weekday.label}</p>
                      </div>

                      <div>
                        <p className="mb-2 text-sm font-medium text-slate-500 lg:hidden">Interval</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            className="input-base w-auto min-w-[120px] rounded-2xl px-4 py-2"
                            onChange={(next) => handleFieldChange(weekday.value, { start_time: next })}
                            options={[
                              { value: "", label: "Liber" },
                              ...withCurrentTime(timeOptions, dayState.start_time).map((timeOption) => ({
                                value: timeOption,
                                label: timeOption,
                              })),
                            ]}
                            value={dayState.start_time}
                          />

                          <Select
                            className="input-base w-auto min-w-[120px] rounded-2xl px-4 py-2"
                            onChange={(next) => handleFieldChange(weekday.value, { end_time: next })}
                            options={[
                              { value: "", label: "Liber" },
                              ...withCurrentTime(timeOptions, dayState.end_time).map((timeOption) => ({
                                value: timeOption,
                                label: timeOption,
                              })),
                            ]}
                            value={dayState.end_time}
                          />
                        </div>

                        {/* MED-SCHED-REC-001: recurența zilei (săptămânal / din N în N săptămâni / lunar). */}
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                          <label className="flex items-center gap-2 text-sm font-medium text-slate-600">
                            Recurență
                            <Select
                              className="input-base w-auto min-w-[190px] rounded-2xl px-4 py-2"
                              onChange={(next) => {
                                if (next === "lunar") {
                                  handleFieldChange(weekday.value, {
                                    recurrence_weeks: "1",
                                    recurrence_anchor_date: "",
                                    recurrence_month_week: "1",
                                  });
                                  return;
                                }

                                handleFieldChange(weekday.value, {
                                  recurrence_weeks: next,
                                  recurrence_month_week: "",
                                  recurrence_anchor_date: next === "1" ? "" : dayState.recurrence_anchor_date,
                                });
                              }}
                              options={[
                                { value: "1", label: "În fiecare săptămână" },
                                { value: "2", label: "La fiecare 2 săptămâni" },
                                { value: "3", label: "La fiecare 3 săptămâni" },
                                { value: "4", label: "La fiecare 4 săptămâni" },
                                { value: "lunar", label: "O dată pe lună" },
                              ]}
                              value={recurrenceModeOf(dayState)}
                            />
                          </label>

                          {recurrenceModeOf(dayState) === "lunar" ? (
                            <label className="flex items-center gap-2 text-sm font-medium text-slate-600">
                              A câta zi
                              <Select
                                className="input-base w-auto min-w-[190px] rounded-2xl px-4 py-2"
                                onChange={(next) => handleFieldChange(weekday.value, { recurrence_month_week: next })}
                                options={[
                                  { value: "1", label: `prima ${weekdayNameRo(weekday.value)} din lună` },
                                  { value: "2", label: `a doua ${weekdayNameRo(weekday.value)} din lună` },
                                  { value: "3", label: `a treia ${weekdayNameRo(weekday.value)} din lună` },
                                  { value: "4", label: `a patra ${weekdayNameRo(weekday.value)} din lună` },
                                  { value: "5", label: `ultima ${weekdayNameRo(weekday.value)} din lună` },
                                ]}
                                value={dayState.recurrence_month_week === "" ? "1" : dayState.recurrence_month_week}
                              />
                            </label>
                          ) : null}

                          {recurrenceModeOf(dayState) !== "1" && recurrenceModeOf(dayState) !== "lunar" ? (
                            <label className="flex items-center gap-2 text-sm font-medium text-slate-600">
                              Prima apariție ({weekdayNameRo(weekday.value)})
                              <input
                                className="input-base w-auto rounded-2xl px-3 py-2"
                                onChange={(event) =>
                                  handleFieldChange(weekday.value, { recurrence_anchor_date: event.target.value })
                                }
                                type="date"
                                value={dayState.recurrence_anchor_date}
                              />
                            </label>
                          ) : null}
                        </div>

                        {!isRecurrenceValid(weekday.value, dayState) ? (
                          <p className="mt-2 text-sm text-danger">
                            {Number(dayState.recurrence_weeks) > 1 && dayState.recurrence_anchor_date.trim() === ""
                              ? `Alege data primei apariții (o zi de ${weekdayNameRo(weekday.value)}).`
                              : `Data primei apariții trebuie să fie o zi de ${weekdayNameRo(weekday.value)}.`}
                          </p>
                        ) : null}

                        {!isDayStateBlank(dayState) && isRecurrenceValid(weekday.value, dayState) ? (
                          <p className="mt-2 text-sm text-slate-500">
                            Se repetă:{" "}
                            {describeScheduleRecurrenceRo({
                              weekday: weekday.value,
                              is_active: true,
                              ...buildRecurrencePayload(dayState),
                            })}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* MED-SCHED-OFF-001: zilele libere / de concediu ale medicului (nu se fac programări). */}
      <div className="rounded-[28px] border border-slate-200 bg-white p-4" id="zile-libere">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-vteal-100 text-vteal-800">
            <CalendarOff className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-base font-medium text-ink">Zile libere / concediu</h3>
            <p className="mt-1 text-sm text-slate-600">
              Zilele alese aici nu mai apar la programări, în agendă sau la agentul vocal (toate locațiile).
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
            Data
            <input
              className="input-base w-auto rounded-2xl px-3 py-2"
              onChange={(event) => setDayOffDate(event.target.value)}
              type="date"
              value={dayOffDate}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
            Motiv
            <input
              className="input-base w-auto min-w-[160px] rounded-2xl px-3 py-2"
              onChange={(event) => setDayOffName(event.target.value)}
              placeholder="Concediu"
              type="text"
              value={dayOffName}
            />
          </label>
          <button
            className="button-primary inline-flex min-h-11 items-center gap-2 px-4 text-sm"
            disabled={dayOffDate === "" || addDayOffMutation.isPending}
            onClick={() => addDayOffMutation.mutate()}
            type="button"
          >
            <Plus className="h-4 w-4" />
            {addDayOffMutation.isPending ? "Se adaugă..." : "Adaugă zi liberă"}
          </button>
        </div>

        {daysOffQuery.isLoading ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-slate-500">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Se încarcă zilele libere...
          </p>
        ) : (daysOffQuery.data?.days.length ?? 0) === 0 ? (
          <p className="mt-4 text-sm text-slate-500">Nu există zile libere în următoarele 180 de zile.</p>
        ) : (
          <ul className="mt-4 flex flex-wrap gap-2">
            {(daysOffQuery.data?.days ?? []).map((zi) => (
              <li
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-700"
                key={zi.day_date}
              >
                <span className="font-medium">{formatRoDateIso(zi.day_date)}</span>
                <span className="text-slate-500">
                  · {weekdayNameRo(isoWeekdayOfIsoDate(zi.day_date))} · {zi.name}
                </span>
                <button
                  aria-label={`Șterge ziua liberă ${formatRoDateIso(zi.day_date)}`}
                  className="grid h-6 w-6 place-items-center rounded-full text-slate-400 transition hover:bg-white hover:text-danger"
                  disabled={deleteDayOffMutation.isPending}
                  onClick={() => deleteDayOffMutation.mutate(zi.day_date)}
                  title="Șterge ziua liberă"
                  type="button"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* MED-SCHED-NWD-001: zilele nelucrătoare (sărbători legale + închideri de clinică). */}
      <div className="rounded-[28px] border border-slate-200 bg-white p-4">
        <h3 className="text-base font-medium text-ink">Zile nelucrătoare</h3>
        <p className="mt-1 text-sm text-slate-600">
          Sărbătorile legale sunt zile nelucrătoare din oficiu (toate locațiile). Poți adăuga zile închise și poți
          deschide o sărbătoare legală dacă clinica lucrează în ziua aceea.
        </p>

        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
            Data
            <input
              className="input-base w-auto rounded-2xl px-3 py-2"
              onChange={(event) => setNonWorkingDate(event.target.value)}
              type="date"
              value={nonWorkingDate}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
            Motiv
            <input
              className="input-base w-auto min-w-[160px] rounded-2xl px-3 py-2"
              onChange={(event) => setNonWorkingName(event.target.value)}
              placeholder="ex. Inventar, concediu echipă"
              type="text"
              value={nonWorkingName}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
            Locație
            <Select
              className="input-base w-auto min-w-[190px] rounded-2xl px-4 py-2"
              onChange={(next) => setNonWorkingLocationId(next)}
              options={[
                { value: "", label: "Toată clinica" },
                ...(locationsQuery.data ?? []).map((locatie) => ({
                  value: String(locatie.location_id),
                  label: `${locatie.name}${locatie.city === null ? "" : ` · ${locatie.city}`}`,
                })),
              ]}
              value={nonWorkingLocationId}
            />
          </label>
          <button
            className="button-secondary inline-flex min-h-11 items-center gap-2 px-4 text-sm"
            disabled={nonWorkingDate === "" || nonWorkingName.trim() === "" || addNonWorkingMutation.isPending}
            onClick={() =>
              addNonWorkingMutation.mutate({
                day_date: nonWorkingDate,
                name: nonWorkingName.trim(),
                location_id: nonWorkingLocationId === "" ? null : Number(nonWorkingLocationId),
                is_working_day: false,
              })
            }
            type="button"
          >
            <Plus className="h-4 w-4" />
            Adaugă zi închisă
          </button>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <div>
            <p className="text-sm font-medium text-slate-500">Sărbători legale</p>
            {(nonWorkingQuery.data?.legal_holidays ?? []).length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">Nu sunt sărbători legale în următoarele 180 de zile.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {(nonWorkingQuery.data?.legal_holidays ?? []).map((sarbatoare) => {
                  const deschidere = (nonWorkingQuery.data?.entries ?? []).find(
                    (entry) =>
                      entry.is_working_day && entry.location_id === null && entry.day_date === sarbatoare.day_date,
                  );

                  return (
                    <li
                      className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                      key={sarbatoare.day_date}
                    >
                      <span className="font-medium text-ink">{formatRoDateIso(sarbatoare.day_date)}</span>
                      <span className="text-slate-500">
                        {weekdayNameRo(isoWeekdayOfIsoDate(sarbatoare.day_date))}
                      </span>
                      <span className="text-slate-700">{sarbatoare.name}</span>
                      {sarbatoare.is_open_in_clinic ? (
                        <>
                          <span className="rounded-full bg-[#E4F6EE] px-2 py-0.5 text-xs font-medium text-[#12654C]">
                            Deschis
                          </span>
                          <button
                            className="ml-auto text-sm text-slate-500 underline hover:text-danger"
                            disabled={deleteNonWorkingMutation.isPending || deschidere === undefined}
                            onClick={() => {
                              if (deschidere !== undefined) {
                                deleteNonWorkingMutation.mutate(deschidere.non_working_day_id);
                              }
                            }}
                            type="button"
                          >
                            Anulează deschiderea
                          </button>
                        </>
                      ) : (
                        <button
                          className="ml-auto text-sm text-vteal-700 underline hover:text-vteal-800"
                          disabled={addNonWorkingMutation.isPending}
                          onClick={() =>
                            addNonWorkingMutation.mutate({
                              day_date: sarbatoare.day_date,
                              name: `Deschis: ${sarbatoare.name}`,
                              location_id: null,
                              is_working_day: true,
                            })
                          }
                          type="button"
                        >
                          Deschide clinica în această zi
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div>
            <p className="text-sm font-medium text-slate-500">Zile adăugate de clinică</p>
            {(nonWorkingQuery.data?.entries ?? []).length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">Nu există zile adăugate manual.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {(nonWorkingQuery.data?.entries ?? []).map((entry) => (
                  <li
                    className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                    key={entry.non_working_day_id}
                  >
                    <span className="font-medium text-ink">{formatRoDateIso(entry.day_date)}</span>
                    <span className="text-slate-700">{entry.name}</span>
                    <span className="text-slate-500">
                      ·{" "}
                      {entry.location_id === null
                        ? "toată clinica"
                        : (locationsQuery.data?.find((locatie) => locatie.location_id === entry.location_id)?.name ??
                          `locația #${entry.location_id}`)}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        entry.is_working_day
                          ? "bg-[#E4F6EE] text-[#12654C]"
                          : "bg-[#FDF1DE] text-[#8A5A12]"
                      }`}
                    >
                      {entry.is_working_day ? "Deschis (excepție)" : "Închis"}
                    </span>
                    <button
                      aria-label={`Șterge ${formatRoDateIso(entry.day_date)}`}
                      className="ml-auto grid h-7 w-7 place-items-center rounded-full text-slate-400 transition hover:bg-white hover:text-danger"
                      disabled={deleteNonWorkingMutation.isPending}
                      onClick={() => deleteNonWorkingMutation.mutate(entry.non_working_day_id)}
                      title="Șterge"
                      type="button"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* MED-UX-078: salveaza jos, la indemana degetului mare; pe mobil sta deasupra barei de navigare. */}
      <div className="sticky bottom-20 z-20 rounded-[20px] border border-slate-200 bg-white p-2.5 lg:bottom-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <p className="text-[14px] font-normal text-slate-500">
            {hasDirtyWeekdays
              ? hasInvalidDirtyWeekday
                ? "Completează toate zilele modificate înainte de salvare."
                : `${dirtyWeekdays.length} zile modificate local.`
              : "Nu există modificări locale."}
          </p>
          <button
            className="button-primary min-h-12 w-full gap-2 px-4 text-sm sm:ml-auto sm:w-auto"
            disabled={!hasDirtyWeekdays || hasInvalidDirtyWeekday || mutation.isPending || locationId === null}
            onClick={() => mutation.mutate()}
            type="button"
          >
            <Save className="h-4 w-4" />
            {mutation.isPending ? "Salvăm..." : "Salvează modificările"}
          </button>
        </div>
      </div>
    </section>
  );
};
