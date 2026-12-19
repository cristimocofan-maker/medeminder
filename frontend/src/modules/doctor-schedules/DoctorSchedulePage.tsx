import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Select } from "../../shared/ui/select";
import { AxiosError } from "axios";
import { AlertCircle, ArrowLeft, LoaderCircle, Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getDoctorById } from "../doctors/doctors.api";
import { listClinicLocations, type ClinicLocation } from "../clinic-locations/clinic-locations.api";
import { listLocationSpecializations } from "../clinic-locations/clinic-locations.api";
import { getDoctorSchedules, upsertDoctorSchedule, deleteDoctorSchedule } from "./doctor-schedules.api";
import type { DoctorScheduleDay, UpsertDoctorSchedulePayload } from "./doctor-schedules.types";
import { useToast } from "../../shared/ui/toast-provider";
import type { ApiErrorResponse } from "../../shared/types/api";
import { isoWeekdayOfIsoDate, weekdayNameRo } from "./schedule-occurrence";
import { addNonWorkingDay, deleteNonWorkingDay, getNonWorkingDays } from "./non-working-days.api";
import { DoctorDaysOffPicker } from "./DoctorDaysOffPicker";
import { useAuth } from "../../auth/auth-context";
import { resolveClinicRole } from "../../auth/permissions";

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
  // MED-RBAC-004: medicul isi editeaza propriul program din telefon; managerul, pe oricare medic.
  // Pentru medic, „Înapoi” duce in zona lui, nu in lista de administrare a medicilor (blocata pe rol).
  const { session } = useAuth();
  const role = resolveClinicRole(session?.user);
  const doctorulContului = session?.user.doctor_id ?? null;
  const esteModMedic =
    role === "medic" ||
    (doctorulContului !== null &&
      doctorulContului === doctorId &&
      window.localStorage.getItem("medreminder.work-mode") === "medic");
  const backTo = esteModMedic ? "/zona-medicului" : "/doctori";
  const backLabel = esteModMedic ? "Zona medicului" : "Înapoi la doctori";
  const [formStateByWeekday, setFormStateByWeekday] = useState<Record<number, DayFormState>>({});
  const [initialFormStateByWeekday, setInitialFormStateByWeekday] = useState<Record<number, DayFormState>>({});
  const [dirtyWeekdays, setDirtyWeekdays] = useState<number[]>([]);
  const [globalDurationMinutes, setGlobalDurationMinutes] = useState("30");
  const [initialGlobalDurationMinutes, setInitialGlobalDurationMinutes] = useState("30");
  /** MED-LOC-001: programul se tine separat pe fiecare locatie a clinicii. */
  const [locationId, setLocationId] = useState<number | null>(null);
  const timeOptions = useMemo(() => buildTimeOptions(), []);

  /**
   * MED-UX-113: cererea utilizatorului din 19.12.2026: „pe mobil la setarea programului campurile de
   * ore mai mici potrivite la continuti, astfel incat ziua, orele si sapt sa fie pe acelasi rand”.
   * Pe telefon (sub `lg`) randul zilei are toate cele trei informatii pe o singura linie, deci
   * recurenta foloseste etichete scurte („Săpt.”, „La 2 săpt.”); pe desktop raman cele lungi.
   */
  const [esteEcranIngust, setEsteEcranIngust] = useState<boolean>(() =>
    window.matchMedia("(max-width: 1023px)").matches,
  );

  useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const onSchimbare = (): void => setEsteEcranIngust(query.matches);

    query.addEventListener("change", onSchimbare);

    return () => query.removeEventListener("change", onSchimbare);
  }, []);

  const recurrenceOptions = useMemo(
    () =>
      esteEcranIngust
        ? [
            { value: "1", label: "Săpt." },
            { value: "2", label: "La 2 săpt." },
            { value: "3", label: "La 3 săpt." },
            { value: "4", label: "La 4 săpt." },
            { value: "lunar", label: "Lunar" },
          ]
        : [
            { value: "1", label: "Săptămânal" },
            { value: "2", label: "La 2 săptămâni" },
            { value: "3", label: "La 3 săptămâni" },
            { value: "4", label: "La 4 săptămâni" },
            { value: "lunar", label: "Lunar" },
          ],
    [esteEcranIngust],
  );

  /**
   * MED-UX-115: bara de salvare se lipisește direct pe marginea de sus a barei de navigare de jos
   * (cererea utilizatorului: „bara de salvare este in aer. deasupra bottom bar”). Înălțimea barei de
   * navigare se citește din DOM: etichetele se pot rupe pe două rânduri, deci nu e o constantă sigură.
   */
  const [mobileNavHeight, setMobileNavHeight] = useState(64);

  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('nav[aria-label="Navigare principală mobil"]');

    if (nav === null) {
      return;
    }

    // bara de navigare stă la 8px de marginea de jos (bottom-2)
    const update = (): void => setMobileNavHeight(Math.ceil(nav.getBoundingClientRect().height) + 8);

    update();
    const observer = new ResizeObserver(update);
    observer.observe(nav);

    return () => observer.disconnect();
  }, []);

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

  // MED-SCHED-NWD-001: zilele nelucrătoare ale clinicii (sărbători legale + închideri).
  const todayIso = useMemo(() => toIsoLocalDate(new Date()), []);
  const horizonEndIso = useMemo(() => addDaysIsoLocal(todayIso, 180), [todayIso]);
  const [nonWorkingDate, setNonWorkingDate] = useState("");
  const [nonWorkingName, setNonWorkingName] = useState("");
  const [nonWorkingLocationId, setNonWorkingLocationId] = useState("");

  const nonWorkingQuery = useQuery({
    queryKey: ["non-working-days", todayIso, horizonEndIso],
    queryFn: async () => getNonWorkingDays(todayIso, horizonEndIso),
    enabled: hasValidDoctorId,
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
        <Link className="button-secondary mt-6 inline-flex gap-2" to={backTo}>
          <ArrowLeft className="h-5 w-5" />
          {backLabel}
        </Link>
      </section>
    );
  }

  if (doctorQuery.isLoading || schedulesQuery.isLoading) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-center gap-3 text-primary">
          <LoaderCircle className="h-5 w-5 animate-spin" />
          <span className="font-medium">Încărcăm programul doctorului</span>
        </div>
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
            <p className="mt-3">Verifică conexiunea la internet și încearcă din nou.</p>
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
          <Link className="button-secondary inline-flex gap-2" to={backTo}>
            <ArrowLeft className="h-5 w-5" />
            {backLabel}
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4 pb-24 lg:pb-0">
      {/* MED-UX-115: pe telefon bara stă lipită de marginea de sus (până la notch, cu fundal alb pe
          toată lățimea), ca să nu se mai vadă conținutul care se derulează pe deasupra; pe desktop
          rămâne cardul de dinainte. */}
      <div className="sticky top-0 z-10 -mx-2 -mt-2 border-b border-slate-200 bg-white px-3 pb-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] md:-mx-3 md:-mt-3 lg:top-3 lg:mx-0 lg:mt-0 lg:rounded-2xl lg:border lg:pt-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Link
            aria-label={backLabel}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-accent/50 hover:text-primary"
            title={backLabel}
            to={backTo}
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-medium text-ink">{pageTitle}</h2>
            {specializationNeoferita === null ? null : (
              <p className="mt-0.5 text-[13px] font-normal text-amber-700">
                Specializarea {specializationNeoferita} nu este oferită la această locație (bifeaz-o din Setări →
                Locații).
              </p>
            )}
          </div>
          {/* MED-UX-113: pe telefon locația trece pe rândul ei, ca titlul să nu fie strivit. */}
          <label className="flex w-full min-w-0 items-center gap-2 text-sm font-medium text-slate-600 lg:ml-auto lg:w-auto">
            Locație
            <Select
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 lg:min-h-0 lg:flex-none"
              onChange={(next) => setLocationId(Number(next))}
              options={(locationsQuery.data ?? []).map((locatie) => ({
                value: String(locatie.location_id),
                label: `${locatie.name}${locatie.city === null ? "" : ` · ${locatie.city}`}${locatie.is_active ? "" : " (inactiva)"}`,
              }))}
              value={locationId === null ? "" : String(locationId)}
            />
          </label>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-medium text-ink">Program pe zile</h3>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Durată consultație
            <Select
              className="input-base min-h-[44px] w-auto min-w-[104px] rounded-xl px-3 py-1.5 text-sm lg:min-h-0"
              id="global-duration-minutes"
              onChange={(next) => handleGlobalDurationChange(next)}
              options={durationOptions.map((durationOption) => ({
                value: String(durationOption),
                label: `${durationOption} min`,
              }))}
              value={String(globalDurationMinutes)}
            />
          </label>
        </div>

        <div className="mt-3 hidden grid-cols-[88px_minmax(0,auto)_minmax(0,1fr)] items-center gap-2 border-b border-slate-100 pb-1.5 text-xs font-medium uppercase tracking-[0.04em] text-slate-500 lg:grid">
          <span>Zi</span>
          <span>Orar</span>
          <span>Recurență</span>
        </div>

        {/* MED-UX-114: pe telefon fiecare zi e un card (nu doar un rând cu linie sub el); pe desktop rămâne lista cu linii. */}
        <div className="mt-2 space-y-1.5 lg:mt-0 lg:space-y-0 lg:divide-y lg:divide-slate-100">
          {weekdayLabels.map((weekday) => {
            const dayState = formStateByWeekday[weekday.value] ?? buildDayState(undefined);
            const mod = recurrenceModeOf(dayState);
            const zi = weekdayNameRo(weekday.value);
            const recurentaInvalida = !isRecurrenceValid(weekday.value, dayState);

            return (
              <div
                /* MED-UX-113 + MED-UX-114: pe telefon ziua, orele și recurența stau pe ACELAȘI rând („Luni 09:00 – 17:00 Săpt.”),
                   iar cardul ia toată lățimea; câmpurile au 44px înălțime (țintă de atingere) și se întind cât locul rămas.
                   Pe desktop rămâne grila cu 3 coloane, neschimbată. */
                className="flex flex-wrap items-center gap-x-0.5 gap-y-1 rounded-xl border border-slate-200 bg-white px-2 py-2 lg:grid lg:grid-cols-[88px_minmax(0,auto)_minmax(0,1fr)] lg:gap-x-2 lg:gap-y-1.5 lg:rounded-none lg:border-0 lg:px-0 lg:py-2"
                key={weekday.value}
              >
                <p className="w-[62px] shrink-0 whitespace-nowrap text-[14px] font-medium leading-tight text-ink lg:w-auto lg:text-sm">
                  {weekday.label}
                </p>

                <div className="flex min-w-0 flex-1 items-center gap-0.5 lg:flex-none lg:gap-1">
                  <Select
                    ariaLabel={`Ora de început ${weekday.label}`}
                    className="input-base min-h-[44px] min-w-0 flex-1 !gap-1 rounded-xl px-1 py-2 text-[14px] leading-tight lg:min-h-0 lg:w-[104px] lg:flex-none lg:!gap-2 lg:px-2.5 lg:py-1.5"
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
                  <span className="text-slate-400">–</span>
                  <Select
                    ariaLabel={`Ora de sfârșit ${weekday.label}`}
                    className="input-base min-h-[44px] min-w-0 flex-1 !gap-1 rounded-xl px-1 py-2 text-[14px] leading-tight lg:min-h-0 lg:w-[104px] lg:flex-none lg:!gap-2 lg:px-2.5 lg:py-1.5"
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

                {/* MED-SCHED-REC-001: recurența stă pe același rând cu orarul. */}
                <div
                  className={`flex min-w-0 flex-wrap items-center gap-0.5 lg:gap-1.5 ${
                    mod === "1" ? "" : "basis-full"
                  }`}
                >
                  <Select
                    ariaLabel={`Recurența pentru ${weekday.label}`}
                    className="input-base min-h-[44px] w-[82px] shrink-0 !gap-1 rounded-xl px-1 py-2 text-[14px] leading-tight lg:min-h-0 lg:w-auto lg:min-w-[150px] lg:!gap-2 lg:px-2.5 lg:py-1.5"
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
                    options={recurrenceOptions}
                    value={mod}
                  />

                  {mod === "lunar" ? (
                    <Select
                      ariaLabel={`A câta ${zi} din lună`}
                      className="input-base min-h-[44px] w-auto min-w-[112px] !gap-1 rounded-xl px-1 py-2 text-[14px] leading-tight lg:min-h-0 lg:min-w-[132px] lg:!gap-2 lg:px-2.5 lg:py-1.5"
                      onChange={(next) => handleFieldChange(weekday.value, { recurrence_month_week: next })}
                      options={
                        esteEcranIngust
                          ? [
                              { value: "1", label: `prima ${zi}` },
                              { value: "2", label: `a doua ${zi}` },
                              { value: "3", label: `a treia ${zi}` },
                              { value: "4", label: `a patra ${zi}` },
                              { value: "5", label: `ultima ${zi}` },
                            ]
                          : [
                              { value: "1", label: `prima ${zi} din lună` },
                              { value: "2", label: `a doua ${zi} din lună` },
                              { value: "3", label: `a treia ${zi} din lună` },
                              { value: "4", label: `a patra ${zi} din lună` },
                              { value: "5", label: `ultima ${zi} din lună` },
                            ]
                      }
                      value={dayState.recurrence_month_week === "" ? "1" : dayState.recurrence_month_week}
                    />
                  ) : null}

                  {mod !== "1" && mod !== "lunar" ? (
                    <input
                      aria-label={`Prima apariție (o zi de ${zi})`}
                      className="input-base min-h-[44px] w-auto rounded-xl px-1 py-2 text-[14px] leading-tight lg:min-h-0 lg:px-2.5 lg:py-1.5"
                      onChange={(event) =>
                        handleFieldChange(weekday.value, { recurrence_anchor_date: event.target.value })
                      }
                      title={`Prima apariție (o zi de ${zi})`}
                      type="date"
                      value={dayState.recurrence_anchor_date}
                    />
                  ) : null}
                </div>

                {recurentaInvalida ? (
                  <p className="w-full text-[13px] leading-tight text-danger lg:col-start-3">
                    {Number(dayState.recurrence_weeks) > 1 && dayState.recurrence_anchor_date.trim() === ""
                      ? `Alege prima apariție (o zi de ${zi}).`
                      : `Prima apariție trebuie să fie o zi de ${zi}.`}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {/* MED-SCHED-OFF-002: zile libere / concediu — picker cu bifare multiplă (ca la reprogramare). */}
      <DoctorDaysOffPicker doctorId={doctorId as number} />

      {/* MED-SCHED-NWD-001: zilele nelucrătoare (sărbători legale + închideri de clinică). */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
          <h3 className="text-base font-medium text-ink">Zile nelucrătoare</h3>
          <span className="text-[13px] text-slate-500">sărbători legale din oficiu · poți închide sau deschide o zi</span>

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <input
              aria-label="Data zilei închise"
              className="input-base w-auto rounded-xl px-2.5 py-1.5 text-sm"
              onChange={(event) => setNonWorkingDate(event.target.value)}
              type="date"
              value={nonWorkingDate}
            />
            <input
              aria-label="Motivul zilei închise"
              className="input-base w-[150px] rounded-xl px-2.5 py-1.5 text-sm"
              onChange={(event) => setNonWorkingName(event.target.value)}
              placeholder="Inventar, concediu echipă"
              type="text"
              value={nonWorkingName}
            />
            <Select
              ariaLabel="Locația zilei închise"
              className="input-base w-auto min-w-[150px] rounded-xl px-2.5 py-1.5 text-sm"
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
            <button
              className="button-secondary inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 text-sm"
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
              Adaugă
            </button>
          </div>
        </div>

        <div className="mt-2 grid gap-2 lg:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.04em] text-slate-500">Sărbători legale</p>
            {(nonWorkingQuery.data?.legal_holidays ?? []).length === 0 ? (
              <p className="mt-1 text-[13px] text-slate-500">Nicio sărbătoare legală în următoarele 180 de zile.</p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {(nonWorkingQuery.data?.legal_holidays ?? []).map((sarbatoare) => {
                  const deschidere = (nonWorkingQuery.data?.entries ?? []).find(
                    (entry) =>
                      entry.is_working_day && entry.location_id === null && entry.day_date === sarbatoare.day_date,
                  );

                  return (
                    <li
                      className="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[13px]"
                      key={sarbatoare.day_date}
                    >
                      <span className="font-medium text-ink">{formatRoDateIso(sarbatoare.day_date)}</span>
                      <span className="text-slate-500">
                        {weekdayNameRo(isoWeekdayOfIsoDate(sarbatoare.day_date))}
                      </span>
                      <span className="text-slate-700">{sarbatoare.name}</span>
                      {sarbatoare.is_open_in_clinic ? (
                        <>
                          <span className="rounded-full bg-[#E4F6EE] px-2 py-0.5 text-[11px] font-medium text-[#12654C]">
                            Deschis
                          </span>
                          <button
                            className="ml-auto text-[13px] text-slate-500 underline hover:text-danger"
                            disabled={deleteNonWorkingMutation.isPending || deschidere === undefined}
                            onClick={() => {
                              if (deschidere !== undefined) {
                                deleteNonWorkingMutation.mutate(deschidere.non_working_day_id);
                              }
                            }}
                            type="button"
                          >
                            Anulează
                          </button>
                        </>
                      ) : (
                        <button
                          className="ml-auto text-[13px] text-vteal-700 underline hover:text-vteal-800"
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
                          Deschide
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-[0.04em] text-slate-500">Zile adăugate de clinică</p>
            {(nonWorkingQuery.data?.entries ?? []).length === 0 ? (
              <p className="mt-1 text-[13px] text-slate-500">Nicio zi adăugată manual.</p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {(nonWorkingQuery.data?.entries ?? []).map((entry) => (
                  <li
                    className="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[13px]"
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
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        entry.is_working_day
                          ? "bg-[#E4F6EE] text-[#12654C]"
                          : "bg-[#FDF1DE] text-[#8A5A12]"
                      }`}
                    >
                      {entry.is_working_day ? "Deschis (excepție)" : "Închis"}
                    </span>
                    <button
                      aria-label={`Șterge ${formatRoDateIso(entry.day_date)}`}
                      className="ml-auto grid h-6 w-6 place-items-center rounded-full text-slate-400 transition hover:bg-white hover:text-danger"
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

      {/* MED-UX-078 + MED-UX-115: salvează jos, la îndemâna degetului mare; pe telefon bara e
          lipită direct deasupra barei de navigare (nu mai plutește în aer) și ia toată lățimea
          ecranului; pe desktop rămâne cardul sticky de dinainte. */}
      <div
        className="fixed inset-x-0 z-30 border-t border-slate-200 bg-white px-3 py-2.5 shadow-[0_-8px_20px_-18px_rgba(15,23,42,0.45)] lg:sticky lg:bottom-3 lg:inset-x-auto lg:rounded-2xl lg:border lg:px-2 lg:py-2 lg:shadow-none"
        style={
          esteEcranIngust ? { bottom: `calc(${mobileNavHeight}px + env(safe-area-inset-bottom))` } : undefined
        }
      >
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 text-[14px] font-normal leading-tight text-slate-500">
            {hasDirtyWeekdays
              ? hasInvalidDirtyWeekday
                ? "Completează zilele modificate înainte de salvare."
                : `${dirtyWeekdays.length} zile modificate.`
              : "Nicio modificare."}
          </p>
          <button
            className="button-primary min-h-11 shrink-0 gap-2 px-4 text-sm"
            disabled={!hasDirtyWeekdays || hasInvalidDirtyWeekday || mutation.isPending || locationId === null}
            onClick={() => mutation.mutate()}
            type="button"
          >
            <Save className="h-4 w-4" />
            {mutation.isPending ? "Salvăm..." : "Salvează"}
          </button>
        </div>
      </div>
    </section>
  );
};
