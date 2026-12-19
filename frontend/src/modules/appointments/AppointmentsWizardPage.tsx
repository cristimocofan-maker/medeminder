import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Plus,
  Save,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { apiClient } from "../../api/client";
// MED-UX-WIZ-016: pre-completarea cererii pastrata in sesiune (rezerva cand URL-ul nu are parametri).
import { clearWizardPrefill, readWizardPrefill, type WizardPrefill } from "./wizard-prefill";
import { FloatTextarea } from "../../shared/ui/float-field";
import { FloatField } from "../../shared/ui/float-field";
import { useToast } from "../../shared/ui/toast-provider";
import type { ApiSuccessResponse, PaginatedResponse } from "../../shared/types/api";
import { getDoctorSchedules } from "../doctor-schedules/doctor-schedules.api";
// MED-SLOT-007: intervalele ocupate din MedSoft + pasul grilei medicului (ca la agent).
import { useMedsoftBusy } from "./use-medsoft-busy";
import type { DoctorScheduleDay } from "../doctor-schedules/doctor-schedules.types";
// MED-SCHED-REC-001 / MED-SCHED-NWD-001 / MED-SCHED-OFF-001: recurenta programului,
// zilele nelucratoare ale clinicii si zilele libere ale medicului.
import { scheduleOccursOn } from "../doctor-schedules/schedule-occurrence";
import { buildNonWorkingCalendar, getNonWorkingDays } from "../doctor-schedules/non-working-days.api";
import { getDoctorDaysOff } from "../doctor-schedules/doctor-days-off.api";
import { listDoctors, listSpecializationOptions } from "../doctors/doctors.api";
import type { DoctorListItem, SpecializationOption } from "../doctors/doctors.types";
import { GOOGLE_CALENDAR_BUSY_WINDOW_DAYS, getGoogleCalendarBusy } from "../doctors/google-calendar.api";
import { createPatient } from "../patients/patients.api";
import {
  calculateAgeLabelFromIsoDate,
  normalizePatientCnpInput,
  parsePatientDemographicsFromCnp,
  previewPatientDemographicsFromCnp,
} from "../patients/patient-demographics";
import type { PatientListItem } from "../patients/patients.types";
import { listClinicLocations } from "../clinic-locations/clinic-locations.api";
import { createAppointment } from "./appointments.api";
import {
  createAppointmentHold,
  extendAppointmentHold,
  listActiveAppointmentHolds,
  releaseAppointmentHold,
} from "./appointments.api";
import type { AppointmentHold } from "./appointments.types";
import { AppointmentServicesSelector } from "./components/AppointmentServicesSelector";
// MED-UX-WIZ-009: acelasi date picker cu carduri ca la reprogramare.
import { ScheduleGrid } from "../patients/components/ScheduleGrid";
import type { AppointmentListItem } from "./appointments.types";

const APPOINTMENT_FLOW_FONT_FAMILY =
  '"Segoe UI Variable Display","Segoe UI Variable Text","Segoe UI","Helvetica Neue", Arial, sans-serif';
const APPOINTMENT_FLOW_LETTER_SPACING = "0.016em";

type WizardStep = "doctor" | "schedule" | "patient";
type PatientMode = "existing" | "new";
type AvailabilityViewMode = "week" | "month";

interface WizardPatientDraft {
  cnp: string;
  city: string;
  patient_display_name: string;
  phone_number: string;
}

const formatHoldRemaining = (expiresAt: string, now: number): string => {
  const remainingSeconds = Math.max(0, Math.round((new Date(expiresAt).getTime() - now) / 1000));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
};

interface WizardSelectedSlot {
  day_value: string;
  end_date_time: string;
  label: string;
  start_date_time: string;
  /** MED-LOC-002: locatia programului din care vine intervalul (medicii pot lucra in mai multe). */
  location_id: number | null;
}

interface AvailabilityDay {
  allSlots: Array<{ end: string; label: string; start: string }>;
  availableSlots: Array<{ end: string; label: string; start: string }>;
  /** MED-UX-WIZ-011: starea zilei pentru cardul din ScheduleGrid. */
  dayState: "free" | "booked" | "no_schedule" | "day_off" | "closed";
  dayNumber: string;
  display: string;
  fullLabel: string;
  isToday: boolean;
  schedule: DoctorScheduleDay | null;
  title: string;
  value: string;
}

const DEFAULT_NEW_PATIENT_DRAFT: WizardPatientDraft = {
  cnp: "",
  city: "",
  patient_display_name: "",
  phone_number: "",
};

const availabilityWeekdayFormatter = new Intl.DateTimeFormat("ro-RO", {
  weekday: "long",
});

const availabilityDayMonthFormatter = new Intl.DateTimeFormat("ro-RO", {
  day: "2-digit",
  month: "2-digit",
});

const availabilityFullDateFormatter = new Intl.DateTimeFormat("ro-RO", {
  weekday: "long",
  day: "2-digit",
  month: "2-digit",
});

const availabilityPeriodLabelFormatter = new Intl.DateTimeFormat("ro-RO", {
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

const toApiDateTime = (localValue: string): string => {
  return new Date(localValue).toISOString();
};

const getStartOfDay = (date: Date): Date => {
  const nextDate = new Date(date);
  nextDate.setHours(0, 0, 0, 0);

  return nextDate;
};

const addDays = (date: Date, amount: number): Date => {
  const nextDate = new Date(date);
  nextDate.setDate(nextDate.getDate() + amount);

  return getStartOfDay(nextDate);
};

const capitalizeText = (value: string): string => {
  if (value.length === 0) {
    return value;
  }

  return value.charAt(0).toUpperCase() + value.slice(1);
};

const toDateValue = (date: Date): string => {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

const formatAvailabilityWeekday = (date: Date): string => {
  return capitalizeText(availabilityWeekdayFormatter.format(date).replace(/\./g, ""));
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
  dayNumber: string;
  display: string;
  fullLabel: string;
  isToday: boolean;
  title: string;
  value: string;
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
  stepOverride: number | null = null,
): Array<{ end: string; label: string; start: string }> => {
  const slots: Array<{ end: string; label: string; start: string }> = [];
  const [startHours, startMinutes] = schedule.start_time.split(":").map(Number);
  const [endHours, endMinutes] = schedule.end_time.split(":").map(Number);
  const startBoundaryMinutes = startHours * 60 + startMinutes;
  const endBoundaryMinutes = endHours * 60 + endMinutes;
  const slotDuration = schedule.appointment_duration_minutes;
  // MED-SLOT-007: pasul grilei medicului (SlotDuration din MedSoft), ca sa vedem aceleasi ore ca agentul.
  const step = stepOverride !== null && stepOverride > 0 ? stepOverride : slotDuration;

  for (
    let currentMinutes = startBoundaryMinutes;
    currentMinutes + slotDuration <= endBoundaryMinutes;
    currentMinutes += step
  ) {
    const hours = Math.floor(currentMinutes / 60);
    const minutes = currentMinutes % 60;
    const start = buildQuickSlotValue(dateValue, hours, minutes);
    const end = addMinutesToLocalValue(start, slotDuration);

    slots.push({
      start,
      end,
      label: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`,
    });
  }

  return slots;
};

const intersectsWithAppointment = (
  slot: { end: string; start: string },
  appointment: Pick<AppointmentListItem, "start_date_time" | "end_date_time">,
): boolean => {
  const slotStart = new Date(slot.start).getTime();
  const slotEnd = new Date(slot.end).getTime();
  const appointmentStart = new Date(appointment.start_date_time).getTime();
  const appointmentEnd = new Date(appointment.end_date_time).getTime();

  return slotStart < appointmentEnd && slotEnd > appointmentStart;
};

/** MED-GCAL-BUSY-001: intersectia unui slot cu un interval ocupat din Google Calendar. */
const intersectsWithBusyInterval = (
  slot: { end: string; start: string },
  interval: { end: string; start: string },
): boolean => {
  const slotStart = new Date(slot.start).getTime();
  const slotEnd = new Date(slot.end).getTime();

  return slotStart < new Date(interval.end).getTime() && slotEnd > new Date(interval.start).getTime();
};

const getScheduleWeekdayFromLocalDate = (dateValue: string): number | null => {
  if (dateValue.trim() === "") {
    return null;
  }

  const date = new Date(`${dateValue}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  const jsWeekday = date.getDay();

  return jsWeekday === 0 ? 7 : jsWeekday;
};

const parseNumericParam = (value: string | null): number | null => {
  const parsedValue = value === null ? Number.NaN : Number(value);

  return Number.isInteger(parsedValue) && parsedValue > 0 ? parsedValue : null;
};

const normalizePhone = (value: string): string => {
  return value.replace(/\D/g, "");
};

/**
 * MED-UX-WIZ-019: „+40722111222” și „0722111222” sunt același număr — potrivirea pentru
 * atenționarea de duplicat se face pe ultimele 9 cifre (ca în backend).
 */
const phoneMatchKey = (value: string): string => normalizePhone(value).slice(-9);

/** Initialele din numele pacientului, pentru randul de 1 pacient / rand. */
const getPatientInitials = (value: string): string => {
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

/**
 * MED-UX-WIZ-001: timeline-ul wizardului — fiecare pas spune ce s-a ales deja și ce urmeaza,
 * ca operatorul sa stie mereu unde este și ce mai are de făcut, fără să citească tot ecranul.
 */
const getStepMeta = (
  currentStep: WizardStep,
  selectedDoctorId: number | null,
  selectedSlot: WizardSelectedSlot | null,
  detalii: { doctorName: string | null; patientName: string | null },
): Array<{ description: string; id: WizardStep; title: string }> => {
  const canOpenSchedule = selectedDoctorId !== null;
  const canOpenPatient = selectedSlot !== null;
  const oraSlot =
    selectedSlot !== null && selectedSlot.label !== ""
      ? `${selectedSlot.day_value.slice(8, 10)}.${selectedSlot.day_value.slice(5, 7)} ${selectedSlot.label}`
      : null;

  return [
    {
      id: "doctor",
      title: "Medic",
      description:
        currentStep === "doctor"
          ? "1. Alege medicul"
          : detalii.doctorName !== null
            ? `✓ ${detalii.doctorName}`
            : "De ales",
    },
    {
      id: "schedule",
      title: "Ora",
      description:
        currentStep === "schedule"
          ? "2. Alege ziua și ora"
          : oraSlot !== null
            ? `✓ ${oraSlot}`
            : canOpenSchedule
              ? "Urmează"
              : "Alege întâi medicul",
    },
    {
      id: "patient",
      title: "Pacient",
      description:
        currentStep === "patient"
          ? "3. Alege sau creează pacientul"
          : detalii.patientName !== null
            ? `✓ ${detalii.patientName}`
            : canOpenPatient
              ? "Urmează"
              : "Alege întâi ora",
    },
  ];
};

/** MED-UX-WIZ-002: butonul „Înapoi” al unei zone deschise (revine la zona anterioara). */
const BackButton = ({ label, onClick }: { label: string; onClick: () => void }): JSX.Element => (
  <button
    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#E3E5DE] bg-white px-3 py-1.5 text-[14px] font-normal text-[#5C6A6E] transition active:bg-[#F7F8F4]"
    onClick={onClick}
    type="button"
  >
    <ArrowLeft className="h-4 w-4" />
    {label}
  </button>
);

export const AppointmentsWizardPage = (): JSX.Element => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast, updateToast, dismissToast } = useToast();
  const [searchParams] = useSearchParams();
  const [currentStep, setCurrentStep] = useState<WizardStep>("doctor");
  const [selectedSpecializationId, setSelectedSpecializationId] = useState<number | null>(null);
  const [doctorSearchValue, setDoctorSearchValue] = useState("");
  const [selectedDoctorId, setSelectedDoctorId] = useState<number | null>(null);
  const [availabilityViewMode, setAvailabilityViewMode] = useState<AvailabilityViewMode>("week");
  const [availabilityPeriodIndex, setAvailabilityPeriodIndex] = useState(0);
  const [selectedSlot, setSelectedSlot] = useState<WizardSelectedSlot | null>(null);
  // MED-LOC-002: unele clinici au medici care lucreaza in mai multe locatii. Fara acest filtru
  // se lua primul program al zilei si nu se stia in ce locatie ajunge programarea.
  // MED-UX-035: locatia aleasa in wizard rămâne pana e schimbata manual (sau „toate”).
  const [scheduleLocationId, setScheduleLocationId] = useState<number | "all">(() => {
    try {
      const salvat = window.localStorage.getItem("medreminder.wizard-location");
      const numar = Number(salvat);

      return salvat === "all" || salvat === null || !Number.isInteger(numar) || numar <= 0 ? "all" : numar;
    } catch {
      return "all";
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem("medreminder.wizard-location", String(scheduleLocationId));
    } catch {
      // localStorage poate fi blocat; alegerea rămâne valabila pentru sesiunea curenta.
    }
  }, [scheduleLocationId]);
  const [activeHold, setActiveHold] = useState<AppointmentHold | null>(null);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [holdNowTick, setHoldNowTick] = useState(() => Date.now());
  const lastHoldExtendRef = useRef(0);
  const holdIdRef = useRef<number | null>(null);
  // MED-UX-WIZ-014: butonul „Adaugă pacient” duce la formularul de pacient nou (scroll la el).
  const newPatientPanelRef = useRef<HTMLDivElement | null>(null);
  const stepContentRef = useRef<HTMLDivElement | null>(null);
  const [patientMode, setPatientMode] = useState<PatientMode>("existing");
  /** MED-UX-WIZ-019: după „Adaugă pacient”, lista de pacienți dispare — rămîne formularul. */
  const [patientListHidden, setPatientListHidden] = useState(false);
  const [patientSearchValue, setPatientSearchValue] = useState("");
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(null);
  const [resolvedNewPatientId, setResolvedNewPatientId] = useState<number | null>(null);
  const [newPatientDraft, setNewPatientDraft] = useState<WizardPatientDraft>(DEFAULT_NEW_PATIENT_DRAFT);
  const [appointmentNotes, setAppointmentNotes] = useState("");
  const [isSuccessStateVisible, setIsSuccessStateVisible] = useState(false);
  const [isConfirmVisible, setIsConfirmVisible] = useState(false);
  const toastIdRef = useRef<string | null>(null);
  const wizardQuery = searchParams.toString();
  const prefillDinUrl = useMemo(() => {
    const params = new URLSearchParams(wizardQuery);

    return {
      doctorId: parseNumericParam(params.get("doctor_id")),
      patientId: parseNumericParam(params.get("patient_id")),
      locationId: parseNumericParam(params.get("location_id")),
      start: params.get("start")?.trim() ?? "",
      end: params.get("end")?.trim() ?? "",
      phone: params.get("phone")?.trim() ?? "",
      name: params.get("name")?.trim() ?? "",
    };
  }, [wizardQuery]);
  const urlArePrefill =
    prefillDinUrl.doctorId !== null ||
    prefillDinUrl.patientId !== null ||
    prefillDinUrl.locationId !== null ||
    prefillDinUrl.start !== "" ||
    prefillDinUrl.end !== "" ||
    prefillDinUrl.phone !== "" ||
    prefillDinUrl.name !== "";
  // MED-UX-WIZ-016: daca URL-ul a ajuns fara parametri (pagina s-a reincarcat / a fost
  // redeschisa, ex. reincarcarea automata dupa deploy), pre-completarea cererii se ia din
  // sesiune (a fost salvata la apasarea „Programează” din /cereri).
  const [prefillStocat] = useState<WizardPrefill | null>(() => readWizardPrefill());
  const prefill = urlArePrefill || prefillStocat === null ? prefillDinUrl : prefillStocat;
  useEffect(() => {
    clearWizardPrefill();
  }, []);
  const prefillDoctorId = prefill.doctorId;
  const prefillPatientId = prefill.patientId;
  // MED-UX-WIZ-002: orasul/locatia identificata in cerere — wizardul pornește filtrat pe ea.
  const prefillLocationId = prefill.locationId;
  const prefillStart = prefill.start;
  const prefillEnd = prefill.end;
  // MED-UX-WIZ-001: din /cereri vin și numele și telefonul pacientului, ca sa nu fie tastate.
  const prefillPhone = prefill.phone;
  const prefillName = prefill.name;
  // MED-UX-WIZ-015: venind din /cereri, aproape sigur este un pacient nou — formularul lui merge primul.
  const sosesteDinCerere = prefillPhone !== "" || prefillName !== "";
  const today = getStartOfDay(new Date());

  const specializationsQuery = useQuery({
    queryKey: ["appointment-specializations-options"],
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

  const patientsQuery = useQuery({
    queryKey: ["appointment-patients-options"],
    queryFn: async () =>
      loadAllPages<PatientListItem>("/patients", {
        is_active: true,
        sort_by: "patient_id",
        sort_direction: "asc",
      }),
  });

  const doctorSchedulesQuery = useQuery({
    queryKey: ["doctor-schedules", selectedDoctorId],
    queryFn: async () => getDoctorSchedules(selectedDoctorId as number),
    enabled: selectedDoctorId !== null,
  });

  // MED-LOC-002: numele locatiilor, ca sa se vada in ce locatie se face programarea.
  const wizardLocationsQuery = useQuery({
    queryKey: ["wizard-locatii"],
    queryFn: listClinicLocations,
    staleTime: 10 * 60_000,
  });
  const wizardLocations = wizardLocationsQuery.data ?? [];
  const doctorLocationIds = useMemo(() => {
    const iduri = new Set<number>();

    for (const program of doctorSchedulesQuery.data?.schedules ?? []) {
      if (program.is_active) {
        iduri.add(program.location_id);
      }
    }

    return iduri;
  }, [doctorSchedulesQuery.data]);
  const doctorLocations = useMemo(
    () => wizardLocations.filter((locatie) => doctorLocationIds.has(locatie.location_id)),
    [wizardLocations, doctorLocationIds],
  );
  const locationNameOf = useCallback(
    (locationId: number | null | undefined): string | null =>
      locationId === null || locationId === undefined
        ? null
        : (wizardLocations.find((locatie) => locatie.location_id === locationId)?.name ?? null),
    [wizardLocations],
  );

  const appointmentsAvailabilityQuery = useQuery({
    queryKey: ["appointments-availability", selectedDoctorId],
    queryFn: async () =>
      loadAllPages<AppointmentListItem>("/appointments", {
        sort_by: "start_date_time",
        sort_direction: "asc",
      }),
    enabled: selectedDoctorId !== null,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  const specializations = specializationsQuery.data ?? [];
  const allDoctors = useMemo(
    () => (doctorsQuery.data?.items ?? []).filter((doctor) => doctor.is_active),
    [doctorsQuery.data?.items],
  );

  const holdsWindow = useMemo(() => {
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    // MED-GCAL-BUSY-002: aceeasi limita ca in API (maxim 62 de zile).
    const to = new Date(from.getTime() + GOOGLE_CALENDAR_BUSY_WINDOW_DAYS * 24 * 60 * 60 * 1000);

    return { from: from.toISOString(), to: to.toISOString() };
  }, []);

  const holdsQuery = useQuery({
    queryKey: ["appointment-holds", selectedDoctorId, holdsWindow.from, holdsWindow.to],
    queryFn: async () => listActiveAppointmentHolds(selectedDoctorId as number, holdsWindow.from, holdsWindow.to),
    enabled: selectedDoctorId !== null,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  // MED-GCAL-BUSY-001: evenimentele puse manual de medic in Google Calendar blocheaza sloturile.
  const googleBusyQuery = useQuery({
    queryKey: ["google-calendar-busy", selectedDoctorId, holdsWindow.from, holdsWindow.to],
    queryFn: async () => getGoogleCalendarBusy(selectedDoctorId as number, holdsWindow.from, holdsWindow.to),
    enabled: selectedDoctorId !== null,
    refetchOnWindowFocus: true,
    // reimprospatare automata: un eveniment adaugat manual in Google apare in grila
    // fara sa fie nevoie de refresh de pagina
    refetchInterval: 60_000,
    staleTime: 60_000,
    retry: false,
  });

  const googleBusyIntervals = useMemo(() => googleBusyQuery.data?.busy ?? [], [googleBusyQuery.data]);

  const patients = patientsQuery.data ?? [];
  const selectedDoctor = useMemo(
    () => allDoctors.find((doctor) => doctor.doctor_id === selectedDoctorId) ?? null,
    [allDoctors, selectedDoctorId],
  );

  const visibleSpecializations = useMemo(() => {
    return specializations.filter((specialization) =>
      allDoctors.some((doctor) => doctor.specialization_id === specialization.specialization_id),
    );
  }, [allDoctors, specializations]);

  const normalizedDoctorSearchValue = doctorSearchValue.trim().toLocaleLowerCase();
  const filteredDoctors = useMemo(() => {
    return allDoctors.filter((doctor) => {
      const matchesSpecialization =
        selectedSpecializationId === null || doctor.specialization_id === selectedSpecializationId;
      const matchesSearch =
        normalizedDoctorSearchValue === "" ||
        doctor.doctor_display_name.toLocaleLowerCase().includes(normalizedDoctorSearchValue);

      return matchesSpecialization && matchesSearch;
    });
  }, [allDoctors, normalizedDoctorSearchValue, selectedSpecializationId]);

  const normalizedPatientSearchValue = patientSearchValue.trim().toLocaleLowerCase();
  const cifreCautarePacient = patientSearchValue.replace(/\D/g, "");
  const filteredPatients = useMemo(() => {
    const baseItems = patients.filter((patient) => {
      if (normalizedPatientSearchValue === "") {
        return true;
      }

      // MED-UX-WIZ-021: căutarea după telefon compară cifrele („+40744750998” = „0744750998”).
      return (
        patient.patient_display_name.toLocaleLowerCase().includes(normalizedPatientSearchValue) ||
        patient.phone_number.includes(patientSearchValue.trim()) ||
        (cifreCautarePacient.length >= 3 &&
          phoneMatchKey(patient.phone_number).includes(cifreCautarePacient.slice(-9))) ||
        (patient.cnp ?? "").includes(patientSearchValue.trim())
      );
    });

    return baseItems.slice(0, 8);
  }, [cifreCautarePacient, normalizedPatientSearchValue, patientSearchValue, patients]);

  const exactPhoneMatch = useMemo(() => {
    const normalizedPhone = phoneMatchKey(newPatientDraft.phone_number);

    if (normalizedPhone === "") {
      return null;
    }

    return (
      patients.find(
        (patient) =>
          patient.patient_id !== resolvedNewPatientId && phoneMatchKey(patient.phone_number) === normalizedPhone,
      ) ?? null
    );
  }, [newPatientDraft.phone_number, patients, resolvedNewPatientId]);

  const exactCnpMatch = useMemo(() => {
    const normalizedCnp = normalizePatientCnpInput(newPatientDraft.cnp);

    if (normalizedCnp.length !== 13) {
      return null;
    }

    return (
      patients.find(
        (patient) =>
          patient.patient_id !== resolvedNewPatientId && normalizePatientCnpInput(patient.cnp ?? "") === normalizedCnp,
      ) ?? null
    );
  }, [newPatientDraft.cnp, patients, resolvedNewPatientId]);

  const newPatientDuplicates = useMemo(() => {
    const matches: Array<{ patient: PatientListItem; reason: string }> = [];

    if (exactCnpMatch !== null) {
      matches.push({ patient: exactCnpMatch, reason: "CNP" });
    }

    if (
      exactPhoneMatch !== null &&
      (exactCnpMatch === null || exactPhoneMatch.patient_id !== exactCnpMatch.patient_id)
    ) {
      matches.push({ patient: exactPhoneMatch, reason: "număr de telefon" });
    }

    return matches;
  }, [exactCnpMatch, exactPhoneMatch]);

  const selectedPatient = useMemo(
    () => patients.find((patient) => patient.patient_id === selectedPatientId) ?? null,
    [patients, selectedPatientId],
  );
  const derivedNewPatientDemographics = useMemo(
    () => previewPatientDemographicsFromCnp(newPatientDraft.cnp),
    [newPatientDraft.cnp],
  );
  const hasInvalidNewPatientCnp = useMemo(() => {
    const normalizedCnp = normalizePatientCnpInput(newPatientDraft.cnp);

    return normalizedCnp.length === 13 && parsePatientDemographicsFromCnp(normalizedCnp) === null;
  }, [newPatientDraft.cnp]);
  useEffect(() => {
    // Cat timp lista se incarca, patients.length este 0: nu comutam pe"Pacient nou"prematur.
    if (patientsQuery.isLoading) {
      return;
    }

    if (patients.length === 0) {
      setPatientMode("new");
      return;
    }

    if (prefillPatientId !== null) {
      setPatientMode("existing");
    }
  }, [patients.length, patientsQuery.isLoading, prefillPatientId]);

  useEffect(() => {
    if (prefillPatientId === null || patients.length === 0) {
      return;
    }

    const prefilledPatient = patients.find((patient) => patient.patient_id === prefillPatientId);

    if (prefilledPatient !== undefined) {
      setSelectedPatientId(prefilledPatient.patient_id);
      setPatientMode("existing");
    }
  }, [patients, prefillPatientId]);

  useEffect(() => {
    if (patientMode !== "new" && resolvedNewPatientId !== null) {
      setResolvedNewPatientId(null);
    }
  }, [patientMode, resolvedNewPatientId]);

  useEffect(() => {
    if (resolvedNewPatientId === null) {
      return;
    }

    setResolvedNewPatientId(null);
  }, [newPatientDraft.cnp, newPatientDraft.city, newPatientDraft.patient_display_name, newPatientDraft.phone_number]);

  useEffect(() => {
    if (prefillLocationId === null) {
      return;
    }

    setScheduleLocationId(prefillLocationId);
  }, [prefillLocationId]);

  // MED-UX-WIZ-015: orașul din locația cererii se pune și în formularul de pacient nou,
  // ca operatorul sa completeze doar CNP-ul.
  useEffect(() => {
    if (prefillLocationId === null || wizardLocations.length === 0) {
      return;
    }

    const oras = (wizardLocations.find((locatie) => locatie.location_id === prefillLocationId)?.city ?? "").trim();

    if (oras === "") {
      return;
    }

    setNewPatientDraft((draft) => (draft.city === "" ? { ...draft, city: oras } : draft));
  }, [prefillLocationId, wizardLocations]);

  /**
   * MED-UX-WIZ-005: nu mai exista cardul „Toate locațiile” — se lucreaza pe o singura locatie.
   * Daca selectia curenta nu este o locatie a medicului (ex. „all” din localStorage), se alege
   * locatia principala (Craiova daca medicul lucreaza acolo, altfel prima din lista).
   */
  useEffect(() => {
    if (doctorLocations.length === 0) {
      return;
    }

    const esteValida =
      scheduleLocationId !== "all" &&
      doctorLocations.some((locatie) => locatie.location_id === scheduleLocationId);

    if (esteValida) {
      return;
    }

    const principala =
      doctorLocations.find((locatie) => (locatie.city ?? locatie.name).toLowerCase().includes("craiova")) ??
      doctorLocations[0];

    setScheduleLocationId(principala.location_id);
  }, [doctorLocations, scheduleLocationId]);

  useEffect(() => {
    if (prefillDoctorId === null || allDoctors.length === 0) {
      return;
    }

    const prefilledDoctor = allDoctors.find((doctor) => doctor.doctor_id === prefillDoctorId);

    if (prefilledDoctor !== undefined) {
      setSelectedSpecializationId(prefilledDoctor.specialization_id);
      setSelectedDoctorId(prefilledDoctor.doctor_id);
      // MED-UX-WIZ-002: medicul din cerere este deja ales, deci se deschide direct zona „Ora”.
      setCurrentStep((curent) => (curent === "doctor" ? "schedule" : curent));
    }
  }, [allDoctors, prefillDoctorId]);

  // MED-UX-WIZ-001: telefonul și numele din cerere se pun în căutare și în formularul de pacient
  // nou (daca nu exista deja în clinică), ca operatorul sa nu scrie nimic din tastatură.
  useEffect(() => {
    if (prefillPhone === "" && prefillName === "") {
      return;
    }

    // MED-UX-WIZ-021: venind din cerere, căutarea în lista de pacienți nu are rost — pacientul
    // se caută automat după telefon. Lista rămîne la un clic („Caută în pacienții existenți”).
    setPatientListHidden(true);

    if (prefillPhone !== "") {
      setPatientSearchValue((curent) => (curent === "" ? prefillPhone : curent));
    }

    setNewPatientDraft((draft) => ({
      ...draft,
      phone_number: draft.phone_number === "" ? prefillPhone : draft.phone_number,
      patient_display_name: draft.patient_display_name === "" ? prefillName : draft.patient_display_name,
    }));
  }, [prefillName, prefillPhone]);

  // MED-UX-WIZ-001: daca telefonul cererii corespunde EXACT unui pacient din clinică, acesta e
  // preselectat; dacă nu corespunde niciunuia, pasul pornește pe „Pacient nou” cu nume + telefon
  // deja completate (rămân doar CNP și orașul).
  useEffect(() => {
    if (prefillPhone === "" || prefillPatientId !== null || patients.length === 0 || selectedPatientId !== null) {
      return;
    }

    const telefon = phoneMatchKey(prefillPhone);
    const potriviti = patients.filter((patient) => phoneMatchKey(patient.phone_number) === telefon);

    if (potriviti.length === 1) {
      setSelectedPatientId(potriviti[0].patient_id);
      setPatientMode("existing");
      return;
    }

    if (potriviti.length === 0) {
      setPatientMode("new");
    }
  }, [patients, prefillPatientId, prefillPhone, selectedPatientId]);

  useEffect(() => {
    if (selectedDoctorId === null) {
      return;
    }

    const selectedDoctorStillVisible = allDoctors.some((doctor) => doctor.doctor_id === selectedDoctorId);

    if (!selectedDoctorStillVisible) {
      setSelectedDoctorId(null);
      setSelectedSlot(null);
      setCurrentStep("doctor");
    }
  }, [allDoctors, selectedDoctorId]);

  useEffect(() => {
    if (selectedDoctorId === null) {
      return;
    }

    const selectedDoctorStillMatchesFilter = filteredDoctors.some((doctor) => doctor.doctor_id === selectedDoctorId);

    if (!selectedDoctorStillMatchesFilter) {
      setSelectedDoctorId(null);
      setSelectedSlot(null);
      setCurrentStep("doctor");
    }
  }, [filteredDoctors, selectedDoctorId]);

  const availabilityAnchorDate = useMemo(() => {
    return addDays(today, availabilityPeriodIndex * (availabilityViewMode === "week" ? 7 : 30));
  }, [availabilityPeriodIndex, availabilityViewMode, today]);

  /**
   * MED-UX-WIZ-013: orizont de 60 de zile pentru calcul (in limita ferestrei Google de 62 de zile),
   * ca zona „Ora” sa poata arata mereu primele 4-5 zile libere, chiar daca saptamana curenta e plina.
   * Comutatorul „Lună/Săptămână” muta doar punctul de pornire (‹ ›).
   */
  const availabilityRange = useMemo(
    () => buildAvailabilityRangeFromStart(availabilityAnchorDate, 60),
    [availabilityAnchorDate],
  );

  // MED-SCHED-NWD-001 / MED-SCHED-OFF-001: zilele inchise ale clinicii si zilele libere ale medicului.
  const rangeStartIso = availabilityRange[0]?.value ?? toDateValue(today);
  const rangeEndIso = availabilityRange[availabilityRange.length - 1]?.value ?? toDateValue(today);

  const nonWorkingDaysQuery = useQuery({
    queryKey: ["non-working-days", rangeStartIso, rangeEndIso],
    queryFn: async () => getNonWorkingDays(rangeStartIso, rangeEndIso),
  });
  const nonWorkingCalendar = useMemo(
    () => buildNonWorkingCalendar(nonWorkingDaysQuery.data),
    [nonWorkingDaysQuery.data],
  );

  const doctorDaysOffQuery = useQuery({
    queryKey: ["doctor-days-off", selectedDoctorId, rangeStartIso, rangeEndIso],
    queryFn: async () => getDoctorDaysOff(selectedDoctorId as number, rangeStartIso, rangeEndIso),
    enabled: selectedDoctorId !== null,
  });
  const doctorDaysOffSet = useMemo(
    () => new Set((doctorDaysOffQuery.data?.days ?? []).map((zi) => zi.day_date)),
    [doctorDaysOffQuery.data],
  );

  const doctorAppointments = useMemo(() => {
    if (selectedDoctorId === null) {
      return [];
    }

    return (appointmentsAvailabilityQuery.data ?? []).filter(
      (appointment) => appointment.doctor_id === selectedDoctorId,
    );
  }, [appointmentsAvailabilityQuery.data, selectedDoctorId]);

  // MED-SLOT-007: aceleasi date ca la agentul vocal — pasul grilei + intervalele ocupate din MedSoft.
  const medsoftBusy = useMedsoftBusy(
    availabilityRange.length > 0 ? new Date(`${availabilityRange[0].value}T00:00:00`) : new Date(),
    Math.max(1, availabilityRange.length),
    selectedDoctorId,
  );
  const medsoftBlocks = medsoftBusy.blocks;
  const medsoftStepForDoctor = selectedDoctorId === null ? null : medsoftBusy.stepFor(selectedDoctorId);

  const availabilityDays = useMemo<AvailabilityDay[]>(() => {
    if (selectedDoctorId === null || doctorSchedulesQuery.data === undefined) {
      return [];
    }
    return availabilityRange.map((day) => {
      const weekday = getScheduleWeekdayFromLocalDate(day.value);
      // MED-SCHED-REC-001: programul se ia in calcul doar daca chiar are loc in ziua respectiva
      // (săptămânal / din N în N săptămâni / lunar), nu doar pentru ca e aceeasi zi a săptămânii.
      const programeZi = doctorSchedulesQuery.data.schedules.filter(
        (item) => item.weekday === weekday && item.is_active && scheduleOccursOn(item, day.value),
      );
      // MED-LOC-002: cand medicul are program in mai multe locatii in aceeasi zi, se foloseste
      // locatia aleasa; pe"toate", primul program (comportamentul de dinainte).
      const schedule =
        (scheduleLocationId === "all"
          ? programeZi[0]
          : programeZi.find((item) => item.location_id === scheduleLocationId)) ?? null;

      // MED-SCHED-NWD-001 / MED-SCHED-OFF-001: ziua nelucratoare sau ziua libera a medicului nu are ore.
      // MED-UX-WIZ-011: se păstreaza separat, ca cardul sa spuna „zi liberă” vs „fără program” vs „închis”.
      const ziLiberaMedic = doctorDaysOffSet.has(day.value);
      const ziInchisaClinica = nonWorkingCalendar.isClosed(
        day.value,
        scheduleLocationId === "all" ? null : scheduleLocationId,
      );
      const ziInchisa = ziInchisaClinica || ziLiberaMedic;

      if (schedule === null || ziInchisa) {
        return {
          ...day,
          allSlots: [],
          availableSlots: [],
          schedule: null,
          dayState: ziLiberaMedic ? "day_off" : ziInchisaClinica ? "closed" : "no_schedule",
        };
      }

      const allSlots = buildQuickSlots(day.value, schedule, medsoftStepForDoctor);
      const activeHolds = holdsQuery.data ?? [];
      const availableSlots = allSlots.filter((slot) => {
        if (new Date(slot.start).getTime() < Date.now()) {
          return false;
        }

        if (doctorAppointments.some((appointment) => intersectsWithAppointment(slot, appointment))) {
          return false;
        }

        if (googleBusyIntervals.some((interval) => intersectsWithBusyInterval(slot, interval))) {
          return false;
        }

        // MED-SLOT-007: aceleasi blocari ca la agentul vocal (intervalele ocupate in MedSoft).
        if (
          medsoftBlocks.some(
            (block) =>
              new Date(slot.start).getTime() < new Date(block.end_date_time).getTime() &&
              new Date(slot.end).getTime() > new Date(block.start_date_time).getTime(),
          )
        ) {
          return false;
        }

        return !activeHolds.some((hold) => {
          if (activeHold !== null && hold.hold_id === activeHold.hold_id) {
            return false;
          }

          return (
            new Date(slot.start).getTime() < new Date(hold.end_date_time).getTime() &&
            new Date(slot.end).getTime() > new Date(hold.start_date_time).getTime()
          );
        });
      });

      return {
        ...day,
        allSlots,
        availableSlots,
        schedule,
        dayState: availableSlots.length > 0 ? "free" : "booked",
      };
    });
  }, [
    availabilityRange,
    doctorAppointments,
    doctorSchedulesQuery.data,
    selectedDoctorId,
    holdsQuery.data,
    activeHold,
    googleBusyIntervals,
    scheduleLocationId,
    medsoftBlocks,
    medsoftStepForDoctor,
    doctorDaysOffSet,
    nonWorkingCalendar,
  ]);

  const visibleAvailabilityDays = useMemo(
    () => availabilityDays.filter((day) => day.schedule !== null),
    [availabilityDays],
  );

  /**
   * MED-UX-WIZ-012: se afiseaza DOAR zilele care AU locuri libere (urmatoarele 5) — operatorul
   * programeaza rapid si nu trebuie sa caute printre zile ocupate / fara program / zi libera.
   * (Componenta `ScheduleGrid` stie si eticheta „ocupat”/„fără program”, dar aici nu trimitem
   * astfel de zile.)
   */
  const scheduleGridDays = useMemo(
    () =>
      availabilityDays
        .filter((day) => day.dayState === "free")
        .slice(0, 5)
        .map((day) => {
          const monthLabel = day.display.startsWith(day.dayNumber)
            ? day.display.slice(day.dayNumber.length).trim()
            : day.display;

          // Doar orele libere ale zilei — cele ocupate nu se mai afiseaza.
          return {
            dateValue: day.value,
            dateLabel: `${day.title} ${day.dayNumber} ${monthLabel}`.trim(),
            state: "free" as const,
            slots: day.availableSlots.map((slot) => ({
              start: slot.start,
              end: slot.end,
              label: slot.label,
              state: "available" as const,
            })),
          };
        }),
    [availabilityDays],
  );

  useEffect(() => {
    if (prefillStart === "" || prefillEnd === "") {
      return;
    }

    // MED-UX-WIZ-001: intervalul cerut se afiseaza imediat (ora locala, nu textul UTC din URL);
    // rezervarea temporara o face efectul de mai jos, imediat ce medicul este cunoscut.
    const start = new Date(prefillStart);
    const end = new Date(prefillEnd);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return;
    }

    setSelectedSlot((currentValue) => {
      if (currentValue !== null) {
        return currentValue;
      }

      return {
        start_date_time: prefillStart,
        end_date_time: prefillEnd,
        day_value: toDateValue(start),
        label: `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`,
        // MED-LOC-002: pre-completarea din cererea vocala nu aduce locatia; se alege in pas.
        location_id: null,
      };
    });
  }, [prefillEnd, prefillStart]);

  useEffect(() => {
    if (selectedSlot === null) {
      return;
    }

    const slotStillExists = availabilityDays.some((day) =>
      day.availableSlots.some(
        (slot) => slot.start === selectedSlot.start_date_time && slot.end === selectedSlot.end_date_time,
      ),
    );

    if (!slotStillExists && selectedSlot.start_date_time !== prefillStart) {
      setSelectedSlot(null);
    }
  }, [availabilityDays, prefillStart, selectedSlot]);

  const availabilityPeriodLabel = useMemo(() => buildAvailabilityPeriodLabel(availabilityRange), [availabilityRange]);
  const selectedSlotDurationMinutes = useMemo(() => {
    if (selectedSlot === null) {
      return null;
    }

    const startDate = new Date(selectedSlot.start_date_time);
    const endDate = new Date(selectedSlot.end_date_time);
    const durationMinutes = Math.round((endDate.getTime() - startDate.getTime()) / 60_000);

    return Number.isFinite(durationMinutes) && durationMinutes > 0 ? durationMinutes : null;
  }, [selectedSlot]);

  const canContinueFromDoctor = selectedDoctorId !== null;
  const releaseActiveHold = useCallback(async (): Promise<void> => {
    const holdId = holdIdRef.current;

    holdIdRef.current = null;
    setActiveHold(null);

    if (holdId === null) {
      return;
    }

    try {
      await releaseAppointmentHold(holdId);
    } catch {
      // expirarea din PostgreSQL este mecanismul de recuperare daca requestul esueaza
    }
  }, []);

  const handleSelectSlot = useCallback(
    async (
      dayValue: string,
      slot: { start: string; end: string; label: string },
      locationId: number | null,
    ): Promise<void> => {
      if (selectedDoctorId === null) {
        return;
      }

      setHoldError(null);
      await releaseActiveHold();

      try {
        const hold = await createAppointmentHold({
          doctor_id: selectedDoctorId,
          start_date_time: toApiDateTime(slot.start),
          end_date_time: toApiDateTime(slot.end),
          // MED-LOC-003: serverul deduce locatia din programul medicului; trimiterea ei
          // explicita este respinsa de validare (cauza erorii „Nu am putut rezerva temporar”).
        });

        holdIdRef.current = hold.hold_id;
        lastHoldExtendRef.current = Date.now();
        setActiveHold(hold);
        setHoldNowTick(Date.now());
        setSelectedSlot({
          start_date_time: slot.start,
          end_date_time: slot.end,
          label: slot.label,
          day_value: dayValue,
          location_id: locationId,
        });
        void queryClient.invalidateQueries({ queryKey: ["appointment-holds"] });
        // Slotul ales e confirmarea pasului 2: pasul urmator se activeaza automat.
        setCurrentStep("patient");
      } catch (error) {
        setSelectedSlot(null);
        const status = error instanceof AxiosError ? error.response?.status : undefined;
        setHoldError(
          status === 409
            ? "Intervalul este ocupat. Reîncărcăm disponibilitatea, alegeți alt interval."
            : status === 403
              ? "Contul curent nu poate rezerva intervale. Intrați cu un cont al clinicii (administrator sau recepție)."
              : status === 400
                ? "Intervalul nu mai este disponibil. Reîncărcați disponibilitatea și alegeți alt interval."
                : "Nu am putut rezerva temporar intervalul. Reîncercați.",
        );
        void queryClient.invalidateQueries({ queryKey: ["appointments-availability"] });
        void queryClient.invalidateQueries({ queryKey: ["appointment-holds"] });
      }
    },
    [queryClient, releaseActiveHold, selectedDoctorId],
  );

  /**
   * MED-UX-WIZ-001: când ecranul vine cu intervalul dorit deja în URL (`start`/`end`, ex. din
   * cererea vocală „Programează”), intervalul se rezervă temporar automat și wizardul sare direct
   * la pasul „Pacient”. Înainte prefilled slot nu putea fi trimis (lipsea HOLD-ul) și operatorul
   * trebuia oricum să apese celula din grilă.
   */
  const prefillHoldRef = useRef("");
  useEffect(() => {
    if (prefillStart === "" || prefillEnd === "" || selectedDoctorId === null) {
      return;
    }

    const cheie = `${selectedDoctorId}:${prefillStart}:${prefillEnd}`;

    if (prefillHoldRef.current === cheie) {
      return;
    }

    const start = new Date(prefillStart);
    const end = new Date(prefillEnd);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return;
    }

    prefillHoldRef.current = cheie;
    void handleSelectSlot(
      toDateValue(start),
      {
        start: start.toISOString(),
        end: end.toISOString(),
        label: `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`,
      },
      null,
    );
  }, [handleSelectSlot, prefillEnd, prefillStart, selectedDoctorId]);

  useEffect(() => {
    if (activeHold === null) {
      return;
    }

    const timer = window.setInterval(() => setHoldNowTick(Date.now()), 1000);

    return () => window.clearInterval(timer);
  }, [activeHold]);

  // La fiecare schimbare de pas, zona activă intră automat în ecran (fără scroll manual).
  useEffect(() => {
    const node = stepContentRef.current;

    if (node === null) {
      return;
    }

    node.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [currentStep]);

  useEffect(() => {
    if (activeHold === null) {
      return;
    }

    if (new Date(activeHold.expires_at).getTime() <= holdNowTick) {
      holdIdRef.current = null;
      setActiveHold(null);
      setSelectedSlot(null);
      setHoldError("Rezervarea temporara a expirat. Alegeti din nou intervalul.");
      void queryClient.invalidateQueries({ queryKey: ["appointments-availability"] });
    }
  }, [activeHold, holdNowTick, queryClient]);

  // prelungire doar pe activitate reala (max o data la 30s), niciodata pe timer
  useEffect(() => {
    const holdId = holdIdRef.current;

    if (holdId === null) {
      return;
    }

    const now = Date.now();

    if (now - lastHoldExtendRef.current < 30_000) {
      return;
    }

    lastHoldExtendRef.current = now;
    extendAppointmentHold(holdId)
      .then((hold) => {
        setActiveHold(hold);
        setHoldNowTick(Date.now());
      })
      .catch(() => {
        // expirarea rămâne mecanismul de siguranta
      });
  }, [
    currentStep,
    newPatientDraft.cnp,
    newPatientDraft.city,
    newPatientDraft.patient_display_name,
    newPatientDraft.phone_number,
    selectedPatientId,
  ]);

  useEffect(
    () => () => {
      void releaseActiveHold();
    },
    [releaseActiveHold],
  );

  useEffect(() => {
    if (!isConfirmVisible) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setIsConfirmVisible(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isConfirmVisible]);

  const canContinueFromSchedule = selectedSlot !== null;
  // MED-UX-WIZ-018: CNP-ul nu e obligatoriu la programare (se poate completa la recepție,
  // când pacientul ajunge în clinică); dacă totuși e scris, trebuie sa fie valid.
  const cnpDraftValid =
    newPatientDraft.cnp.trim() === "" ||
    (derivedNewPatientDemographics !== null && !hasInvalidNewPatientCnp);
  const canSubmit =
    selectedDoctorId !== null &&
    selectedSlot !== null &&
    activeHold !== null &&
    ((patientMode === "existing" && selectedPatientId !== null) ||
      (patientMode === "new" &&
        newPatientDraft.patient_display_name.trim() !== "" &&
        newPatientDraft.city.trim() !== "" &&
        newPatientDraft.phone_number.trim() !== "" &&
        cnpDraftValid &&
        newPatientDuplicates.length === 0));

  /**
   * MED-UX-WIZ-017: butonul de finalizare este inactiv pana cand lipsesc date; utilizatorul
   * trebuie sa vada CE lipsește, nu doar un buton stins.
   */
  const missingForSubmit = useMemo((): string | null => {
    if (selectedDoctorId === null) {
      return "Alege medicul.";
    }

    if (selectedSlot === null) {
      return "Alege o oră din program.";
    }

    if (activeHold === null) {
      return "Rezervă din nou ora — temporizarea a expirat.";
    }

    if (patientMode === "existing") {
      return selectedPatientId === null ? "Alege un pacient din listă sau creează unul nou." : null;
    }

    if (newPatientDraft.patient_display_name.trim() === "") {
      return "Scrie numele pacientului.";
    }

    if (newPatientDraft.phone_number.trim() === "") {
      return "Scrie telefonul pacientului.";
    }

    if (newPatientDraft.city.trim() === "") {
      return "Scrie orașul.";
    }

    if (newPatientDraft.cnp.trim() !== "" && derivedNewPatientDemographics === null) {
      return "CNP-ul nu este valid (13 cifre, prima cifră 1-9).";
    }

    if (newPatientDuplicates.length > 0) {
      return `Există deja un pacient cu ${
        newPatientDuplicates[0].reason === "CNP" ? "acest CNP" : "acest număr de telefon"
      } — folosește-l pe cel existent.`;
    }

    return null;
  }, [
    activeHold,
    derivedNewPatientDemographics,
    newPatientDraft.city,
    newPatientDraft.cnp,
    newPatientDraft.patient_display_name,
    newPatientDraft.phone_number,
    newPatientDuplicates.length,
    patientMode,
    selectedDoctorId,
    selectedPatientId,
    selectedSlot,
  ]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (patientMode === "new" && newPatientDuplicates.length > 0) {
        const duplicate = newPatientDuplicates[0];
        throw new Error(
          `Există deja un pacient cu acest ${duplicate.reason}: ${duplicate.patient.patient_display_name}. Folosește pacientul existent.`,
        );
      }

      if (selectedDoctorId === null || selectedSlot === null || activeHold === null) {
        throw new Error("Rezervarea temporară a intervalului lipsește sau a expirat.");
      }

      // Pacientul nou este trimis în ACEEAȘI cerere cu programarea, ca să fie
      // creat atomic în tranzacția backendului. Un conflict => zero pacienți orfani.
      const basePayload = {
        doctor_id: selectedDoctorId,
        start_date_time: toApiDateTime(selectedSlot.start_date_time),
        end_date_time: toApiDateTime(selectedSlot.end_date_time),
        appointment_notes: appointmentNotes.trim() === "" ? null : appointmentNotes.trim(),
        hold_id: activeHold.hold_id,
        // MED-LOC-002: aceeasi locatie ca a rezervarii temporare (altfel serverul o deduce).
        ...(selectedSlot.location_id === null ? {} : { location_id: selectedSlot.location_id }),
      };

      if (patientMode === "new") {
        return createAppointment({
          ...basePayload,
          new_patient: {
            patient_display_name: newPatientDraft.patient_display_name.trim(),
            cnp: newPatientDraft.cnp.trim(),
            city: newPatientDraft.city.trim(),
            phone_number: newPatientDraft.phone_number.trim(),
          },
        });
      }

      const resolvedPatientId = selectedPatientId ?? resolvedNewPatientId;

      if (resolvedPatientId === null) {
        throw new Error("Programarea nu este completă.");
      }

      return createAppointment({ ...basePayload, patient_id: resolvedPatientId });
    },
    onMutate: () => {
      const toastId = showToast({
        variant: "loading",
        title: "Adăugăm programarea",
        description: "Trimitem datele către endpointul real al backend-ului.",
      });

      toastIdRef.current = toastId;
      return { toastId };
    },
    onSuccess: async (_data, _variables, context) => {
      await queryClient.invalidateQueries({ queryKey: ["appointments"] });
      await queryClient.invalidateQueries({ queryKey: ["appointment-patients-options"] });
      await queryClient.invalidateQueries({ queryKey: ["google-calendar-busy"] });

      if (context?.toastId !== undefined) {
        dismissToast(context.toastId);
      }

      setIsSuccessStateVisible(true);
      showToast({
        variant: "success",
        title: "Programarea a fost adăugată",
        description: "Lista reală de programări a fost marcată pentru reîmprospătare.",
      });

      window.setTimeout(() => {
        navigate("/programari", {
          state: { successMessage: "Programarea a fost adăugată cu succes." },
        });
      }, 900);
    },
    onError: (error: unknown, _variables, context) => {
      const message =
        error instanceof AxiosError
          ? (error.response?.data.message ?? error.message ?? "Nu am putut salva programarea")
          : error instanceof Error
            ? error.message
            : "Nu am putut salva programarea";

      if (context?.toastId !== undefined) {
        updateToast(context.toastId, {
          variant: "error",
          title: "Nu am putut salva programarea",
          description: message,
        });
      }
    },
  });

  const numePacientSelectat =
    selectedPatient?.patient_display_name ??
    (patientMode === "new" && newPatientDraft.patient_display_name.trim() !== ""
      ? newPatientDraft.patient_display_name.trim()
      : null);
  const stepMeta = getStepMeta(currentStep, selectedDoctorId, selectedSlot, {
    doctorName: selectedDoctor?.doctor_display_name ?? null,
    patientName: numePacientSelectat,
  });

  return (
    <section
      className="min-w-0 space-y-3 text-slate-700"
      style={{
        fontFamily: APPOINTMENT_FLOW_FONT_FAMILY,
        fontKerning: "normal",
        letterSpacing: APPOINTMENT_FLOW_LETTER_SPACING,
      }}
    >
      {/* Bara de pași rămâne lipită sus: progresul e mereu vizibil. */}
      <div className="sticky top-2 z-30 rounded-2xl border border-[#E3E5DE] bg-[#FFFFFF] px-2.5 py-2">
        {/* MED-UX-WIZ-007: „Renunță” este deasupra taburilor, iar taburile folosesc tot rândul. */}
        <div className="mb-1.5 flex justify-end">
          <Link
            className="rounded-xl border border-[#E9ECE5] bg-white px-2.5 py-1 text-[13px] font-normal text-[#5C6A6E] transition hover:bg-[#F7F8F4] sm:px-3 sm:py-1.5 sm:text-[14px]"
            to="/programari"
          >
            Renunță
          </Link>
        </div>
        <div className="min-w-0">
          {/* MED-UX-WIZ-004: taburile sunt pe un singur rând (3 coloane) și pe mobil. */}
          <div className="grid min-w-0 grid-cols-3 gap-1 sm:gap-1.5">
            {stepMeta.map((step, index) => {
              const isActive = currentStep === step.id;
              const isCompleted =
                (step.id === "doctor" && selectedDoctorId !== null && currentStep !== "doctor") ||
                (step.id === "schedule" && selectedSlot !== null && currentStep === "patient");
              const isBlocked =
                (step.id === "schedule" && selectedDoctorId === null) ||
                (step.id === "patient" && selectedSlot === null);

              return (
                <button
                  className={`rounded-xl border px-1.5 py-1.5 text-left transition sm:px-2.5 sm:py-2 ${isActive ? "border-primary bg-primary text-white" : isCompleted ? "border-emerald-200 bg-emerald-50 text-emerald-900" : isBlocked ? "border-[#E9ECE5] bg-[#F7F8F4] text-[#8B9A9C]" : "border-[#E9ECE5] bg-white text-ink hover:border-primary/30 hover:bg-[#F7F8F4]"}`}
                  disabled={isBlocked}
                  key={step.id}
                  onClick={() => setCurrentStep(step.id)}
                  type="button"
                >
                  <div className="flex items-center gap-1.5 sm:gap-2.5">
                    <div
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-normal sm:h-8 sm:w-8 sm:text-[14px] ${isActive ? "bg-white/25 text-white" : isCompleted ? "bg-emerald-500 text-white" : "bg-[#EDF0E8] text-[#5C6A6E]"}`}
                    >
                      {isCompleted ? <Check className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> : index + 1}
                    </div>
                    <p
                      className={`min-w-0 truncate text-[13px] font-normal leading-4 sm:text-[14px] sm:leading-5 ${isActive ? "text-white" : isCompleted ? "text-emerald-900" : ""}`}
                    >
                      {step.title}
                    </p>
                  </div>
                  <p
                    className={`mt-0.5 truncate text-[11px] font-normal leading-4 sm:pl-[42px] sm:text-[12px] ${isActive ? "text-white/80" : isCompleted ? "text-emerald-800/80" : "text-[#8B9A9C]"}`}
                  >
                    {step.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div
        className="scroll-mt-24 rounded-3xl border border-[#E3E5DE] bg-white p-3 md:p-4"
        ref={stepContentRef}
        tabIndex={-1}
      >
        {specializationsQuery.isLoading || doctorsQuery.isLoading || patientsQuery.isLoading ? (
          <div className="flex min-h-[220px] items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 px-4 py-10 text-primary">
            <div className="flex items-center gap-3 text-base font-medium">
              <LoaderCircle className="h-5 w-5 animate-spin" />
              Încărcăm datele reale ale clinicii...
            </div>
          </div>
        ) : specializationsQuery.isError || doctorsQuery.isError || patientsQuery.isError ? (
          <div className="rounded-[28px] border border-danger/20 bg-orange-50 px-5 py-5 text-danger">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5" />
              <div>
                <p className="font-medium">Nu am putut încărca datele necesare wizard-ului</p>
                <p className="mt-2 text-sm">Verifică conexiunea cu backend-ul și reîncearcă.</p>
              </div>
            </div>
          </div>
        ) : (
          <>
            {currentStep === "doctor" ? (
              <div className="space-y-3">
                  <div className="rounded-2xl bg-[#F7F8F4] p-3">
                    <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-[#5C6A6E]">Specializare</p>
                  {/* MED-UX-WIZ-007: specializarile pe 4 coloane pe mobil (6 pe tabletă, 8 pe desktop). */}
                  <div className="mt-2.5 grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-8">
                    {visibleSpecializations.map((specialization: SpecializationOption) => (
                      <button
                        className={`w-full truncate rounded-full border px-1.5 py-2 text-center text-[12px] font-medium transition sm:text-[13px] ${selectedSpecializationId === specialization.specialization_id ? "border-primary/20 bg-primary text-white" : "border-slate-200 bg-white text-slate-700 hover:border-primary/20 hover:bg-primary/5 hover:text-primary"}`}
                        key={specialization.specialization_id}
                        onClick={() => {
                          setSelectedSpecializationId(specialization.specialization_id);
                          setDoctorSearchValue("");
                        }}
                        title={specialization.specialization_display_name}
                        type="button"
                      >
                        {specialization.specialization_display_name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid min-w-0 grid-cols-1 gap-3 2xl:grid-cols-[430px_minmax(0,1fr)]">
                  <div className="min-w-0">
                    <div className="flex flex-col gap-2">
                      <label
                        className="flex items-center justify-between gap-2 text-sm font-medium uppercase tracking-[0.2em] text-slate-600"
                        htmlFor="wizard-doctor-search"
                      >
                        <span>Medic activ</span>
                        <span className="rounded-full bg-[#EDF0E8] px-2 py-0.5 text-[14px] font-normal tracking-normal text-[#5C6A6E]">
                          {filteredDoctors.length} {filteredDoctors.length === 1 ? "medic" : "medici"}
                        </span>
                      </label>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          className="input-base pl-11"
                          id="wizard-doctor-search"
                          onChange={(event) => setDoctorSearchValue(event.target.value)}
                          placeholder="Caută medic"
                          value={doctorSearchValue}
                        />
                      </div>
                    </div>

                    {filteredDoctors.length === 0 ? (
                      <div className="mt-4 rounded-3xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-sm text-slate-500">
                        Nu există medici activi pentru filtrarea curentă.
                      </div>
                    ) : (
                      <>
                        <div className="mt-4 grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)_92px] items-center gap-2 px-4 pb-1 text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]">
                          <span>Medic</span>
                          <span>Specializare</span>
                          <span />
                        </div>
                        {/* MED-UX-WIZ-008: butoanele „Alege” spun exact ce trebuie apăsat. */}
                        <div className="max-h-[360px] overflow-y-auto overflow-x-hidden rounded-3xl border border-slate-100">
                          {filteredDoctors.map((doctor) => {
                            const isSelected = selectedDoctorId === doctor.doctor_id;

                            return (
                              <button
                                aria-pressed={isSelected}
                                className={`grid w-full grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)_92px] items-center gap-2 px-4 py-2.5 text-left transition ${isSelected ? "bg-primary/5 text-ink" : "text-slate-600 hover:bg-slate-50 hover:text-ink"}`}
                                key={doctor.doctor_id}
                                onClick={() => {
                                  if (isSelected) {
                                    void releaseActiveHold();
                                    setSelectedDoctorId(null);
                                    setSelectedSlot(null);
                                    setCurrentStep("doctor");
                                    return;
                                  }

                                  // MED-UX-WIZ-002: alt medic = alt interval; hold-ul vechi se elibereaza.
                                  void releaseActiveHold();
                                  setSelectedSlot(null);
                                  setSelectedDoctorId(doctor.doctor_id);
                                  setSelectedSpecializationId(doctor.specialization_id);
                                  // MED-UX-WIZ-002: zona 1 se strânge și se deschide zona „Ora” în același loc.
                                  setCurrentStep("schedule");
                                }}
                                title={
                                  isSelected
                                    ? "Click pentru a deselecta medicul"
                                    : `Alege ${doctor.doctor_display_name}`
                                }
                                type="button"
                              >
                                <p className="truncate text-[15px] font-medium" title={doctor.doctor_display_name}>
                                  {doctor.doctor_display_name}
                                </p>
                                <p
                                  className="truncate text-[14px] text-slate-500"
                                  title={doctor.specialization_display_name}
                                >
                                  {doctor.specialization_display_name}
                                </p>
                                <span className="flex min-w-0 justify-end">
                                  {isSelected ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[13px] font-medium text-white">
                                      <Check aria-hidden="true" className="h-3.5 w-3.5" />
                                      Ales
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-0.5 rounded-full border border-primary/30 bg-white px-2.5 py-1 text-[13px] font-medium text-primary">
                                      Alege
                                      <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                                    </span>
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>

                  <AppointmentServicesSelector
                    compact
                    doctor={selectedDoctor}
                    slotDurationMinutes={selectedSlotDurationMinutes}
                    subtitle="Serviciile opționale rămân vizibile direct lângă medic, fără scroll suplimentar pe pagină."
                    title="Servicii medicale"
                  />
                </div>
              </div>
            ) : null}

            {currentStep === "schedule" ? (
              <div className="space-y-3">
                <BackButton label="Înapoi la medic" onClick={() => setCurrentStep("doctor")} />
                <div className="min-w-0 space-y-3">
                  <div className="min-w-0 space-y-3">
                    {selectedDoctorId === null ? (
                      <div className="rounded-3xl border border-dashed border-slate-200 bg-white px-4 py-10 text-sm text-slate-500">
                        Alege întâi medicul pentru a vedea sloturile reale.
                      </div>
                    ) : doctorSchedulesQuery.isLoading || appointmentsAvailabilityQuery.isLoading ? (
                      <div className="flex min-h-[360px] items-center justify-center rounded-3xl border border-slate-200 bg-white px-4 py-10 text-primary">
                        <div className="flex items-center gap-3 text-sm font-medium">
                          <LoaderCircle className="h-5 w-5 animate-spin" />
                          Încărcăm programul medicului și programările deja existente.
                        </div>
                      </div>
                    ) : (
                      <div className="min-w-0 space-y-4">
                        {doctorLocations.length > 1 ? (
                          <>
                            {/* MED-UX-WIZ-005: doar cardurile locatiilor (fara „Toate locațiile”, fara
                                legenda și fara textul explicativ) — ecranul arata direct intervalele libere. */}
                            <div className="flex snap-x gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin] sm:flex-wrap">
                              {doctorLocations.map((locatie) => {
                                const activa = scheduleLocationId === locatie.location_id;
                                const oras = (locatie.city ?? "").trim();

                                return (
                                  <button
                                    aria-pressed={activa}
                                    className={`min-w-[118px] shrink-0 snap-start rounded-xl border px-3 py-1.5 text-left transition ${activa ? "border-primary bg-primary text-white" : "border-[#D6DEDE] bg-white text-slate-700"}`}
                                    data-testid="wizard-locatie-card"
                                    key={locatie.location_id}
                                    onClick={() => setScheduleLocationId(locatie.location_id)}
                                    type="button"
                                  >
                                    <span className="block truncate text-[14px] font-medium">{locatie.name}</span>
                                    {oras !== "" && oras !== locatie.name ? (
                                      <span
                                        className={`block truncate text-[12px] font-normal ${activa ? "text-white/80" : "text-slate-500"}`}
                                      >
                                        {oras}
                                      </span>
                                    ) : null}
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        ) : null}
                        {/* MED-UX-WIZ-009/010: date picker-ul de la reprogramare, cu urmatoarele 5 zile. */}
                        <ScheduleGrid
                          columns={5}
                          days={scheduleGridDays}
                          onPickFirstAvailable={() => {
                            for (const day of visibleAvailabilityDays) {
                              const slot = day.availableSlots[0];

                              if (slot !== undefined) {
                                void handleSelectSlot(day.value, slot, day.schedule?.location_id ?? null);
                                return;
                              }
                            }
                          }}
                          onSelectSlot={(slot) => {
                            const day = visibleAvailabilityDays.find((zi) =>
                              zi.availableSlots.some((liber) => liber.start === slot.start && liber.end === slot.end),
                            );
                            const ales = day?.availableSlots.find(
                              (liber) => liber.start === slot.start && liber.end === slot.end,
                            );

                            if (day !== undefined && ales !== undefined) {
                              void handleSelectSlot(day.value, ales, day.schedule?.location_id ?? null);
                            }
                          }}
                          onShiftPeriod={(delta) => setAvailabilityPeriodIndex((curent) => curent + delta)}
                          onToggleViewMode={() => {
                            setAvailabilityViewMode((mod) => (mod === "week" ? "month" : "week"));
                            setAvailabilityPeriodIndex(0);
                          }}
                          periodLabel={availabilityPeriodLabel}
                          selectedSlot={
                            selectedSlot === null
                              ? null
                              : { end: selectedSlot.end_date_time, start: selectedSlot.start_date_time }
                          }
                          viewMode={availabilityViewMode}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : null}

            {currentStep === "patient" ? (
              <div className="space-y-3">
                <BackButton label="Înapoi la oră" onClick={() => setCurrentStep("schedule")} />
                {patientListHidden && selectedPatient !== null ? (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3 py-2"
                    data-testid="wizard-pacient-gasit"
                  >
                    <span className="min-w-0 flex-1 truncate text-[14px] text-emerald-900">
                      Pacient găsit după telefon:{" "}
                      <span className="font-medium">{selectedPatient.patient_display_name}</span> ·{" "}
                      {selectedPatient.phone_number}
                    </span>
                    <button
                      className="shrink-0 rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-[13px] font-normal text-emerald-800"
                      onClick={() => {
                        setSelectedPatientId(null);
                        setPatientListHidden(false);
                      }}
                      type="button"
                    >
                      Schimbă pacientul
                    </button>
                  </div>
                ) : null}
                <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start">
                  {patientListHidden ? null : (
                  <div
                    className={`${sosesteDinCerere && patientMode === "new" ? "order-2" : "order-1"} min-w-0 rounded-2xl p-3 lg:order-2 ${patientMode === "existing" ? "bg-[#F2F7F6]" : ""}`}
                  >
                    {/* MED-UX-WIZ-021: antet pe două rînduri — titlul nu se mai rupe în 3 rînduri
                        și butonul „Adaugă pacient” nu mai iese din ecran pe telefon. */}
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                      <p className="whitespace-nowrap text-[15px] font-medium text-slate-700">Pacient existent</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="whitespace-nowrap rounded-full bg-[#EDF0E8] px-2 py-0.5 text-[13px] font-normal text-[#5C6A6E]">
                          {filteredPatients.length} {filteredPatients.length === 1 ? "pacient" : "pacienți"}
                        </span>
                        {/* MED-UX-WIZ-014: buton vizibil în dreapta, deasupra listei. */}
                        <button
                          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-primary px-2.5 py-1 text-[13px] font-medium text-white transition hover:bg-primary/90"
                          data-testid="wizard-adauga-pacient"
                          onClick={() => {
                            setPatientMode("new");
                            setPatientListHidden(true);
                            window.setTimeout(() => {
                              newPatientPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }, 50);
                          }}
                          type="button"
                        >
                          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                          Adaugă pacient
                        </button>
                      </div>
                    </div>
                    {patients.length === 0 ? (
                      <div className="rounded-3xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-sm text-slate-500">
                        Nu există încă pacienți în DB. Treci pe „Pacient nou” pentru a continua.
                      </div>
                    ) : (
                      <>
                        <FloatField
                          autoComplete="off"
                          hint="nume, telefon sau CNP"
                          id="wizard-patient-search"
                          label="Caută pacient"
                          onChange={(value) => setPatientSearchValue(value)}
                          type="search"
                          value={patientSearchValue}
                        />

                        <div className="mt-2 max-h-[460px] overflow-y-auto rounded-xl border border-[#E9ECE5] bg-white">
                          {filteredPatients.length === 0 ? (
                            <div className="px-3 py-6 text-[14px] text-[#5C6A6E]">
                              Nu am găsit pacienți pentru filtrarea curentă.
                            </div>
                          ) : (
                            <table className="w-full border-collapse text-left">
                              <thead className="sticky top-0 z-10 bg-[#F7F8F4]">
                                <tr className="text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]">
                                  <th className="hidden px-2 py-2 font-medium sm:table-cell">ID</th>
                                  <th className="px-2 py-2 font-medium">Nume</th>
                                  <th className="hidden px-2 py-2 font-medium sm:table-cell">Oraș</th>
                                  <th className="px-2 py-2 font-medium">Telefon</th>
                                  <th className="hidden px-2 py-2 font-medium xl:table-cell">Vârstă</th>
                                  <th className="hidden px-2 py-2 font-medium xl:table-cell">CNP</th>
                                  <th className="px-2 py-2" />
                                </tr>
                              </thead>
                              <tbody>
                                {filteredPatients.map((patient) => {
                                  const isSelected = selectedPatientId === patient.patient_id;
                                  const patientAge = calculateAgeLabelFromIsoDate(patient.birth_date);

                                  return (
                                    <tr
                                      className={`border-t border-[#E9ECE5] align-middle ${isSelected ? "bg-[#F4F6F0]" : "hover:bg-[#F7F8F4]"}`}
                                      key={patient.patient_id}
                                    >
                                      <td className="hidden whitespace-nowrap px-2 py-1.5 text-[14px] font-normal text-[#6E8189] sm:table-cell">
                                        #{patient.patient_id}
                                      </td>
                                      <td className="px-2 py-1.5">
                                        <span className="block truncate text-[14px] font-normal text-ink">
                                          {patient.patient_display_name}
                                        </span>
                                      </td>
                                      <td className="hidden truncate px-2 py-1.5 text-[14px] text-[#5C6A6E] sm:table-cell">
                                        {patient.city !== null && patient.city.trim() !== "" ? patient.city : "-"}
                                      </td>
                                      <td className="whitespace-nowrap px-2 py-1.5 text-[14px] font-normal text-ink">
                                        {patient.phone_number}
                                      </td>
                                      <td className="hidden whitespace-nowrap px-2 py-1.5 text-[14px] text-[#2B3438] xl:table-cell">
                                        {patientAge === "" ? "-" : patientAge}
                                      </td>
                                      <td className="hidden whitespace-nowrap px-2 py-1.5 font-mono text-[14px] text-[#2B3438] xl:table-cell">
                                        {patient.cnp ?? "Fără CNP"}
                                      </td>
                                      <td className="px-2 py-1.5 text-right">
                                        <button
                                          aria-pressed={isSelected}
                                          className={`rounded-lg px-2.5 py-1 text-[14px] font-normal transition ${isSelected ? "border border-[#0F4C5C] bg-white text-[#0F4C5C]" : "bg-primary text-white hover:bg-primary/90"}`}
                                          onClick={() => {
                                            setPatientMode("existing");
                                            setSelectedPatientId(patient.patient_id);
                                          }}
                                          type="button"
                                        >
                                          {isSelected ? "Selectat" : "Alege"}
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                  )}

                  {patientListHidden && selectedPatientId !== null ? null : (
                  <div
                    className={`${sosesteDinCerere && patientMode === "new" ? "order-1" : "order-2"} min-w-0 rounded-2xl p-3 lg:order-1 ${patientListHidden ? "lg:col-span-2" : ""} ${patientMode === "new" ? "bg-[#F2F7F6]" : ""}`}
                    onFocus={() => setPatientMode("new")}
                    ref={newPatientPanelRef}
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[14px] font-normal uppercase tracking-[0.18em] text-slate-600">Pacient nou</p>
                      <div className="flex items-center gap-1.5">
                        {patientListHidden ? (
                          <button
                            className="rounded-full border border-[#D6DEDE] bg-white px-2.5 py-1 text-[13px] font-normal text-[#5C6A6E] transition hover:bg-[#F7F8F4]"
                            onClick={() => setPatientListHidden(false)}
                            type="button"
                          >
                            Caută în pacienții existenți
                          </button>
                        ) : null}
                        <span className="rounded-full bg-[#EDF0E8] px-2 py-0.5 text-[14px] font-normal text-[#5C6A6E]">
                          se creează la salvare
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <FloatField
                        autoComplete="name"
                        className="sm:col-span-2"
                        id="wizard-new-patient-name"
                        label="Nume pacient"
                        onChange={(value) =>
                          setNewPatientDraft((currentValue) => ({ ...currentValue, patient_display_name: value }))
                        }
                        value={newPatientDraft.patient_display_name}
                      />

                      <FloatField
                        error={hasInvalidNewPatientCnp ? "CNP invalid." : null}
                        hint="opțional · 13 cifre"
                        id="wizard-new-patient-cnp"
                        inputMode="numeric"
                        label="CNP"
                        maxLength={13}
                        onChange={(value) =>
                          setNewPatientDraft((currentValue) => ({
                            ...currentValue,
                            cnp: normalizePatientCnpInput(value),
                          }))
                        }
                        value={newPatientDraft.cnp}
                      />

                      <FloatField
                        autoComplete="tel"
                        hint="07xxxxxxxx"
                        id="wizard-new-patient-phone"
                        inputMode="tel"
                        label="Telefon"
                        onChange={(value) =>
                          setNewPatientDraft((currentValue) => ({ ...currentValue, phone_number: value }))
                        }
                        value={newPatientDraft.phone_number}
                      />

                      <FloatField
                        autoComplete="address-level2"
                        className="sm:col-span-2"
                        id="wizard-new-patient-city"
                        label="Oraș"
                        onChange={(value) => setNewPatientDraft((currentValue) => ({ ...currentValue, city: value }))}
                        value={newPatientDraft.city}
                      />
                    </div>

                    {/* Datele din CNP pe un singur rînd, ca să nu mai ocupe un panou întreg. */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-2xl bg-[#F4F6F0] px-3 py-2 text-[14px] leading-5 text-[#5C6A6E]">
                      <span>
                        Sex <span className="font-medium text-ink">{derivedNewPatientDemographics?.sex ?? "-"}</span>
                      </span>
                      <span aria-hidden="true" className="text-[#C9D2CC]">
                        |
                      </span>
                      <span>
                        Născut{""}
                        <span className="font-medium text-ink">
                          {derivedNewPatientDemographics?.birthDateDisplay ?? "-"}
                        </span>
                      </span>
                      <span aria-hidden="true" className="text-[#C9D2CC]">
                        |
                      </span>
                      <span>
                        Vârstă{""}
                        <span className="font-medium text-ink">
                          {calculateAgeLabelFromIsoDate(derivedNewPatientDemographics?.birthDateIso ?? null) || "-"}
                        </span>
                      </span>
                    </div>

                    {(patientMode === "new" ? newPatientDuplicates : []).map((duplicate) => (
                      <div
                        className="mt-4 rounded-3xl border border-amber-200 bg-amber-50 px-4 py-4 text-amber-900"
                        key={`duplicate-${duplicate.reason}`}
                      >
                        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                          <div className="min-w-0">
                            <p className="font-medium">Există deja un pacient cu acest {duplicate.reason}</p>
                            <p className="mt-1 text-sm">
                              #{duplicate.patient.patient_id} {duplicate.patient.patient_display_name} ·{" "}
                              {duplicate.patient.phone_number}
                              {duplicate.patient.cnp !== null && duplicate.patient.cnp !== ""
                                ? ` · ${duplicate.patient.cnp}`
                                : ""}
                            </p>
                          </div>
                          <button
                            className="button-secondary gap-2"
                            onClick={() => {
                              setPatientMode("existing");
                              setPatientListHidden(false);
                              setSelectedPatientId(duplicate.patient.patient_id);
                              setPatientSearchValue(duplicate.patient.patient_display_name);
                            }}
                            type="button"
                          >
                            <ShieldCheck className="h-4 w-4" />
                            Folosește pacientul existent
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  )}
                </div>

                <FloatTextarea
                  id="wizard-appointment-notes"
                  label="Notițe programare"
                  onChange={(event) => setAppointmentNotes(event.target.value)}
                  value={appointmentNotes}
                />

                {/* MED-UX-WIZ-017: finalizarea, la capatul formularului, ca ultim pas al fluxului. */}
                <div className="min-w-0 rounded-[30px] border border-[#E3E5DE] bg-white p-4">
                  {missingForSubmit === null ? null : (
                    <p className="mb-2 text-[14px] text-[#8A5A12]" data-testid="wizard-missing-hint">
                      {missingForSubmit}
                    </p>
                  )}
                  <button
                    className="button-primary min-h-11 w-full justify-center gap-2 text-[15px]"
                    data-testid="wizard-finalizeaza"
                    disabled={!canSubmit || mutation.isPending}
                    onClick={() => setIsConfirmVisible(true)}
                    type="button"
                  >
                    {mutation.isPending ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Finalizează programarea
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      <div className="sticky bottom-4 z-20 min-w-0 rounded-3xl border border-[#E3E5DE] bg-white p-3 md:p-4">
        {activeHold !== null ? (
          <p className="mb-2 text-[14px] font-normal text-amber-700" data-testid="wizard-hold-countdown">
            Interval rezervat temporar: {formatHoldRemaining(activeHold.expires_at, holdNowTick)} (5 minute,
            prelungibil)
          </p>
        ) : null}
        {holdError !== null ? (
          <p className="mb-2 text-[14px] font-normal text-red-600" data-testid="wizard-hold-error">
            {holdError}
          </p>
        ) : null}
        {currentStep === "patient" && missingForSubmit !== null ? (
          <p className="mb-2 text-[14px] font-normal text-[#8A5A12]" data-testid="wizard-missing-hint-sus">
            {missingForSubmit}
          </p>
        ) : null}
        {/* MED-UX-WIZ-022: butonul „Continuă la pacient” e inactiv pînă la alegerea orei — spunem de ce. */}
        {currentStep === "schedule" && !canContinueFromSchedule ? (
          <p className="mb-2 text-[14px] font-normal text-[#8A5A12]" data-testid="wizard-schedule-hint">
            Alege o oră liberă din orar (sau „Alege primul slot liber”) ca să continui la pacient.
          </p>
        ) : null}
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="hidden min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[14px] leading-5 lg:flex">
            <span className="min-w-0 truncate">
              <span className="text-[#6E8189]">Specializare </span>
              <span className="font-medium text-ink">{selectedDoctor?.specialization_display_name ?? "-"}</span>
            </span>
            <span className="min-w-0 truncate">
              <span className="text-[#6E8189]">Medic </span>
              <span className="font-medium text-ink">{selectedDoctor?.doctor_display_name ?? "-"}</span>
            </span>
            <span className="min-w-0 truncate">
              <span className="text-[#6E8189]">Interval </span>
              <span className="font-medium text-ink">
                {selectedSlot === null
                  ? "-"
                  : `${selectedSlot.day_value.slice(8, 10)}.${selectedSlot.day_value.slice(5, 7)} · ${selectedSlot.label}${
                      locationNameOf(selectedSlot.location_id) === null
                        ? ""
                        : ` · ${locationNameOf(selectedSlot.location_id)}`
                    }`}
              </span>
            </span>
            <span className="min-w-0 truncate">
              <span className="text-[#6E8189]">Pacient </span>
              <span className="font-medium text-ink">
                {selectedPatient !== null
                  ? selectedPatient.patient_display_name
                  : patientMode === "new" && newPatientDraft.patient_display_name.trim() !== ""
                    ? newPatientDraft.patient_display_name.trim()
                    : "-"}
              </span>
            </span>
          </div>

          <div className="flex w-full shrink-0 items-center gap-2 lg:w-auto lg:self-auto">
            {currentStep === "doctor" ? (
              <button
                className="button-primary min-h-0 w-full justify-center gap-2 px-4 py-2 text-[14px] lg:w-auto"
                disabled={!canContinueFromDoctor}
                onClick={() => setCurrentStep("schedule")}
                type="button"
              >
                Alege data programării
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : null}

            {currentStep === "schedule" ? (
              <button
                className="button-primary min-h-0 w-full justify-center gap-2 px-4 py-2 text-[14px] lg:w-auto"
                disabled={!canContinueFromSchedule}
                onClick={() => setCurrentStep("patient")}
                type="button"
              >
                Continuă la pacient
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : null}

            {currentStep === "patient" ? (
              <button
                className="button-primary min-h-0 w-full justify-center gap-2 px-4 py-2 text-[14px] lg:w-auto"
                disabled={!canSubmit || mutation.isPending}
                onClick={() => setIsConfirmVisible(true)}
                type="button"
              >
                {mutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Adaugă programarea
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {isConfirmVisible ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 px-4 py-6"
          onClick={() => setIsConfirmVisible(false)}
          role="presentation"
        >
          <div
            aria-labelledby="wizard-confirm-title"
            aria-modal="true"
            className="w-full max-w-[460px] rounded-[28px] border border-line bg-white p-5"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primarySoft text-primary">
                <CalendarDays className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[17px] font-medium text-ink" id="wizard-confirm-title">
                  Confirmă programarea
                </h2>
                <p className="mt-1 text-[14px] leading-5 text-[#5C6A6E]">
                  Verifică datele înainte de a o adăuga în agendă.
                </p>
              </div>
            </div>

            <dl className="mt-4 space-y-2 rounded-2xl border border-[#E3E5DE] bg-[#F7F8F4] px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[14px] font-normal uppercase tracking-[0.14em] text-[#6E8189]">Medic</dt>
                <dd className="min-w-0 truncate text-right text-[14px] font-medium text-ink">
                  {selectedDoctor?.doctor_display_name ?? "-"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[14px] font-normal uppercase tracking-[0.14em] text-[#6E8189]">Interval</dt>
                <dd className="min-w-0 truncate text-right text-[14px] font-medium text-ink">
                  {selectedSlot === null
                    ? "-"
                    : `${selectedSlot.day_value} · ${selectedSlot.label}${
                        locationNameOf(selectedSlot.location_id) === null
                          ? ""
                          : ` · ${locationNameOf(selectedSlot.location_id)}`
                      }`}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[14px] font-normal uppercase tracking-[0.14em] text-[#6E8189]">Pacient</dt>
                <dd className="min-w-0 truncate text-right text-[14px] font-medium text-ink">
                  {(selectedPatient !== null
                    ? selectedPatient.patient_display_name
                    : newPatientDraft.patient_display_name.trim()) || "-"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[14px] font-normal uppercase tracking-[0.14em] text-[#6E8189]">Telefon</dt>
                <dd className="min-w-0 truncate text-right text-[14px] font-medium text-ink">
                  {(selectedPatient !== null ? selectedPatient.phone_number : newPatientDraft.phone_number.trim()) ||
                    "-"}
                </dd>
              </div>
            </dl>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                className="button-secondary min-h-0 px-4 py-2 text-[14px]"
                onClick={() => setIsConfirmVisible(false)}
                type="button"
              >
                Renunță
              </button>
              <button
                className="button-primary min-h-0 gap-2 px-4 py-2 text-[14px]"
                onClick={() => {
                  setIsConfirmVisible(false);
                  mutation.mutate();
                }}
                type="button"
              >
                <Save className="h-4 w-4" />
                Confirmă și adaugă
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {isSuccessStateVisible ? (
        <div className="rounded-[28px] border border-emerald-200 bg-emerald-50 px-4 py-4 text-emerald-900">
          <div className="flex items-center gap-3">
            <CalendarDays className="h-5 w-5" />
            <p className="font-medium">Programarea a fost creată. Te redirecționăm spre lista reală de programări.</p>
          </div>
        </div>
      ) : null}
    </section>
  );
};
