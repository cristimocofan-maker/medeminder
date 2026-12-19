import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  CalendarDays,
  CalendarPlus,
  CalendarX2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPlus,
  FileText,
  LoaderCircle,
  MessageSquareMore,
  PhoneCall,
  RefreshCcw,
  Save,
  Undo2,
  UserRound,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { createPortal } from "react-dom";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { apiClient } from "../../api/client";
import { useToast } from "../../shared/ui/toast-provider";
import type { ApiErrorResponse, ApiSuccessResponse, PaginatedResponse } from "../../shared/types/api";
import { SmsPatientCard } from "../settings/components/SmsPatientCard";
import {
  buildSmsContextForAppointment,
  getPersistedSmsTemplates,
  useSmsGatewayLocalState,
} from "../settings/sms-gateway.local";
import { AppointmentServicesSelector, type SelectedAppointmentService } from "./components/AppointmentServicesSelector";
import { getDoctorSchedules } from "../doctor-schedules/doctor-schedules.api";
import type { DoctorScheduleDay } from "../doctor-schedules/doctor-schedules.types";
// MED-SCHED-REC-001 / MED-SCHED-NWD-001 / MED-SCHED-OFF-001: recurenta programului,
// zilele nelucratoare ale clinicii si zilele libere ale medicului.
import { scheduleOccursOn } from "../doctor-schedules/schedule-occurrence";
import { buildNonWorkingCalendar, getNonWorkingDays } from "../doctor-schedules/non-working-days.api";
import { getDoctorDaysOff } from "../doctor-schedules/doctor-days-off.api";
import { getDoctorById, listDoctors, listSpecializationOptions } from "../doctors/doctors.api";
import type { DoctorListItem, SpecializationOption } from "../doctors/doctors.types";
import { GOOGLE_CALENDAR_BUSY_WINDOW_DAYS, getGoogleCalendarBusy } from "../doctors/google-calendar.api";
import { createPatient, updatePatient, updatePatientEmail } from "../patients/patients.api";

// MED-DENTAL-DEMO-001: harta dentara 3D a fost mutata in platforma (doar demonstrativ).
import { getClinicSettings, sendClinicSettingsTestSms } from "../clinic-settings/clinic-settings.api";
import { getCurrentClinicProfile } from "../clinics/clinics.api";
import {
  calculateAgeLabelFromIsoDate,
  formatPatientBirthDate,
  normalizePatientCnpInput,
  parsePatientDemographicsFromCnp,
  previewPatientDemographicsFromCnp,
} from "../patients/patient-demographics";
import { PatientReferralCard } from "../patients/components/PatientReferralCard";
import { PatientVisitResultCard } from "../patients/components/PatientVisitResultCard";
import { VisitResultsWorkspace } from "./components/VisitResultsWorkspace";
import { openDoctorArrivalSheet } from "./doctor-arrival-sheet";
import { AppointmentPaymentCard } from "./components/AppointmentPaymentCard";
import { PatientConsentCard } from "../consents/PatientConsentCard";
import { finalizeConsultAppointment, reopenConsultAppointment } from "./appointments.api";
import type { PatientListItem } from "../patients/patients.types";
import {
  cancelAppointment,
  checkInAppointment,
  createAppointment,
  getAppointmentById,
  getAppointmentSmsContext,
  listAppointmentServices,
  placeAppointmentCall,
  replaceAppointmentServices,
  undoCheckInAppointment,
  updateAppointment,
} from "./appointments.api";
import type { AppointmentListItem } from "./appointments.types";
import { appointmentFormSchema, type AppointmentFormValues } from "./appointments.schema";

interface LocalPatientFormState {
  patient_display_name: string;
  cnp: string;
  sex: "Masculin" | "Feminin" | "";
  birth_date: string;
  city: string;
  email: string;
  phone_number: string;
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

interface SelectedAvailabilitySlot {
  start_date_time: string;
  end_date_time: string;
  label: string;
  day_value: string;
}

const APPOINTMENT_FLOW_FONT_FAMILY =
  '"Segoe UI Variable Text","Instrument Sans","Segoe UI","Helvetica Neue", Arial, sans-serif';
const APPOINTMENT_FLOW_LETTER_SPACING = "0.016em";

const DEFAULT_LOCAL_PATIENT_FORM_STATE: LocalPatientFormState = {
  patient_display_name: "",
  cnp: "",
  sex: "",
  birth_date: "",
  city: "",
  email: "",
  phone_number: "",
};

const APPOINTMENT_PATIENT_LOCAL_STATE_STORAGE_KEY = "medreminder:appointment-patient-local-state";

/** Ordinea urmeaza fluxul real al pacientului: date/GDPR -> programare -> servicii -> rezultate -> incasare, apoi utilitare. */
type AppointmentEditTab = "patient" | "appointment" | "services" | "results" | "payment" | "referral" | "sms";

const APPOINTMENT_EDIT_TABS = [
  { key: "patient", label: "Date pacient + GDPR", icon: UserRound },
  { key: "appointment", label: "Programare & notițe", icon: CalendarDays },
  { key: "services", label: "Servicii efectuate", icon: ClipboardPlus },
  { key: "results", label: "Rezultate & fișă", icon: FileText },
  { key: "payment", label: "Încasare", icon: Banknote },
  { key: "referral", label: "Reprogramare / trimitere", icon: RefreshCcw },
  { key: "sms", label: "SMS pacient", icon: MessageSquareMore },
] as const;

/** Pasiunea de flux (numerotata in navigatie): primii cinci pasi, in ordinea operatiilor. */
const APPOINTMENT_FLOW_STEPS = [
  { key: "patient", label: "Date + GDPR", icon: UserRound },
  { key: "appointment", label: "Programare", icon: CalendarDays },
  { key: "services", label: "Servicii", icon: ClipboardPlus },
  { key: "results", label: "Rezultate", icon: FileText },
  { key: "payment", label: "Încasare", icon: Banknote },
] as const;

const isAppointmentEditTab = (value: string | null): value is AppointmentEditTab =>
  value !== null && APPOINTMENT_EDIT_TABS.some((tab) => tab.key === value);

const normalizePhone = (value: string): string => value.replace(/\D/g, "");

const sanitizeLocalPatientFormState = (
  value: Partial<LocalPatientFormState> | null | undefined,
): LocalPatientFormState => ({
  patient_display_name: value?.patient_display_name ?? "",
  cnp: value?.cnp ?? "",
  sex: value?.sex === "Masculin" || value?.sex === "Feminin" ? value.sex : "",
  birth_date: value?.birth_date ?? "",
  city: value?.city ?? "",
  email: value?.email ?? "",
  phone_number: value?.phone_number ?? "",
});

const readPersistedPatientLocalStateRegistry = (): Record<string, LocalPatientFormState> => {
  if (typeof window === "undefined") {
    return {};
  }

  try {
    const rawValue = window.localStorage.getItem(APPOINTMENT_PATIENT_LOCAL_STATE_STORAGE_KEY);

    if (rawValue === null) {
      return {};
    }

    const parsedValue = JSON.parse(rawValue) as Record<string, Partial<LocalPatientFormState>>;

    return Object.fromEntries(
      Object.entries(parsedValue).map(([patientId, patientState]) => [
        patientId,
        sanitizeLocalPatientFormState(patientState),
      ]),
    );
  } catch {
    return {};
  }
};

const writePersistedPatientLocalStateRegistry = (value: Record<string, LocalPatientFormState>): void => {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(APPOINTMENT_PATIENT_LOCAL_STATE_STORAGE_KEY, JSON.stringify(value));
};

const getPersistedPatientLocalState = (patientId: number): LocalPatientFormState | null => {
  const registry = readPersistedPatientLocalStateRegistry();

  return registry[String(patientId)] ?? null;
};

const persistPatientLocalState = (patientId: number, patientState: LocalPatientFormState): void => {
  const registry = readPersistedPatientLocalStateRegistry();

  registry[String(patientId)] = sanitizeLocalPatientFormState(patientState);
  writePersistedPatientLocalStateRegistry(registry);
};

const buildLocalPatientFormStateFromPatient = (
  patient: Pick<
    PatientListItem,
    "patient_id" | "patient_display_name" | "cnp" | "sex" | "birth_date" | "city" | "phone_number" | "email"
  >,
): LocalPatientFormState => {
  return {
    ...DEFAULT_LOCAL_PATIENT_FORM_STATE,
    patient_display_name: patient.patient_display_name,
    cnp: patient.cnp ?? "",
    sex: patient.sex ?? "",
    birth_date: formatPatientBirthDate(patient.birth_date),
    city: patient.city ?? "",
    email: patient.email ?? "",
    phone_number: patient.phone_number,
  };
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

const appointmentSummaryDateTimeFormatter = new Intl.DateTimeFormat("ro-RO", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const capitalizeText = (value: string): string => {
  if (value.length === 0) {
    return value;
  }

  return value.charAt(0).toUpperCase() + value.slice(1);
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

const formatAppointmentSummaryDateTime = (value: string): string | null => {
  if (value.trim() === "") {
    return null;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return appointmentSummaryDateTimeFormatter.format(date);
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

const calculateAgeLabel = (birthDateValue: string): string => {
  const isoDate = convertRomanianDateToIso(birthDateValue);

  if (isoDate === null) {
    return "";
  }

  const birthDate = new Date(`${isoDate}T00:00:00`);

  if (Number.isNaN(birthDate.getTime())) {
    return "";
  }

  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const hasBirthdayPassed =
    today.getMonth() > birthDate.getMonth() ||
    (today.getMonth() === birthDate.getMonth() && today.getDate() >= birthDate.getDate());

  if (!hasBirthdayPassed) {
    age -= 1;
  }

  return age >= 0 ? `${age} ani` : "";
};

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

const toDatetimeLocalValue = (isoValue: string): string => {
  const date = new Date(isoValue);
  const timezoneOffset = date.getTimezoneOffset();
  const localDate = new Date(date.getTime() - timezoneOffset * 60_000);

  return localDate.toISOString().slice(0, 16);
};

const toApiDateTime = (localValue: string): string => {
  return new Date(localValue).toISOString();
};

const formatRomanianDateInput = (value: string): string => {
  const digitsOnly = value.replace(/\D/g, "").slice(0, 8);

  if (digitsOnly.length <= 2) {
    return digitsOnly;
  }

  if (digitsOnly.length <= 4) {
    return `${digitsOnly.slice(0, 2)}.${digitsOnly.slice(2)}`;
  }

  return `${digitsOnly.slice(0, 2)}.${digitsOnly.slice(2, 4)}.${digitsOnly.slice(4)}`;
};

const convertRomanianDateToIso = (value: string): string | null => {
  const normalizedValue = value.trim();

  if (normalizedValue === "") {
    return null;
  }

  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(normalizedValue);

  if (match === null) {
    return null;
  }

  const [, day, month, year] = match;
  const isoValue = `${year}-${month}-${day}`;
  const parsedDate = new Date(`${isoValue}T00:00:00`);

  if (Number.isNaN(parsedDate.getTime())) {
    return null;
  }

  if (
    parsedDate.getFullYear() !== Number(year) ||
    parsedDate.getMonth() + 1 !== Number(month) ||
    parsedDate.getDate() !== Number(day)
  ) {
    return null;
  }

  return isoValue;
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
): Array<{ start: string; end: string; label: string }> => {
  const slots: Array<{ start: string; end: string; label: string }> = [];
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
      label: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`,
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

/** MED-GCAL-BUSY-001: intersectia unui slot cu un interval ocupat din Google Calendar. */
const intersectsWithBusyInterval = (
  slot: { end: string; start: string },
  interval: { end: string; start: string },
): boolean => {
  const slotStart = new Date(slot.start).getTime();
  const slotEnd = new Date(slot.end).getTime();

  return slotStart < new Date(interval.end).getTime() && slotEnd > new Date(interval.start).getTime();
};

const defaultValues: AppointmentFormValues = {
  doctor_id: 0,
  patient_id: 0,
  start_date_time: "",
  end_date_time: "",
  appointment_notes: null,
};

const mapApiErrorToForm = (
  error: AxiosError<ApiErrorResponse>,
  setError: ReturnType<typeof useForm<AppointmentFormValues>>["setError"],
): void => {
  const fieldErrors = error.response?.data.field_errors ?? [];

  fieldErrors.forEach((fieldError) => {
    if (
      fieldError.field === "doctor_id" ||
      fieldError.field === "patient_id" ||
      fieldError.field === "start_date_time" ||
      fieldError.field === "end_date_time" ||
      fieldError.field === "appointment_notes"
    ) {
      setError(fieldError.field, {
        type: "server",
        message: fieldError.message,
      });
    }
  });
};

const getAppointmentMutationErrorMessage = (error: unknown): string => {
  if (error instanceof AxiosError) {
    return error.response?.data.message ?? error.message ?? "Programarea nu a putut fi salvată";
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Programarea nu a putut fi salvată";
};

export const AppointmentsFormPage = (): JSX.Element => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { dismissToast, showToast, updateToast } = useToast();
  const { connection: smsConnection, logPatientSms } = useSmsGatewayLocalState();
  const params = useParams();
  const [searchParams] = useSearchParams();
  const appointmentId = params.appointment_id === undefined ? null : Number(params.appointment_id);
  const isEditMode = appointmentId !== null;
  const prefillDoctorIdParam = searchParams.get("doctor_id");
  const parsedPrefillDoctorId = prefillDoctorIdParam === null ? Number.NaN : Number(prefillDoctorIdParam);
  const prefillDoctorId =
    Number.isInteger(parsedPrefillDoctorId) && parsedPrefillDoctorId > 0 ? parsedPrefillDoctorId : null;
  const prefillPatientIdParam = searchParams.get("patient_id");
  const parsedPrefillPatientId = prefillPatientIdParam === null ? Number.NaN : Number(prefillPatientIdParam);
  const prefillPatientId =
    Number.isInteger(parsedPrefillPatientId) && parsedPrefillPatientId > 0 ? parsedPrefillPatientId : null;
  const prefillStartDateTime = searchParams.get("start")?.trim() ?? "";
  const prefillEndDateTime = searchParams.get("end")?.trim() ?? "";
  const [selectedSpecializationId, setSelectedSpecializationId] = useState<number | null>(null);
  const [doctorSearchValue, setDoctorSearchValue] = useState("");
  const [patientSearchValue, setPatientSearchValue] = useState("");
  const [isPatientDropdownOpen, setIsPatientDropdownOpen] = useState(false);
  const [localPatientFormState, setLocalPatientFormState] = useState<LocalPatientFormState>(
    DEFAULT_LOCAL_PATIENT_FORM_STATE,
  );
  const [localPatientFormOwnerId, setLocalPatientFormOwnerId] = useState<number | null>(null);
  const [selectedAvailabilityDay, setSelectedAvailabilityDay] = useState("");
  const [availabilityViewMode, setAvailabilityViewMode] = useState<AvailabilityViewMode>("week");
  const [availabilityPeriodIndex, setAvailabilityPeriodIndex] = useState(0);
  const [selectedSlot, setSelectedSlot] = useState<SelectedAvailabilitySlot | null>(null);
  const [previousDoctorId, setPreviousDoctorId] = useState<number | null>(null);
  const [birthDateError, setBirthDateError] = useState<string | null>(null);
  const [hasManualSexOverride, setHasManualSexOverride] = useState(false);
  const [hasManualBirthDateOverride, setHasManualBirthDateOverride] = useState(false);
  const [showConfirmOverlay, setShowConfirmOverlay] = useState(false);
  const [isConfirmOverlayVisible, setIsConfirmOverlayVisible] = useState(false);
  const [showSuccessOverlay, setShowSuccessOverlay] = useState(false);
  const [isSuccessOverlayVisible, setIsSuccessOverlayVisible] = useState(false);
  const [activeTab, setActiveTab] = useState<AppointmentEditTab>(() => {
    const requestedTab = searchParams.get("tab");

    return isAppointmentEditTab(requestedTab) ? requestedTab : "services";
  });
  const [selectedAppointmentServices, setSelectedAppointmentServices] = useState<SelectedAppointmentService[]>([]);
  const [isSavingServices, setIsSavingServices] = useState(false);
  const mutationToastIdRef = useRef<string | null>(null);
  const hasAppliedAgendaSlotPrefillRef = useRef(false);
  const patientDropdownRef = useRef<HTMLDivElement | null>(null);
  const overlayRoot = typeof document === "undefined" ? null : document.body;

  const {
    formState: { errors, isSubmitting },
    getValues,
    handleSubmit,
    register,
    reset,
    setError,
    setValue,
    watch,
  } = useForm<AppointmentFormValues>({
    resolver: zodResolver(appointmentFormSchema),
    defaultValues,
  });

  const selectedDoctorId = watch("doctor_id");
  const selectedPatientId = watch("patient_id");
  const startDateTimeValue = watch("start_date_time");
  const endDateTimeValue = watch("end_date_time");
  const ageLabel = useMemo(() => {
    const derivedDemographics = previewPatientDemographicsFromCnp(localPatientFormState.cnp);

    if (derivedDemographics !== null && !hasManualBirthDateOverride) {
      return calculateAgeLabelFromIsoDate(derivedDemographics.birthDateIso);
    }

    return calculateAgeLabel(localPatientFormState.birth_date);
  }, [hasManualBirthDateOverride, localPatientFormState.birth_date, localPatientFormState.cnp]);
  const hasInvalidPatientCnp = useMemo(() => {
    const normalizedCnp = normalizePatientCnpInput(localPatientFormState.cnp);

    return normalizedCnp.length === 13 && parsePatientDemographicsFromCnp(normalizedCnp) === null;
  }, [localPatientFormState.cnp]);

  /**
   * Fluxul de receptie: dupa"Preia pacient"se completeaza TOATE datele obligatorii,
   * apoi se consemneaza acordul GDPR. Cat timp lipseste ceva, cardul GDPR este blocat.
   */
  const obligatoriiPacient = useMemo(() => {
    const nume = localPatientFormState.patient_display_name.trim();
    const cnp = normalizePatientCnpInput(localPatientFormState.cnp);
    const telefon = normalizePhone(localPatientFormState.phone_number);
    const oras = localPatientFormState.city.trim();
    const cnpValid = cnp.length === 13 && parsePatientDemographicsFromCnp(cnp) !== null;
    const elemente = [
      { cheie: "patient-search", eticheta: "Pacient", ok: selectedPatientId > 0 || nume.length >= 3 },
      { cheie: "patient-cnp-local", eticheta: "CNP", ok: cnpValid },
      { cheie: "patient-phone-local", eticheta: "Telefon", ok: telefon.length >= 9 },
      { cheie: "patient-city-local", eticheta: "Oraș", ok: oras.length >= 2 },
    ];

    return {
      elemente,
      lipsa: elemente.filter((element) => !element.ok),
      complet: elemente.every((element) => element.ok),
    };
  }, [localPatientFormState, selectedPatientId]);

  const focusPrimulCampLipsa = (): void => {
    const primul = obligatoriiPacient.lipsa[0];

    if (primul === undefined) {
      return;
    }

    const element = document.getElementById(primul.cheie);

    if (element !== null) {
      element.focus();
    }
  };

  const appointmentQuery = useQuery({
    queryKey: ["appointment", appointmentId],
    queryFn: async () => getAppointmentById(appointmentId as number),
    enabled: isEditMode && Number.isInteger(appointmentId) && (appointmentId as number) > 0,
  });

  // MED-CHECKIN-001: preluarea pacientului la receptie, direct din fisa programarii.
  const checkInMutation = useMutation({
    mutationFn: async () => checkInAppointment(Number(appointmentId)),
    onSuccess: (appointment) => {
      void queryClient.invalidateQueries({ queryKey: ["appointment", appointmentId] });
      void queryClient.invalidateQueries({ queryKey: ["reception-appointments"] });
      void queryClient.invalidateQueries({ queryKey: ["doctor-workspace-appointments"] });
      // Dupa preluare, receptia completeaza datele pacientului.
      setActiveTab("patient");
      showToast({
        variant: "success",
        title: "Pacient preluat",
        description: `${appointment.patient_display_name} este marcat ca sosit. Completează datele obligatorii, apoi acordul GDPR.`,
      });
      window.setTimeout(() => {
        const primul = document.getElementById("patient-search");

        if (primul !== null) {
          primul.focus();
        }
      }, 200);
    },
    onError: (error: unknown) => {
      showToast({ variant: "error", title: "Check-in eșuat", description: getAppointmentMutationErrorMessage(error) });
    },
  });

  // MED-FLOW-004: anularea programarii din clinica (receptie/manager).
  const cancelAppointmentMutation = useMutation({
    mutationFn: async () => cancelAppointment(Number(appointmentId)),
    onSuccess: (appointment) => {
      void queryClient.invalidateQueries({ queryKey: ["appointment", appointmentId] });
      void queryClient.invalidateQueries({ queryKey: ["reception-appointments"] });
      void queryClient.invalidateQueries({ queryKey: ["reception-flow"] });
      void queryClient.invalidateQueries({ queryKey: ["doctor-workspace-appointments"] });
      void queryClient.invalidateQueries({ queryKey: ["appointments"] });
      showToast({
        variant: "success",
        title: "Programare anulată",
        description: `${appointment.patient_display_name} a fost anunțat prin SMS, dacă are telefon salvat. Ora a redevenit liberă.`,
      });
    },
    onError: (error: unknown) => {
      showToast({
        variant: "error",
        title: "Nu am putut anula programarea",
        description: getAppointmentMutationErrorMessage(error),
      });
    },
  });

  /** Salveaza datele obligatorii ale pacientului (nume, CNP, telefon, oras, email). */
  const patientSaveMutation = useMutation({
    mutationFn: async () => {
      const patientId = selectedPatientId > 0 ? selectedPatientId : (appointmentQuery.data?.patient_id ?? null);

      if (patientId === null) {
        throw new Error("Pacientul nu este selectat.");
      }

      const emailCurat = localPatientFormState.email.trim();

      return updatePatient(patientId, {
        patient_display_name: localPatientFormState.patient_display_name.trim(),
        cnp: normalizePatientCnpInput(localPatientFormState.cnp),
        city: localPatientFormState.city.trim(),
        phone_number: normalizePhone(localPatientFormState.phone_number),
        email: emailCurat === "" ? null : emailCurat,
        is_active: true,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["appointment-patients-options"] });
      await queryClient.invalidateQueries({ queryKey: ["appointment", appointmentId] });
      showToast({
        variant: "success",
        title: "Datele pacientului au fost salvate",
        description: "Poți consemna acum acordul GDPR.",
      });
    },
    onError: (error: unknown) => {
      showToast({
        variant: "error",
        title: "Nu am putut salva datele pacientului",
        description: getAppointmentMutationErrorMessage(error),
      });
    },
  });

  const undoCheckInMutation = useMutation({
    mutationFn: async () => undoCheckInAppointment(Number(appointmentId)),
    onSuccess: (appointment) => {
      void queryClient.invalidateQueries({ queryKey: ["appointment", appointmentId] });
      void queryClient.invalidateQueries({ queryKey: ["reception-appointments"] });
      showToast({
        variant: "success",
        title: "Sosire anulată",
        description: `${appointment.patient_display_name} nu mai apare ca sosit.`,
      });
    },
    onError: () => {
      showToast({ variant: "error", title: "Nu am putut anula sosirea" });
    },
  });

  // MED-FLOW-001: emiterea rezultatului (inchide consultatia) si redeschiderea ei.
  const finalizeConsultMutation = useMutation({
    /* MED-FLOW-003: la re-emitere rezultatul cere motiv, care merge la server. */
    mutationFn: async (motiv?: string) => finalizeConsultAppointment(Number(appointmentId), motiv),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["appointment", appointmentId] });
      void queryClient.invalidateQueries({ queryKey: ["reception-appointments"] });
      void queryClient.invalidateQueries({ queryKey: ["reception-flow"] });
      void queryClient.invalidateQueries({ queryKey: ["doctor-workspace-appointments"] });
      showToast({
        variant: "success",
        title: "Rezultat emis",
        description: "Consultația este închisă. Urmează încasarea.",
      });
      setActiveTab("payment");
    },
    onError: () => {
      showToast({ variant: "error", title: "Rezultatul nu a putut fi emis" });
    },
  });

  const reopenConsultMutation = useMutation({
    mutationFn: async () => reopenConsultAppointment(Number(appointmentId)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["appointment", appointmentId] });
      showToast({
        variant: "success",
        title: "Consultație redeschisă",
        description: "Rezultatul poate fi modificat din nou.",
      });
    },
    onError: () => {
      showToast({ variant: "error", title: "Consultația nu a putut fi redeschisă" });
    },
  });

  const isFlowStepDone = (key: string): boolean => {
    if (key === "patient") return appointmentQuery.data?.checked_in_at != null;
    if (key === "services") return persistedAppointmentServices.length > 0;
    if (key === "results") return appointmentQuery.data?.results_finalized_at != null;
    if (key === "payment") return appointmentQuery.data?.paid_at != null;

    return false;
  };

  const handleDoctorSheet = async (): Promise<void> => {
    const appointment = appointmentQuery.data;

    if (appointment === undefined) {
      return;
    }

    const result = await openDoctorArrivalSheet(appointment);

    if (result === "blocked") {
      showToast({
        variant: "error",
        title: "Fereastra de tiparire a fost blocata",
        description: "Permite ferestrele pop-up pentru a genera fișa.",
      });
      return;
    }

    if (result === "error") {
      showToast({ variant: "error", title: "Fișa nu a putut fi generată" });
    }
  };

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
      const doctorAppointments = await loadAllPages<AppointmentListItem>("/appointments", {
        sort_by: "start_date_time",
        sort_direction: "asc",
      });

      return doctorAppointments;
    },
    enabled: typeof selectedDoctorId === "number" && Number.isInteger(selectedDoctorId) && selectedDoctorId > 0,
  });

  const googleBusyWindow = useMemo(() => {
    const from = getStartOfDay(new Date());
    // MED-GCAL-BUSY-002: maxim 62 de zile in API; 91 depasea limita si aducea 400.
    const to = new Date(from.getTime() + GOOGLE_CALENDAR_BUSY_WINDOW_DAYS * 24 * 60 * 60 * 1000);

    return { from: from.toISOString(), to: to.toISOString() };
  }, []);

  // MED-VISIT-SERVICES-001: serviciile deja salvate pentru programare.
  const appointmentServicesQuery = useQuery({
    queryKey: ["appointment-services", appointmentId],
    queryFn: async () => listAppointmentServices(appointmentId as number),
    enabled: isEditMode && appointmentId !== null,
  });
  const persistedAppointmentServices = useMemo(
    () => appointmentServicesQuery.data ?? [],
    [appointmentServicesQuery.data],
  );
  const initialSelectedServiceIds = useMemo(
    () => persistedAppointmentServices.map((service) => service.service_id),
    [persistedAppointmentServices],
  );
  const appointmentServicesTotal = useMemo(
    () => persistedAppointmentServices.reduce((total, service) => total + service.final_price, 0),
    [persistedAppointmentServices],
  );

  // MED-GCAL-BUSY-001: evenimentele puse manual de medic in Google Calendar blocheaza sloturile.
  const googleBusyQuery = useQuery({
    queryKey: ["google-calendar-busy", selectedDoctorId, googleBusyWindow.from, googleBusyWindow.to],
    queryFn: async () => getGoogleCalendarBusy(selectedDoctorId as number, googleBusyWindow.from, googleBusyWindow.to),
    enabled: typeof selectedDoctorId === "number" && Number.isInteger(selectedDoctorId) && selectedDoctorId > 0,
    refetchOnWindowFocus: true,
    // reimprospatare automata: un eveniment adaugat manual in Google apare in grila
    // fara sa fie nevoie de refresh de pagina
    refetchInterval: 60_000,
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    if (appointmentQuery.data !== undefined) {
      reset({
        doctor_id: appointmentQuery.data.doctor_id,
        patient_id: appointmentQuery.data.patient_id,
        start_date_time: toDatetimeLocalValue(appointmentQuery.data.start_date_time),
        end_date_time: toDatetimeLocalValue(appointmentQuery.data.end_date_time),
        appointment_notes: appointmentQuery.data.appointment_notes,
      });
    }
  }, [appointmentQuery.data, reset]);

  const specializations = specializationsQuery.data ?? [];
  const allDoctors = doctorsQuery.data?.items ?? [];
  const patients = patientsQuery.data ?? [];
  const smsDoctorLookupId =
    typeof selectedDoctorId === "number" && selectedDoctorId > 0 ? selectedDoctorId : appointmentQuery.data?.doctor_id;
  const clinicSettingsQuery = useQuery({
    queryKey: ["clinic-settings", "sms-context"],
    queryFn: getClinicSettings,
  });

  const clinicProfileQuery = useQuery({
    queryKey: ["clinic-profile"],
    queryFn: getCurrentClinicProfile,
    staleTime: 5 * 60_000,
  });
  // MED-SMS-LINK-006/007: contextul SMS al programarii (linkuri scurte + adresa locatiei),
  // aceleasi date pe care le folosesc si mesajele automate ale platformei.
  const appointmentSmsContextQuery = useQuery({
    queryKey: ["appointment-sms-context", isEditMode ? (appointmentQuery.data?.appointment_id ?? null) : null],
    queryFn: async () => getAppointmentSmsContext(appointmentQuery.data?.appointment_id as number),
    enabled: isEditMode && typeof appointmentQuery.data?.appointment_id === "number",
    staleTime: 5 * 60_000,
  });
  const smsTemplates = useMemo(() => getPersistedSmsTemplates(clinicSettingsQuery.data), [clinicSettingsQuery.data]);
  const selectedDoctorDetailsQuery = useQuery({
    queryKey: ["doctor", smsDoctorLookupId, "sms-context"],
    queryFn: async () => getDoctorById(smsDoctorLookupId as number),
    enabled: typeof smsDoctorLookupId === "number" && Number.isInteger(smsDoctorLookupId) && smsDoctorLookupId > 0,
  });
  const selectedDoctor = useMemo(() => {
    return allDoctors.find((doctor) => doctor.doctor_id === selectedDoctorId) ?? null;
  }, [allDoctors, selectedDoctorId]);
  const resolvedDoctor = selectedDoctor ?? selectedDoctorDetailsQuery.data ?? null;
  const selectedSpecializationName = useMemo(() => {
    if (resolvedDoctor !== null) {
      return resolvedDoctor.specialization_display_name;
    }

    return (
      specializations.find((specialization) => specialization.specialization_id === selectedSpecializationId)
        ?.specialization_display_name ?? null
    );
  }, [resolvedDoctor, selectedSpecializationId, specializations]);
  const selectedPatient = useMemo(() => {
    return patients.find((patient) => patient.patient_id === selectedPatientId) ?? null;
  }, [patients, selectedPatientId]);
  const selectedPatientEmail = selectedPatient?.email ?? null;
  const smsPatientId =
    selectedPatientId > 0 ? selectedPatientId : isEditMode ? (appointmentQuery.data?.patient_id ?? null) : null;
  const smsPatientName =
    selectedPatient?.patient_display_name ??
    (localPatientFormState.patient_display_name.trim() === ""
      ? null
      : localPatientFormState.patient_display_name.trim());
  const smsPhoneNumber = selectedPatient?.phone_number ?? localPatientFormState.phone_number;
  const smsDoctorName = resolvedDoctor?.doctor_display_name ?? appointmentQuery.data?.doctor_display_name ?? null;
  const smsAppointmentStart =
    startDateTimeValue === ""
      ? isEditMode
        ? (appointmentQuery.data?.start_date_time ?? null)
        : null
      : startDateTimeValue;
  // MED-SMS-FLOW-002: completam si tokenii de clinica/locatie, altfel situatii intregi (reamintirea, care
  // foloseste {location_address} si {location_city}) nu puteau fi trimise deloc din pagina de programare.
  // Adresa vine din profilul clinicii; orasul se citeste din ultimul segment al adresei.
  const smsClinicAddress = clinicProfileQuery.data?.address?.trim() ?? "";
  const smsClinicCity = ((): string => {
    const parts = smsClinicAddress
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== "");

    return parts.length > 1 ? parts[parts.length - 1] : "";
  })();
  const smsContext = useMemo(
    () =>
      buildSmsContextForAppointment({
        appointmentId: isEditMode ? (appointmentQuery.data?.appointment_id ?? null) : null,
        patientName: smsPatientName,
        doctorName: smsDoctorName,
        specialization: resolvedDoctor?.specialization_display_name ?? selectedSpecializationName,
        appointmentStart: smsAppointmentStart,
        // MED-SMS-LINK-007: in SMS adresa este cea a LOCATIEI programarii; daca programarea nu are locatie
        // setata, cadem inapoi pe datele firmei, ca mesajul sa nu rămâna cu tokeni nerezolvati.
        clinicName: appointmentSmsContextQuery.data?.clinic_name ?? clinicProfileQuery.data?.display_name ?? null,
        locationName: appointmentSmsContextQuery.data?.location_name ?? clinicProfileQuery.data?.display_name ?? null,
        locationAddress:
          appointmentSmsContextQuery.data?.location_address ?? (smsClinicAddress === "" ? null : smsClinicAddress),
        locationCity: appointmentSmsContextQuery.data?.location_city ?? (smsClinicCity === "" ? null : smsClinicCity),
        actionBasePath: clinicSettingsQuery.data?.sms_patient_action_base_path ?? null,
        links:
          appointmentSmsContextQuery.data === undefined
            ? null
            : {
                confirm: appointmentSmsContextQuery.data.confirmation_link,
                reschedule: appointmentSmsContextQuery.data.reschedule_link,
                cancel: appointmentSmsContextQuery.data.cancel_link,
              },
      }),
    [
      appointmentQuery.data?.appointment_id,
      appointmentQuery.data?.doctor_display_name,
      appointmentQuery.data?.start_date_time,
      appointmentSmsContextQuery.data,
      clinicProfileQuery.data?.display_name,
      clinicSettingsQuery.data?.sms_patient_action_base_path,
      isEditMode,
      resolvedDoctor?.specialization_display_name,
      selectedSpecializationName,
      smsAppointmentStart,
      smsClinicAddress,
      smsClinicCity,
      smsDoctorName,
      smsPatientName,
    ],
  );
  const exactPhoneMatch = useMemo(() => {
    const normalizedPhone = normalizePhone(localPatientFormState.phone_number);

    if (normalizedPhone === "") {
      return null;
    }

    return (
      patients.find(
        (patient) =>
          patient.patient_id !== selectedPatientId && normalizePhone(patient.phone_number) === normalizedPhone,
      ) ?? null
    );
  }, [localPatientFormState.phone_number, patients, selectedPatientId]);
  const selectableDoctors = useMemo(() => {
    if (isEditMode && appointmentQuery.data !== undefined) {
      return allDoctors.filter((doctor) => doctor.is_active || doctor.doctor_id === appointmentQuery.data.doctor_id);
    }

    return allDoctors.filter((doctor) => doctor.is_active);
  }, [allDoctors, appointmentQuery.data, isEditMode]);
  const visibleSpecializations = useMemo(() => {
    return specializations.filter((specialization) =>
      selectableDoctors.some((doctor) => doctor.specialization_id === specialization.specialization_id),
    );
  }, [selectableDoctors, specializations]);

  const normalizedDoctorSearchValue = doctorSearchValue.trim().toLocaleLowerCase();
  const filteredDoctors = useMemo(() => {
    return selectableDoctors.filter((doctor) => {
      const matchesSpecialization =
        selectedSpecializationId === null || doctor.specialization_id === selectedSpecializationId;
      const matchesSearch =
        normalizedDoctorSearchValue === "" ||
        doctor.doctor_display_name.toLocaleLowerCase().includes(normalizedDoctorSearchValue);

      return matchesSpecialization && matchesSearch;
    });
  }, [normalizedDoctorSearchValue, selectableDoctors, selectedSpecializationId]);
  const normalizedPatientSearchValue = patientSearchValue.trim().toLocaleLowerCase();
  const filteredPatients = useMemo(() => {
    if (normalizedPatientSearchValue === "") {
      return patients.slice(0, 8);
    }

    return patients
      .filter(
        (patient) =>
          patient.patient_display_name.toLocaleLowerCase().includes(normalizedPatientSearchValue) ||
          patient.phone_number.toLocaleLowerCase().includes(normalizedPatientSearchValue) ||
          (patient.cnp ?? "").toLocaleLowerCase().includes(normalizedPatientSearchValue),
      )
      .slice(0, 8);
  }, [normalizedPatientSearchValue, patients]);

  useEffect(() => {
    if (visibleSpecializations.length === 1 && selectedSpecializationId === null) {
      setSelectedSpecializationId(visibleSpecializations[0].specialization_id);
    }
  }, [selectedSpecializationId, visibleSpecializations]);

  useEffect(() => {
    if (selectedPatient === null) {
      if (selectedPatientId > 0) {
        return;
      }

      setLocalPatientFormOwnerId(null);
      return;
    }

    if (!isPatientDropdownOpen) {
      setPatientSearchValue(selectedPatient.patient_display_name);
    }

    setLocalPatientFormState(buildLocalPatientFormStateFromPatient(selectedPatient));
    setLocalPatientFormOwnerId(selectedPatient.patient_id);
    setHasManualSexOverride(false);
    setHasManualBirthDateOverride(false);
  }, [isPatientDropdownOpen, selectedPatient, selectedPatientId]);

  useEffect(() => {
    if (localPatientFormOwnerId === null) {
      return;
    }

    persistPatientLocalState(localPatientFormOwnerId, localPatientFormState);
  }, [localPatientFormOwnerId, localPatientFormState]);

  useEffect(() => {
    const derivedDemographics = previewPatientDemographicsFromCnp(localPatientFormState.cnp);

    if (
      derivedDemographics !== null &&
      !hasManualSexOverride &&
      localPatientFormState.sex !== derivedDemographics.sex
    ) {
      setLocalPatientFormState((currentState) => ({
        ...currentState,
        sex: derivedDemographics.sex,
      }));
    }

    if (
      derivedDemographics !== null &&
      !hasManualBirthDateOverride &&
      localPatientFormState.birth_date !== derivedDemographics.birthDateDisplay
    ) {
      setLocalPatientFormState((currentState) => ({
        ...currentState,
        birth_date: derivedDemographics.birthDateDisplay,
      }));
      setBirthDateError(null);
    }
  }, [
    hasManualBirthDateOverride,
    hasManualSexOverride,
    localPatientFormState.birth_date,
    localPatientFormState.cnp,
    localPatientFormState.sex,
  ]);

  useEffect(() => {
    if (!showConfirmOverlay) {
      setIsConfirmOverlayVisible(false);
      return;
    }

    const animationFrameId = window.requestAnimationFrame(() => {
      setIsConfirmOverlayVisible(true);
    });

    return () => {
      window.cancelAnimationFrame(animationFrameId);
    };
  }, [showConfirmOverlay]);

  useEffect(() => {
    if (!showSuccessOverlay) {
      setIsSuccessOverlayVisible(false);
      return;
    }

    const animationFrameId = window.requestAnimationFrame(() => {
      setIsSuccessOverlayVisible(true);
    });

    const timeoutId = window.setTimeout(() => {
      navigate("/programari");
    }, 1350);

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      window.clearTimeout(timeoutId);
    };
  }, [navigate, showSuccessOverlay]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent): void => {
      const targetNode = event.target;

      if (!(targetNode instanceof Node)) {
        return;
      }

      if (patientDropdownRef.current !== null && !patientDropdownRef.current.contains(targetNode)) {
        setIsPatientDropdownOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") {
        return;
      }

      setIsPatientDropdownOpen(false);
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape);
    };
  }, []);

  useEffect(() => {
    if (!isEditMode || appointmentQuery.data === undefined || allDoctors.length === 0) {
      return;
    }

    const selectedDoctor = allDoctors.find((doctor) => doctor.doctor_id === appointmentQuery.data.doctor_id);

    if (selectedDoctor !== undefined && selectedSpecializationId !== selectedDoctor.specialization_id) {
      setSelectedSpecializationId(selectedDoctor.specialization_id);
    }
  }, [allDoctors, appointmentQuery.data, isEditMode, selectedSpecializationId]);

  useEffect(() => {
    if (isEditMode || prefillDoctorId === null || allDoctors.length === 0) {
      return;
    }

    const prefilledDoctor = allDoctors.find((doctor) => doctor.doctor_id === prefillDoctorId);

    if (prefilledDoctor === undefined) {
      return;
    }

    if (selectedSpecializationId !== prefilledDoctor.specialization_id) {
      setSelectedSpecializationId(prefilledDoctor.specialization_id);
    }

    if (selectedDoctorId !== prefilledDoctor.doctor_id) {
      setValue("doctor_id", prefilledDoctor.doctor_id, {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
  }, [allDoctors, isEditMode, prefillDoctorId, selectedDoctorId, selectedSpecializationId, setValue]);

  useEffect(() => {
    if (isEditMode || prefillPatientId === null || patients.length === 0) {
      return;
    }

    const prefilledPatient = patients.find((patient) => patient.patient_id === prefillPatientId);

    if (prefilledPatient === undefined) {
      return;
    }

    if (selectedPatientId !== prefilledPatient.patient_id) {
      setValue("patient_id", prefilledPatient.patient_id, {
        shouldDirty: true,
        shouldValidate: true,
      });
    }

    if (!isPatientDropdownOpen) {
      setPatientSearchValue(prefilledPatient.patient_display_name);
    }
  }, [isEditMode, isPatientDropdownOpen, patients, prefillPatientId, selectedPatientId, setValue]);

  useEffect(() => {
    if (isEditMode) {
      return;
    }

    if (specializations.length === 1 && filteredDoctors.length === 1) {
      const onlySpecialization = specializations[0];
      const onlyDoctor = filteredDoctors[0];

      if (selectedSpecializationId !== onlySpecialization.specialization_id) {
        setSelectedSpecializationId(onlySpecialization.specialization_id);
      }

      if (selectedDoctorId !== onlyDoctor.doctor_id) {
        setValue("doctor_id", onlyDoctor.doctor_id, {
          shouldDirty: true,
          shouldValidate: true,
        });
      }
    }
  }, [filteredDoctors, isEditMode, selectedDoctorId, selectedSpecializationId, setValue, specializations]);

  useEffect(() => {
    if (typeof selectedDoctorId !== "number" || !Number.isInteger(selectedDoctorId) || selectedDoctorId <= 0) {
      return;
    }

    // MED-FLOW-003 (P1.8): nu goli medicul cat timp lista nu s-a incarcat sau medicul
    // programarii vechi nu mai exista. Inainte, la prima randare lista era goala si
    // doctor_id devenea 0 => butonul"Salvează modificările"rămânea blocat.
    if (allDoctors.length === 0) {
      return;
    }

    const doctorExists = allDoctors.some((doctor) => doctor.doctor_id === selectedDoctorId);

    if (!doctorExists) {
      return;
    }

    const selectedDoctorIsVisible = filteredDoctors.some((doctor) => doctor.doctor_id === selectedDoctorId);

    if (!selectedDoctorIsVisible) {
      setValue("doctor_id", 0, {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
  }, [allDoctors, filteredDoctors, selectedDoctorId, setValue]);

  useEffect(() => {
    if (selectedPatient !== null) {
      return;
    }

    setLocalPatientFormState((currentState) => ({
      ...currentState,
      patient_display_name: patientSearchValue,
    }));
  }, [patientSearchValue, selectedPatient]);

  const mutation = useMutation({
    mutationFn: async (values: AppointmentFormValues) => {
      const patientName = localPatientFormState.patient_display_name.trim();
      const phone = localPatientFormState.phone_number.trim();

      console.log("SUBMIT START", {
        selectedPatientId,
        patientName,
        selectedDoctorId,
        selectedSlot,
        phone,
      });

      let resolvedPatientId =
        typeof selectedPatientId === "number" && Number.isInteger(selectedPatientId) && selectedPatientId > 0
          ? selectedPatientId
          : null;

      const resolvedStartDateTime =
        values.start_date_time.trim() !== "" ? values.start_date_time : (selectedSlot?.start_date_time ?? "");
      const resolvedEndDateTime =
        values.end_date_time.trim() !== "" ? values.end_date_time : (selectedSlot?.end_date_time ?? "");

      if (values.start_date_time.trim() === "" && selectedSlot !== null) {
        setValue("start_date_time", selectedSlot.start_date_time, {
          shouldDirty: true,
          shouldValidate: true,
        });
      }

      if (values.end_date_time.trim() === "" && selectedSlot !== null) {
        setValue("end_date_time", selectedSlot.end_date_time, {
          shouldDirty: true,
          shouldValidate: true,
        });
      }

      if (resolvedStartDateTime === "" || resolvedEndDateTime === "") {
        throw new Error("Selectează un slot valid înainte de salvare.");
      }

      if (localPatientFormState.birth_date.trim() !== "") {
        const normalizedBirthDate = convertRomanianDateToIso(localPatientFormState.birth_date);

        if (normalizedBirthDate === null) {
          throw new Error("Introdu data nașterii în format zz.ll.aaaa.");
        }
      }

      if (!resolvedPatientId) {
        const patientDisplayName = patientName;
        const patientCnp = localPatientFormState.cnp.trim();
        const patientCity = localPatientFormState.city.trim();
        const phoneNumber = phone;

        if (patientDisplayName === "") {
          throw new Error("Introdu numele pacientului sau selectează un pacient existent.");
        }

        if (patientCnp === "") {
          throw new Error("Introdu CNP-ul pacientului pentru a-l crea automat.");
        }

        if (patientCity === "") {
          throw new Error("Introdu orașul pacientului pentru a-l crea automat.");
        }

        if (phoneNumber === "") {
          throw new Error("Introdu telefonul pacientului pentru a-l crea automat.");
        }

        if (exactPhoneMatch !== null) {
          throw new Error(
            `Exista deja un pacient cu acest numar de telefon: ${exactPhoneMatch.patient_display_name}. Selecteaza pacientul existent. Nu s-au salvat nici pacientul, nici programarea.`,
          );
        }

        if (mutationToastIdRef.current !== null) {
          updateToast(mutationToastIdRef.current, {
            variant: "loading",
            title: "Se creeaza pacientul...",
            description: "Adăugăm pacientul nou în DB înainte de programare.",
          });
        }

        const createdPatient = await createPatient({
          patient_display_name: patientDisplayName,
          cnp: patientCnp,
          city: patientCity,
          phone_number: phoneNumber,
          is_active: true,
        });

        console.log("PATIENT CREATED", createdPatient);

        resolvedPatientId = createdPatient.patient_id;
        const persistedLocalPatientState: LocalPatientFormState = {
          ...localPatientFormState,
          cnp: createdPatient.cnp ?? localPatientFormState.cnp,
          sex: createdPatient.sex ?? localPatientFormState.sex,
          birth_date: formatPatientBirthDate(createdPatient.birth_date),
          city: createdPatient.city ?? localPatientFormState.city,
          patient_display_name: createdPatient.patient_display_name,
          phone_number: createdPatient.phone_number,
        };

        persistPatientLocalState(createdPatient.patient_id, persistedLocalPatientState);
        setLocalPatientFormState(persistedLocalPatientState);
        setLocalPatientFormOwnerId(createdPatient.patient_id);
        setValue("patient_id", createdPatient.patient_id, {
          shouldDirty: true,
          shouldValidate: true,
        });
        setPatientSearchValue(createdPatient.patient_display_name);

        console.log("RESOLVED PATIENT ID", resolvedPatientId);

        if (!resolvedPatientId) {
          throw new Error("Nu am putut crea pacientul înainte de programare");
        }
      }

      if (mutationToastIdRef.current !== null) {
        updateToast(mutationToastIdRef.current, {
          variant: "loading",
          title: isEditMode ? "Se salvează programarea..." : "Se salvează programarea...",
          description: "Trimitem programarea către endpointul real al backend-ului.",
        });
      }

      const payload = {
        doctor_id: values.doctor_id,
        patient_id: resolvedPatientId,
        start_date_time: toApiDateTime(resolvedStartDateTime),
        end_date_time: toApiDateTime(resolvedEndDateTime),
        appointment_notes: values.appointment_notes,
      };

      console.log("CREATE APPOINTMENT PAYLOAD", payload);

      if (isEditMode) {
        return updateAppointment(appointmentId as number, payload);
      }

      try {
        return await createAppointment(payload);
      } catch (error) {
        console.error("CREATE APPOINTMENT ERROR", error);
        throw error;
      }
    },
    onMutate: () => {
      const toastId = showToast({
        variant: "loading",
        title: isEditMode ? "Salvăm modificările programării" : "Adăugăm programarea",
        description: "Trimitem datele către endpointul real al backend-ului.",
      });

      mutationToastIdRef.current = toastId;

      return { toastId };
    },
    onSuccess: async (_data, _variables, context) => {
      await queryClient.invalidateQueries({ queryKey: ["appointments"] });
      await queryClient.invalidateQueries({ queryKey: ["appointments-availability"] });
      await queryClient.invalidateQueries({ queryKey: ["google-calendar-busy"] });
      if (context?.toastId !== undefined) {
        dismissToast(context.toastId);
      }
      mutationToastIdRef.current = null;

      if (isEditMode) {
        showToast({
          variant: "success",
          title: "Programarea a fost actualizata cu succes",
          description: "Lista se va reîmprospăta din API-ul real.",
        });
        navigate("/programari");
        return;
      }

      setShowSuccessOverlay(true);
    },
    onError: (error: unknown, _variables, context) => {
      const message = getAppointmentMutationErrorMessage(error);

      if (context?.toastId !== undefined) {
        updateToast(context.toastId, {
          variant: "error",
          title: "Nu am putut salva programarea",
          description: message,
        });
      }

      if (error instanceof AxiosError) {
        mapApiErrorToForm(error, setError);
      }

      // conflict de interval (409): reimprospatam disponibilitatea si HOLD-urile
      void queryClient.invalidateQueries({ queryKey: ["appointments-availability"] });
      void queryClient.invalidateQueries({ queryKey: ["appointment-holds"] });

      mutationToastIdRef.current = null;
    },
  });

  // MED-CALL-002: apel de confirmare prin agentul vocal (fara apasare de taste).
  const callMutation = useMutation({
    mutationFn: async () => {
      if (!isEditMode) {
        throw new Error("Apelul este disponibil doar pentru o programare salvată.");
      }

      return placeAppointmentCall(Number(appointmentId));
    },
    onSuccess: (result) => {
      showToast({
        variant: "success",
        title: "Apel inițiat",
        description: `Agentul sună la ${result.phone_number}. Întrebarea este dacă pacientul confirmă programarea.`,
      });
    },
    onError: (error: unknown) => {
      showToast({
        variant: "error",
        title: "Apelul nu a putut fi inițiat",
        description: getAppointmentMutationErrorMessage(error),
      });
    },
  });

  const hasDoctors = selectableDoctors.length > 0;
  const hasFilteredDoctors = filteredDoctors.length > 0;
  const hasPatients = patients.length > 0;
  const hasSelectedDoctor =
    typeof selectedDoctorId === "number" && Number.isInteger(selectedDoctorId) && selectedDoctorId > 0;
  const patientName = localPatientFormState.patient_display_name.trim();
  const phone = localPatientFormState.phone_number.trim();
  const doctorAppointments = useMemo(() => {
    if (!hasSelectedDoctor) {
      return [];
    }

    return (appointmentsAvailabilityQuery.data ?? []).filter((appointment) => {
      if (appointment.doctor_id !== selectedDoctorId) {
        return false;
      }

      if (isEditMode && appointment.appointment_id === appointmentId) {
        return false;
      }

      return true;
    });
  }, [appointmentId, appointmentsAvailabilityQuery.data, hasSelectedDoctor, isEditMode, selectedDoctorId]);
  const googleBusyIntervals = useMemo(() => {
    const busy = googleBusyQuery.data?.busy ?? [];

    if (!isEditMode || appointmentQuery.data === undefined) {
      return busy;
    }

    // Programarea editata are deja un eveniment in Google: nu trebuie sa blocheze propriul slot.
    const ownStart = new Date(appointmentQuery.data.start_date_time).getTime();
    const ownEnd = new Date(appointmentQuery.data.end_date_time).getTime();

    return busy.filter(
      (interval) => new Date(interval.start).getTime() !== ownStart || new Date(interval.end).getTime() !== ownEnd,
    );
  }, [appointmentQuery.data, googleBusyQuery.data, isEditMode]);
  const availabilityAnchorDate = useMemo(() => {
    const today = getStartOfDay(new Date());

    if (!hasSelectedDoctor || doctorSchedulesQuery.data === undefined) {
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

      const availableSlots = buildQuickSlots(dayOption.value, schedule).filter((slot) => {
        const isSelectedCurrentSlot = slot.start === startDateTimeValue && slot.end === endDateTimeValue;

        if (!isSelectedCurrentSlot && new Date(slot.start).getTime() < Date.now()) {
          return false;
        }

        if (googleBusyIntervals.some((interval) => intersectsWithBusyInterval(slot, interval))) {
          return false;
        }

        return !doctorAppointments.some((appointment) => intersectsWithAppointment(slot, appointment));
      });

      if (availableSlots.length > 0) {
        return new Date(`${dayOption.value}T00:00:00`);
      }
    }

    return today;
  }, [
    doctorAppointments,
    doctorDaysOffSet,
    doctorSchedulesQuery.data,
    endDateTimeValue,
    googleBusyIntervals,
    hasSelectedDoctor,
    nonWorkingCalendar,
    startDateTimeValue,
  ]);
  const availabilityRange = useMemo(() => {
    const periodLength = availabilityViewMode === "week" ? 7 : 30;
    const periodStart = addDays(availabilityAnchorDate, availabilityPeriodIndex * periodLength);

    return buildAvailabilityRangeFromStart(periodStart, periodLength);
  }, [availabilityAnchorDate, availabilityPeriodIndex, availabilityViewMode]);
  const availabilityDays = useMemo<AvailabilityDay[]>(() => {
    if (!hasSelectedDoctor || doctorSchedulesQuery.data === undefined) {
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
      const availableSlots = scheduleSlots.filter((slot) => {
        const isSelectedCurrentSlot = slot.start === startDateTimeValue && slot.end === endDateTimeValue;

        if (!isSelectedCurrentSlot && new Date(slot.start).getTime() < Date.now()) {
          return false;
        }

        if (googleBusyIntervals.some((interval) => intersectsWithBusyInterval(slot, interval))) {
          return false;
        }

        return !doctorAppointments.some((appointment) => intersectsWithAppointment(slot, appointment));
      });

      return {
        ...dayOption,
        schedule,
        allSlots: scheduleSlots,
        availableSlots,
      };
    });
  }, [
    availabilityRange,
    doctorAppointments,
    doctorDaysOffSet,
    doctorSchedulesQuery.data,
    endDateTimeValue,
    googleBusyIntervals,
    hasSelectedDoctor,
    nonWorkingCalendar,
    startDateTimeValue,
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
  const activeAvailabilityDay =
    startDateTimeValue.trim().length >= 10 ? startDateTimeValue.slice(0, 10) : selectedAvailabilityDay;
  const selectedAvailabilitySummary = useMemo(() => {
    if (selectedSlot === null) {
      return null;
    }

    const day = availabilityDays.find((availabilityDay) => availabilityDay.value === selectedSlot.day_value);

    if (day !== undefined) {
      return `${day.fullLabel}, ${selectedSlot.label}`;
    }

    const selectedDate = new Date(`${selectedSlot.day_value}T00:00:00`);

    if (Number.isNaN(selectedDate.getTime())) {
      return selectedSlot.label;
    }

    return `${formatAvailabilityFullLabel(selectedDate)}, ${selectedSlot.label}`;
  }, [availabilityDays, selectedSlot]);
  const canSubmit = isEditMode
    ? hasSelectedDoctor && selectedPatientId > 0 && startDateTimeValue.trim() !== "" && endDateTimeValue.trim() !== ""
    : Boolean(
        (selectedPatientId > 0 ||
          (patientName !== "" &&
            localPatientFormState.cnp.trim() !== "" &&
            localPatientFormState.city.trim() !== "" &&
            phone !== "" &&
            exactPhoneMatch === null)) &&
          selectedDoctorId > 0 &&
          startDateTimeValue.trim() !== "" &&
          endDateTimeValue.trim() !== "",
      );
  const selectedSlotDurationMinutes = useMemo(() => {
    if (startDateTimeValue.trim() === "" || endDateTimeValue.trim() === "") {
      return null;
    }

    const startDate = new Date(startDateTimeValue);
    const endDate = new Date(endDateTimeValue);
    const durationMinutes = Math.round((endDate.getTime() - startDate.getTime()) / 60_000);

    if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) {
      return null;
    }

    return durationMinutes;
  }, [endDateTimeValue, startDateTimeValue]);
  const appointmentSummaryDateLabel = useMemo(() => {
    return (
      selectedAvailabilitySummary ??
      formatAppointmentSummaryDateTime(startDateTimeValue) ??
      "Intervalul nu este setat încă."
    );
  }, [selectedAvailabilitySummary, startDateTimeValue]);

  const handleReferralTargetSelect = ({
    doctorId,
    end,
    specializationId,
    start,
  }: {
    doctorId: number;
    end: string;
    patientId: number | null;
    specializationId: number | null;
    start: string;
  }): void => {
    const targetDoctor = allDoctors.find((doctor) => doctor.doctor_id === doctorId) ?? null;
    const nextDayValue = start.slice(0, 10);
    const nextLabel = start.length >= 16 ? start.slice(11, 16) : "";

    if (specializationId !== null) {
      setSelectedSpecializationId(specializationId);
    } else if (targetDoctor !== null) {
      setSelectedSpecializationId(targetDoctor.specialization_id);
    }

    setPreviousDoctorId(doctorId);
    setValue("doctor_id", doctorId, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setValue("start_date_time", start, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setValue("end_date_time", end, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setSelectedAvailabilityDay(nextDayValue);
    setSelectedSlot({
      day_value: nextDayValue,
      end_date_time: end,
      label: nextLabel,
      start_date_time: start,
    });
  };

  const persistPatientEmail = async (): Promise<void> => {
    const patientId = selectedPatientId > 0 ? selectedPatientId : (appointmentQuery.data?.patient_id ?? null);
    const nextEmail = localPatientFormState.email.trim();

    if (patientId === null) {
      return;
    }

    const currentEmail = (patients.find((patient) => patient.patient_id === patientId)?.email ?? "").trim();

    if (nextEmail === currentEmail) {
      return;
    }

    try {
      await updatePatientEmail(patientId, nextEmail === "" ? null : nextEmail);
      await queryClient.invalidateQueries({ queryKey: ["appointment-patients-options"] });
    } catch {
      showToast({
        variant: "error",
        title: "Nu am putut salva emailul",
        description: "Verifică adresa de email și încearcă din nou.",
      });
    }
  };

  const persistAppointmentServices = async (): Promise<boolean> => {
    if (!isEditMode || appointmentId === null) {
      return true;
    }

    setIsSavingServices(true);

    try {
      await replaceAppointmentServices(
        appointmentId,
        selectedAppointmentServices.map((service) => {
          const persisted = persistedAppointmentServices.find((item) => item.service_id === service.id);

          return {
            duration_minutes: service.durationMinutes,
            final_price: persisted?.final_price ?? service.price,
            is_performed: persisted?.is_performed ?? true,
            list_price: service.price,
            notes: persisted?.notes ?? null,
            service_id: service.id,
            service_name: service.name,
          };
        }),
      );

      await queryClient.invalidateQueries({ queryKey: ["appointment-services", appointmentId] });
      showToast({
        variant: "success",
        title: "Servicii salvate",
        description: `${selectedAppointmentServices.length} servicii pastrate pentru aceasta programare.`,
      });

      return true;
    } catch {
      showToast({
        variant: "error",
        title: "Nu am putut salva serviciile",
        description: "Verifică conexiunea și încearcă din nou.",
      });

      return false;
    } finally {
      setIsSavingServices(false);
    }
  };

  const submitAppointmentValues = (values: AppointmentFormValues): void => {
    mutation.mutate(values);
  };

  const submitAfterConfirmation = (): void => {
    const hasExistingPatientId =
      typeof selectedPatientId === "number" && Number.isInteger(selectedPatientId) && selectedPatientId > 0;
    const isCreateWithNewPatient =
      !isEditMode && !hasExistingPatientId && localPatientFormState.patient_display_name.trim() !== "";

    const submitAppointment = (): void => {
      if (isCreateWithNewPatient) {
        const currentValues = getValues();
        const resolvedStartDateTime =
          currentValues.start_date_time.trim() !== ""
            ? currentValues.start_date_time
            : (selectedSlot?.start_date_time ?? "");
        const resolvedEndDateTime =
          currentValues.end_date_time.trim() !== "" ? currentValues.end_date_time : (selectedSlot?.end_date_time ?? "");

        mutation.mutate({
          doctor_id: typeof selectedDoctorId === "number" ? selectedDoctorId : 0,
          patient_id: 0,
          start_date_time: resolvedStartDateTime,
          end_date_time: resolvedEndDateTime,
          appointment_notes: currentValues.appointment_notes,
        });

        return;
      }

      void handleSubmit(submitAppointmentValues)();
    };

    // Serviciile bifate se salveaza odata cu programarea, nu doar în memorie.
    if (isEditMode) {
      void persistPatientEmail()
        .catch(() => undefined)
        .then(() => persistAppointmentServices())
        .then((wasSaved) => {
          if (wasSaved) {
            submitAppointment();
          }
        });

      return;
    }

    submitAppointment();
  };

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setShowConfirmOverlay(true);
  };

  useEffect(() => {
    if (typeof selectedDoctorId !== "number" || !Number.isInteger(selectedDoctorId) || selectedDoctorId <= 0) {
      return;
    }

    if (previousDoctorId === null) {
      setPreviousDoctorId(selectedDoctorId);
      return;
    }

    if (previousDoctorId !== selectedDoctorId) {
      setValue("start_date_time", "", {
        shouldDirty: true,
        shouldValidate: true,
      });
      setValue("end_date_time", "", {
        shouldDirty: true,
        shouldValidate: true,
      });
      setSelectedSlot(null);
      setSelectedAvailabilityDay("");
      setAvailabilityPeriodIndex(0);
      setAvailabilityViewMode("week");
      setPreviousDoctorId(selectedDoctorId);
    }
  }, [previousDoctorId, selectedDoctorId, setValue]);

  useEffect(() => {
    if (localPatientFormState.birth_date.trim() === "") {
      setBirthDateError(null);
      return;
    }

    if (convertRomanianDateToIso(localPatientFormState.birth_date) !== null) {
      setBirthDateError(null);
    }
  }, [localPatientFormState.birth_date]);

  useEffect(() => {
    if (typeof startDateTimeValue !== "string" || startDateTimeValue.length < 10) {
      return;
    }

    const nextSelectedDay = startDateTimeValue.slice(0, 10);

    if (nextSelectedDay !== selectedAvailabilityDay) {
      setSelectedAvailabilityDay(nextSelectedDay);
    }
  }, [selectedAvailabilityDay, startDateTimeValue]);

  useEffect(() => {
    if (typeof startDateTimeValue !== "string" || startDateTimeValue.length < 10) {
      return;
    }

    const selectedDateValue = startDateTimeValue.slice(0, 10);
    const isDateVisible = availabilityRange.some((day) => day.value === selectedDateValue);

    if (isDateVisible) {
      return;
    }

    const baseDate = availabilityAnchorDate;
    const selectedDate = new Date(`${selectedDateValue}T00:00:00`);

    if (Number.isNaN(selectedDate.getTime())) {
      return;
    }

    const daysDifference = Math.floor((selectedDate.getTime() - baseDate.getTime()) / 86_400_000);
    const periodLength = availabilityViewMode === "week" ? 7 : 30;
    const nextPeriodIndex = Math.floor(daysDifference / periodLength);

    if (nextPeriodIndex !== availabilityPeriodIndex) {
      setAvailabilityPeriodIndex(nextPeriodIndex);
    }
  }, [availabilityAnchorDate, availabilityPeriodIndex, availabilityRange, availabilityViewMode, startDateTimeValue]);

  useEffect(() => {
    if (selectedSlot === null) {
      return;
    }

    const slotStillExists = availabilityDays.some((day) =>
      day.availableSlots.some(
        (slot) => slot.start === selectedSlot.start_date_time && slot.end === selectedSlot.end_date_time,
      ),
    );

    if (!slotStillExists) {
      setSelectedSlot(null);
    }
  }, [availabilityDays, selectedSlot]);

  useEffect(() => {
    if (
      isEditMode ||
      hasAppliedAgendaSlotPrefillRef.current ||
      prefillDoctorId === null ||
      prefillStartDateTime === "" ||
      prefillEndDateTime === "" ||
      selectedDoctorId !== prefillDoctorId
    ) {
      return;
    }

    const matchingDay = availabilityDays.find((day) => day.value === prefillStartDateTime.slice(0, 10));
    const matchingSlot =
      matchingDay?.availableSlots.find(
        (slot) => slot.start === prefillStartDateTime && slot.end === prefillEndDateTime,
      ) ?? null;

    if (matchingDay === undefined || matchingSlot === null) {
      return;
    }

    setSelectedAvailabilityDay(matchingDay.value);
    setSelectedSlot({
      start_date_time: matchingSlot.start,
      end_date_time: matchingSlot.end,
      label: matchingSlot.label,
      day_value: matchingDay.value,
    });

    if (startDateTimeValue !== matchingSlot.start) {
      setValue("start_date_time", matchingSlot.start, {
        shouldDirty: true,
        shouldValidate: true,
      });
    }

    if (endDateTimeValue !== matchingSlot.end) {
      setValue("end_date_time", matchingSlot.end, {
        shouldDirty: true,
        shouldValidate: true,
      });
    }

    hasAppliedAgendaSlotPrefillRef.current = true;
  }, [
    availabilityDays,
    endDateTimeValue,
    isEditMode,
    prefillDoctorId,
    prefillEndDateTime,
    prefillStartDateTime,
    selectedDoctorId,
    setValue,
    startDateTimeValue,
  ]);

  if (isEditMode && (!Number.isInteger(appointmentId) || (appointmentId as number) <= 0)) {
    return (
      <section className="panel p-6 md:p-8">
        <span className="badge-soft">Programari</span>
        <h2 className="mt-4">ID-ul programării nu este valid</h2>
        <p className="mt-3">
          Deschide din nou lista de programări și selectează o programare cu `appointment_id` numeric valid.
        </p>
        <Link className="button-secondary mt-6 w-full whitespace-nowrap md:w-auto" to="/programari">
          Înapoi la lista
        </Link>
      </section>
    );
  }

  if (isEditMode && appointmentQuery.isLoading) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-center gap-3 text-primary">
          <LoaderCircle className="h-5 w-5 animate-spin" />
          <span className="font-medium">Încărcăm datele programării</span>
        </div>
        <p className="mt-3">Pregatim formularul cu datele reale din API.</p>
      </section>
    );
  }

  if (isEditMode && appointmentQuery.isError) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-start gap-3 text-danger">
          <AlertCircle className="mt-0.5 h-5 w-5" />
          <div>
            <h2>Nu am putut încărca programarea</h2>
            <p className="mt-3">Verifică dacă `appointment_id` există în clinica și încearcă din nou.</p>
          </div>
        </div>
        <div className="mt-6 flex flex-col gap-3 md:flex-row">
          <button className="button-primary" onClick={() => void appointmentQuery.refetch()} type="button">
            Reîncearcă
          </button>
          <Link className="button-secondary whitespace-nowrap" to="/programari">
            Înapoi la lista
          </Link>
        </div>
      </section>
    );
  }

  if (doctorsQuery.isLoading || patientsQuery.isLoading || specializationsQuery.isLoading) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-center gap-3 text-primary">
          <LoaderCircle className="h-5 w-5 animate-spin" />
          <span className="font-medium">Încărcăm doctorii, specializările și pacienții disponibili</span>
        </div>
        <p className="mt-3">
          Câmpurile sunt populate exclusiv din endpointurile reale `/specializations`, `/doctors` și `/patients`.
        </p>
      </section>
    );
  }

  if (
    doctorsQuery.isError ||
    patientsQuery.isError ||
    specializationsQuery.isError ||
    doctorSchedulesQuery.isError ||
    appointmentsAvailabilityQuery.isError
  ) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-start gap-3 text-danger">
          <AlertCircle className="mt-0.5 h-5 w-5" />
          <div>
            <span className="badge-soft">Programari</span>
            <h2 className="mt-4">Nu am putut încărca datele necesare formularului</h2>
            <p className="mt-3">
              Fără specializări, doctori, programe de doctor, programări existente și pacienți încărcați din API,
              formularul nu poate fi folosit în siguranță.
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-3 md:flex-row">
          <button
            className="button-primary"
            onClick={() => {
              void doctorsQuery.refetch();
              void specializationsQuery.refetch();
              void patientsQuery.refetch();
              void doctorSchedulesQuery.refetch();
              void appointmentsAvailabilityQuery.refetch();
            }}
            type="button"
          >
            Reîncearcă
          </button>
          <Link className="button-secondary" to="/pacienti">
            Deschide modulul Pacienți
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section
      className="panel p-4 md:p-5"
      style={{ fontFamily: APPOINTMENT_FLOW_FONT_FAMILY, letterSpacing: APPOINTMENT_FLOW_LETTER_SPACING }}
    >
      {showConfirmOverlay && overlayRoot !== null
        ? createPortal(
            <div className="fixed inset-0 z-[115] flex items-center justify-center bg-slate-950/48 px-4 ">
              <div
                className={`w-full max-w-md rounded-[32px] border border-emerald-200 bg-white/96 px-7 py-8 text-center shadow-slate-900/30 ring-1 ring-slate-200/90 transition-all duration-300 ${isConfirmOverlayVisible ? "translate-y-0 scale-100 opacity-100" : "translate-y-3 scale-95 opacity-0"}`}
              >
                <div className="mx-auto flex h-24 w-24 items-center justify-center">
                  <div
                    className={`relative flex h-24 w-24 items-center justify-center rounded-full bg-emerald-100/90 transition-all duration-500 ${isConfirmOverlayVisible ? "scale-100 opacity-100" : "scale-90 opacity-0"}`}
                  >
                    <div
                      className={`absolute inset-0 rounded-full border-8 border-emerald-300/40 ${isConfirmOverlayVisible ? "animate-ping" : ""}`}
                    />
                    <div
                      className={`relative flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-emerald-500/30 transition-all duration-700 ${isConfirmOverlayVisible ? "scale-100 rotate-0" : "scale-75 -rotate-12"}`}
                    >
                      <Check
                        className={`h-9 w-9 transition-all duration-700 ${isConfirmOverlayVisible ? "scale-100 opacity-100" : "scale-50 opacity-0"}`}
                      />
                    </div>
                  </div>
                </div>

                <h3 className="mt-5 text-2xl font-medium text-ink">Confirmi salvarea?</h3>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  {isEditMode
                    ? "Modificările vor fi salvate în programarea existentă."
                    : "Programarea va fi salvată în sistemul clinicii."}
                </p>

                <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
                  <button
                    className="button-primary min-w-[150px] gap-2"
                    onClick={() => {
                      setShowConfirmOverlay(false);
                      submitAfterConfirmation();
                    }}
                    type="button"
                  >
                    <Check className="h-5 w-5" />
                    Confirma
                  </button>
                  <button
                    className="button-secondary min-w-[150px]"
                    onClick={() => setShowConfirmOverlay(false)}
                    type="button"
                  >
                    Renunță
                  </button>
                </div>
              </div>
            </div>,
            overlayRoot,
          )
        : null}

      {showSuccessOverlay && overlayRoot !== null
        ? createPortal(
            <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/42 px-4 ">
              <div
                className={`w-full max-w-md rounded-[32px] border border-emerald-200 bg-white/98 px-8 py-9 text-center shadow-slate-900/30 ring-1 ring-slate-200/90 transition-all duration-300 ${isSuccessOverlayVisible ? "translate-y-0 scale-100 opacity-100" : "translate-y-2 scale-95 opacity-0"}`}
              >
                <div
                  className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-50 text-success transition-all duration-300 ${isSuccessOverlayVisible ? "scale-100 opacity-100" : "scale-90 opacity-0"}`}
                >
                  <div
                    className={`flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white transition-all duration-500 ${isSuccessOverlayVisible ? "scale-100 opacity-100" : "scale-75 opacity-0"}`}
                  >
                    <Check
                      className={`h-8 w-8 transition-all duration-700 ${isSuccessOverlayVisible ? "scale-100 opacity-100" : "scale-50 opacity-0"}`}
                    />
                  </div>
                </div>
                <h3 className="mt-6 text-2xl font-medium text-ink">Programarea a fost adaugata cu succes</h3>
                <p className="mt-3 text-sm leading-6 text-slate-500">Datele au fost salvate în sistemul clinicii.</p>
              </div>
            </div>,
            overlayRoot,
          )
        : null}

      {/* MED-UI-040: antet in stilul mobile-kit (ca Programări / Zona medicului). */}
      <section className="relative overflow-hidden rounded-[24px] bg-[linear-gradient(135deg,#08302F_0%,#0B3F3E_45%,#127D7B_100%)] px-5 pb-5 pt-4 text-white lg:px-6">
        <p className="text-[14px] font-normal uppercase tracking-[0.18em] text-white/70">Calendarul clinicii</p>
        <h2 className="mt-1 text-[26px] font-medium leading-tight text-white">
          {isEditMode ? "Actualizează programarea" : "Adaugă o programare nouă"}
        </h2>
        <p className="mt-1 max-w-2xl text-[14px] leading-snug text-white/75">
          {isEditMode
            ? "Modifici o programare existentă. Pașii se salvează pe rând, fără să pierzi ce ai completat."
            : "Alege medicul, intervalul și pacientul, apoi confirmă programarea."}
        </p>
        <Link
          className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3.5 py-2 text-[14px] font-normal text-white transition active:bg-white/25"
          to="/programari"
        >
          <ArrowLeft className="h-4 w-4" />
          Înapoi la lista
        </Link>
      </section>

      {!hasDoctors || !hasPatients ? (
        <div className="mt-8 rounded-3xl border border-amber-200 bg-amber-50 px-5 py-5 text-amber-900">
          <p className="font-medium">Formularul nu poate fi salvat încă</p>
          <p className="mt-2 text-sm leading-6">
            {hasDoctors && !hasPatients
              ? "Nu există pacienți activi în DB. Adaugă mai întâi un pacient real."
              : !hasDoctors && hasPatients
                ? "Nu există doctori activi în DB. Adaugă sau activează un doctor real pentru a continua."
                : "Nu există doctori sau pacienți activi în DB. Programarea nu poate fi creată fără ambele relații reale."}
          </p>
          <div className="mt-4 flex flex-col gap-3 md:flex-row">
            {!hasPatients ? (
              <Link className="button-secondary" to="/pacienti">
                Deschide modulul Pacienți
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      <form className="mt-5 flex flex-col gap-4" noValidate onSubmit={handleFormSubmit}>
        <input type="hidden" {...register("doctor_id", { valueAsNumber: true })} />
        <input type="hidden" {...register("patient_id", { valueAsNumber: true })} />
        <input type="hidden" {...register("start_date_time")} />
        <input type="hidden" {...register("end_date_time")} />

        {isEditMode ? (
          <section className="order-0 rounded-2xl border border-[#E3E5DE] bg-white px-3 py-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-ink">
                <CalendarDays className="h-4 w-4 text-primary" />
                {appointmentSummaryDateLabel}
              </span>
              <span aria-hidden="true" className="hidden h-4 w-px bg-[#E3E5DE] sm:block" />
              <span className="min-w-0 text-[14px] text-[#2B3438]">
                {resolvedDoctor?.doctor_display_name ?? appointmentQuery.data?.doctor_display_name ?? "-"}
                <span className="text-[#6E8189]">
                  {" "}
                  · {resolvedDoctor?.specialization_display_name ?? selectedSpecializationName ?? "-"}
                </span>
              </span>
              <span aria-hidden="true" className="hidden h-4 w-px bg-[#E3E5DE] sm:block" />
              <span className="min-w-0 text-[14px] text-[#2B3438]">
                {localPatientFormState.patient_display_name.trim() === ""
                  ? "-"
                  : localPatientFormState.patient_display_name}
                <span className="text-[#6E8189]">
                  {" "}
                  ·{" "}
                  {localPatientFormState.phone_number.trim() === ""
                    ? "fără telefon"
                    : localPatientFormState.phone_number}
                </span>
              </span>

              <span className="rounded-full bg-[#F7F8F4] px-2 py-0.5 text-[14px] font-normal text-[#2B3438]">
                {appointmentQuery.data?.appointment_status ?? "-"}
              </span>
              <span className="rounded-full bg-[#F7F8F4] px-2 py-0.5 text-[14px] font-normal text-[#2B3438]">
                {appointmentQuery.data?.confirmation_status ?? "-"}
              </span>
              {appointmentQuery.data?.checked_in_at === null || appointmentQuery.data?.checked_in_at === undefined ? (
                <span className="rounded-full bg-[#F7F8F4] px-2 py-0.5 text-[14px] font-normal text-[#6E8189]">
                  Nu a sosit încă
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[14px] font-normal text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Sosit la{" "}
                  {new Intl.DateTimeFormat("ro-RO", { hour: "2-digit", minute: "2-digit" }).format(
                    new Date(appointmentQuery.data.checked_in_at),
                  )}
                </span>
              )}

              <div className="ml-auto flex flex-wrap gap-1.5">
                {appointmentQuery.data?.paid_at != null ? (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3E5DE] bg-[#F7F8F4] px-2.5 py-1.5 text-[14px] font-normal text-[#5C6A6E]"
                    title="Vizita este deja încasată; check-in-ul nu mai este necesar."
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Vizită încasată
                  </span>
                ) : (
                  <button
                    className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[14px] font-normal transition ${appointmentQuery.data?.checked_in_at === null || appointmentQuery.data?.checked_in_at === undefined ? "bg-emerald-600 text-white hover:bg-emerald-700" : "border border-[#E3E5DE] bg-white text-[#5C6A6E] hover:bg-[#F7F8F4]"}`}
                    disabled={
                      checkInMutation.isPending || undoCheckInMutation.isPending || appointmentQuery.data === undefined
                    }
                    onClick={() => {
                      if (
                        appointmentQuery.data?.checked_in_at === null ||
                        appointmentQuery.data?.checked_in_at === undefined
                      ) {
                        checkInMutation.mutate();
                        return;
                      }

                      undoCheckInMutation.mutate();
                    }}
                    type="button"
                  >
                    {appointmentQuery.data?.checked_in_at === null ||
                    appointmentQuery.data?.checked_in_at === undefined ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <Undo2 className="h-4 w-4" />
                    )}
                    {appointmentQuery.data?.checked_in_at === null || appointmentQuery.data?.checked_in_at === undefined
                      ? "Preia pacient"
                      : "Anulează sosirea"}
                  </button>
                )}
                {/* MED-FLOW-004: anularea programarii din clinica. */}
                {appointmentQuery.data !== undefined && appointmentQuery.data.appointment_status !== "Anulată" ? (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-[14px] font-normal text-rose-700 transition hover:bg-rose-50"
                    disabled={cancelAppointmentMutation.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Anulezi programarea lui ${appointmentQuery.data?.patient_display_name ?? "pacientului"}? Pacientul primește SMS, iar ora devine liberă.`,
                        )
                      ) {
                        cancelAppointmentMutation.mutate();
                      }
                    }}
                    title="Anulează programarea și anunță pacientul prin SMS."
                    type="button"
                  >
                    {cancelAppointmentMutation.isPending ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" />
                    ) : (
                      <CalendarX2 className="h-4 w-4" />
                    )}
                    Anulează programarea
                  </button>
                ) : null}
                <button
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3E5DE] bg-white px-2.5 py-1.5 text-[14px] font-normal text-[#0F4C5C] transition hover:bg-[#EAF4F3]"
                  onClick={() => void handleDoctorSheet()}
                  type="button"
                >
                  <FileText className="h-4 w-4" />
                  Fișă medic
                </button>
              </div>
            </div>
          </section>
        ) : null}

        {isEditMode ? (
          <nav
            aria-label="Secționale programării"
            className="sticky top-2 z-30 rounded-2xl border border-[#E3E5DE] bg-[#FFFFFF] px-2 py-1.5"
          >
            {/* MED-UX-015: fluxul se citeste ca un timeline: 1 -> 2 -> 3 -> 4 -> 5, cu linii de
 legatura intre pasi si bifa pe cei incheiati. Uneltele (reprogramare, SMS) sunt
 separate jos, fara numar, ca sa nu se amestece cu ordinea operatiilor. */}
            <ol className="flex flex-wrap items-center gap-y-2">
              {APPOINTMENT_FLOW_STEPS.map((step, index) => {
                const tab = APPOINTMENT_EDIT_TABS.find((item) => item.key === step.key);
                const label = tab === undefined ? step.label : tab.label;
                const isActive = activeTab === step.key;
                const isDone = isFlowStepDone(step.key);
                const isLast = index === APPOINTMENT_FLOW_STEPS.length - 1;

                return (
                  <li className="flex items-center" key={step.key}>
                    <button
                      className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[14px] font-normal transition ${
                        isActive
                          ? "bg-primary text-white"
                          : isDone
                            ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            : "bg-[#F7F8F4] text-[#33454C] hover:bg-[#EFF2EA]"
                      }`}
                      onClick={() => setActiveTab(step.key)}
                      type="button"
                    >
                      <span
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[14px] font-normal ${
                          isActive
                            ? "bg-white/25 text-white"
                            : isDone
                              ? "bg-emerald-600 text-white"
                              : "bg-white text-[#5C6A6E] ring-1 ring-[#E3E5DE]"
                        }`}
                      >
                        {isDone && !isActive ? <Check className="h-3 w-3" /> : index + 1}
                      </span>
                      {label}
                    </button>
                    {isLast ? null : (
                      <span
                        aria-hidden="true"
                        className={`mx-1.5 hidden h-[2px] w-6 rounded-full sm:block sm:w-9 ${
                          isDone ? "bg-emerald-300" : "bg-[#E6E8E1]"
                        }`}
                      />
                    )}
                  </li>
                );
              })}
            </ol>

            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[#F0F2EC] pt-2">
              <span className="mr-1 text-[14px] font-normal uppercase tracking-[0.14em] text-[#9AA6A0]">
                Alte acțiuni
              </span>
              {APPOINTMENT_EDIT_TABS.filter((tab) => tab.key === "referral" || tab.key === "sms").map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.key;

                return (
                  <button
                    className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[14px] font-normal transition ${
                      isActive ? "bg-primary text-white" : "bg-[#F7F8F4] text-[#33454C] hover:bg-[#EFF2EA]"
                    }`}
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    type="button"
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
              {appointmentQuery.data?.results_finalized_at != null ? (
                <button
                  className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-[#E9ECE5] bg-white px-2.5 py-1.5 text-[14px] font-normal text-[#5C6A6E] transition hover:bg-[#F7F8F4] disabled:opacity-60"
                  disabled={reopenConsultMutation.isPending}
                  onClick={() => reopenConsultMutation.mutate()}
                  type="button"
                >
                  {reopenConsultMutation.isPending ? (
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Undo2 className="h-3.5 w-3.5" />
                  )}
                  Redeschide consultația
                </button>
              ) : null}
            </div>
          </nav>
        ) : null}

        {!isEditMode || activeTab === "patient" ? (
          <section
            className={`${isEditMode ? "order-1" : "order-4"} rounded-3xl border border-[#E3E5DE] bg-white p-3 md:p-4`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[15px] font-medium leading-tight text-ink">
                {isEditMode ? "Date pacient" : "4. Date pacient"}
              </h3>
              <p className="text-[14px] text-[#5C6A6E]">
                {isEditMode
                  ? "Preluate din fișa reală · se pot actualiza oricând"
                  : "Alege sau completează pacientul real din DB"}
              </p>
            </div>

            {isEditMode ? (
              <>
                <div
                  className={`mt-2.5 flex flex-wrap items-center gap-2 rounded-2xl border px-3 py-2 ${obligatoriiPacient.complet ? "border-emerald-200 bg-emerald-50/70" : "border-amber-200 bg-amber-50/70"}`}
                >
                  <span className="text-[14px] font-normal text-[#2B3438]">
                    {obligatoriiPacient.complet ? "Date obligatorii complete" : "Completează datele obligatorii:"}
                  </span>
                  {obligatoriiPacient.elemente.map((element) => (
                    <button
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[14px] font-normal transition ${element.ok ? "bg-emerald-100 text-emerald-800" : "bg-white text-amber-800 ring-1 ring-amber-300 hover:bg-amber-100"}`}
                      key={element.cheie}
                      onClick={() => {
                        const camp = document.getElementById(element.cheie);

                        if (camp !== null) {
                          camp.focus();
                        }
                      }}
                      type="button"
                    >
                      {element.ok ? <Check className="h-3.5 w-3.5" /> : null}
                      {element.eticheta}
                    </button>
                  ))}

                  <div className="ml-auto flex items-center gap-2">
                    {!obligatoriiPacient.complet ? (
                      <button
                        className="rounded-xl border border-[#E3E5DE] bg-white px-2.5 py-1.5 text-[14px] font-normal text-[#0F4C5C] hover:bg-[#EAF4F3]"
                        onClick={focusPrimulCampLipsa}
                        type="button"
                      >
                        Completează primul câmp lipsă
                      </button>
                    ) : null}
                    <button
                      className="button-primary min-h-0 gap-2 px-3 py-1.5 text-[14px]"
                      disabled={!obligatoriiPacient.complet || patientSaveMutation.isPending}
                      onClick={() => patientSaveMutation.mutate()}
                      type="button"
                    >
                      {patientSaveMutation.isPending ? (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Salvează datele pacientului
                    </button>
                  </div>
                </div>

                <div className="mt-2.5">
                  <PatientConsentCard
                    appointmentId={appointmentQuery.data?.appointment_id ?? null}
                    blockedHint="Completează întâi datele obligatorii ale pacientului, apoi consemnează acordul GDPR."
                    clinicName={clinicProfileQuery.data?.display_name ?? "Clinica"}
                    isBlocked={!obligatoriiPacient.complet}
                    patientName={selectedPatient?.patient_display_name ?? localPatientFormState.patient_display_name}
                  />
                </div>
              </>
            ) : null}

            <div className="mt-2.5 grid grid-cols-2 gap-x-2 gap-y-1.5 md:grid-cols-12">
              <div className="col-span-2 md:col-span-4">
                <label
                  className="mb-1 block text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]"
                  htmlFor="patient-search"
                >
                  Nume pacient
                </label>
                <div className="relative" ref={patientDropdownRef}>
                  <input
                    aria-invalid={errors.patient_id !== undefined}
                    className="block h-8 w-full rounded-lg border border-[#E3E5DE] bg-white px-2.5 text-[14px] text-ink placeholder:text-[#8B9A9C] focus:border-primary"
                    id="patient-search"
                    onChange={(event) => {
                      if (selectedPatientId > 0) {
                        setValue("patient_id", 0, {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                      }
                      setPatientSearchValue(event.target.value);
                      setIsPatientDropdownOpen(true);
                    }}
                    onFocus={() => setIsPatientDropdownOpen(true)}
                    placeholder="Caută după nume, telefon sau CNP"
                    value={patientSearchValue}
                  />

                  {isPatientDropdownOpen && filteredPatients.length > 0 ? (
                    <div className="absolute z-20 mt-1 w-full rounded-xl border border-[#E3E5DE] bg-white p-1.5">
                      <div className="max-h-60 overflow-y-auto">
                        {filteredPatients.map((patient) => (
                          <button
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left ${selectedPatientId === patient.patient_id ? "bg-[#F7F8F4] text-ink" : "text-[#2B3438] hover:bg-[#F7F8F4]"}`}
                            key={patient.patient_id}
                            onClick={() => {
                              setValue("patient_id", patient.patient_id, {
                                shouldDirty: true,
                                shouldValidate: true,
                              });
                              setPatientSearchValue(patient.patient_display_name);
                              setLocalPatientFormState(buildLocalPatientFormStateFromPatient(patient));
                              setLocalPatientFormOwnerId(patient.patient_id);
                              setHasManualSexOverride(false);
                              setHasManualBirthDateOverride(false);
                              setIsPatientDropdownOpen(false);
                            }}
                            type="button"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-[14px] font-normal">
                                {patient.patient_display_name}
                              </span>
                              <span className="block truncate text-[14px] text-[#6E8189]">
                                {patient.phone_number}
                                {patient.cnp ? ` · ${patient.cnp}` : ""}
                              </span>
                            </span>
                            <span className="shrink-0 text-[14px] text-[#6E8189]">ID {patient.patient_id}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
                {errors.patient_id !== undefined ? (
                  <p className="mt-1 text-[14px] font-normal text-danger">{errors.patient_id.message}</p>
                ) : null}
              </div>

              <div className="col-span-1 md:col-span-3">
                <label
                  className="mb-1 block text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]"
                  htmlFor="patient-cnp-local"
                >
                  CNP
                </label>{" "}
                <input
                  className="block h-8 w-full rounded-lg border border-[#E3E5DE] bg-white px-2.5 text-[14px] text-ink placeholder:text-[#8B9A9C] focus:border-primary"
                  id="patient-cnp-local"
                  inputMode="numeric"
                  maxLength={13}
                  onChange={(event) => {
                    const normalizedValue = normalizePatientCnpInput(event.target.value);

                    setHasManualSexOverride(false);
                    setHasManualBirthDateOverride(false);
                    setBirthDateError(null);
                    setLocalPatientFormState((currentState) => ({
                      ...currentState,
                      cnp: normalizedValue,
                    }));
                  }}
                  placeholder="13 cifre"
                  type="text"
                  value={localPatientFormState.cnp}
                />
                {hasInvalidPatientCnp ? (
                  <p className="mt-1 text-[14px] font-normal text-amber-700">CNP invalid</p>
                ) : null}
              </div>

              <div className="col-span-1 md:col-span-3">
                <span className="mb-1 block text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]">
                  Sex
                </span>
                <div
                  className="inline-flex h-8 w-full items-center rounded-lg border border-[#E3E5DE] bg-[#F7F8F4] p-0.5"
                  id="patient-sex-local"
                >
                  {(["Masculin", "Feminin"] as const).map((sexOption) => {
                    const isSelected = localPatientFormState.sex === sexOption;

                    return (
                      <button
                        className={`h-full flex-1 rounded-md px-2 text-[14px] font-normal transition ${isSelected ? "bg-primary text-white" : "text-[#5C6A6E] hover:bg-white"}`}
                        key={sexOption}
                        onClick={() => {
                          setHasManualSexOverride(true);
                          setLocalPatientFormState((currentState) => ({
                            ...currentState,
                            sex: sexOption,
                          }));
                        }}
                        type="button"
                      >
                        {sexOption}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="col-span-1 md:col-span-2">
                <label
                  className="mb-1 block text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]"
                  htmlFor="patient-birth-date-local"
                >
                  Data nașterii
                </label>
                <input
                  className="block h-8 w-full rounded-lg border border-[#E3E5DE] bg-white px-2.5 text-[14px] text-ink placeholder:text-[#8B9A9C] focus:border-primary"
                  id="patient-birth-date-local"
                  onChange={(event) => {
                    setHasManualBirthDateOverride(true);
                    setLocalPatientFormState((currentState) => ({
                      ...currentState,
                      birth_date: formatRomanianDateInput(event.target.value),
                    }));
                  }}
                  onBlur={() => {
                    if (
                      localPatientFormState.birth_date.trim() !== "" &&
                      convertRomanianDateToIso(localPatientFormState.birth_date) === null
                    ) {
                      setBirthDateError("Format zz.ll.aaaa.");
                      return;
                    }

                    setBirthDateError(null);
                  }}
                  inputMode="numeric"
                  placeholder="zz.ll.aaaa"
                  type="text"
                  value={localPatientFormState.birth_date}
                />
                {birthDateError !== null ? (
                  <p className="mt-1 text-[14px] font-normal text-danger">{birthDateError}</p>
                ) : null}
              </div>

              <div className="col-span-1 md:col-span-1">
                <label
                  className="mb-1 block text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]"
                  htmlFor="patient-age-local"
                >
                  Vârstă
                </label>
                <input
                  className="block h-8 w-full rounded-lg border border-[#E9ECE5] bg-[#F7F8F4] px-2.5 text-[14px] font-normal text-[#5C6A6E]"
                  id="patient-age-local"
                  readOnly
                  type="text"
                  value={ageLabel}
                />
              </div>

              <div className="col-span-1 md:col-span-2">
                <label
                  className="mb-1 block text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]"
                  htmlFor="patient-city-local"
                >
                  Ora?
                </label>
                <input
                  className="block h-8 w-full rounded-lg border border-[#E3E5DE] bg-white px-2.5 text-[14px] text-ink placeholder:text-[#8B9A9C] focus:border-primary"
                  id="patient-city-local"
                  onChange={(event) => {
                    setLocalPatientFormState((currentState) => ({
                      ...currentState,
                      city: event.target.value,
                    }));
                  }}
                  placeholder="Oraș"
                  value={localPatientFormState.city}
                />
              </div>

              <div className="col-span-1 md:col-span-3">
                <label
                  className="mb-1 block text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]"
                  htmlFor="patient-phone-local"
                >
                  Telefon
                </label>
                <input
                  className="block h-8 w-full rounded-lg border border-[#E3E5DE] bg-white px-2.5 text-[14px] text-ink placeholder:text-[#8B9A9C] focus:border-primary"
                  id="patient-phone-local"
                  onChange={(event) => {
                    setLocalPatientFormState((currentState) => ({
                      ...currentState,
                      phone_number: event.target.value,
                    }));
                  }}
                  placeholder="07xx xxx xxx"
                  value={localPatientFormState.phone_number}
                />
                {exactPhoneMatch !== null && selectedPatientId <= 0 ? (
                  <div className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[14px] text-amber-900">
                    <p className="font-medium">Exista deja un pacient cu acest telefon</p>
                    <p className="mt-0.5">
                      {exactPhoneMatch.patient_display_name} · {exactPhoneMatch.phone_number}
                    </p>
                    <button
                      className="mt-1 rounded-md border border-amber-300 bg-white px-2 py-1 text-[14px] font-normal text-amber-900 transition hover:bg-amber-100"
                      onClick={() => {
                        setValue("patient_id", exactPhoneMatch.patient_id, {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                        setPatientSearchValue(exactPhoneMatch.patient_display_name);
                        setLocalPatientFormState(buildLocalPatientFormStateFromPatient(exactPhoneMatch));
                        setLocalPatientFormOwnerId(exactPhoneMatch.patient_id);
                        setHasManualSexOverride(false);
                        setHasManualBirthDateOverride(false);
                        setIsPatientDropdownOpen(false);
                      }}
                      type="button"
                    >
                      Folosește pacientul existent
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="col-span-2 md:col-span-4">
                <label
                  className="mb-1 block text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]"
                  htmlFor="patient-email-local"
                >
                  Email
                </label>{" "}
                <input
                  className="block h-8 w-full rounded-lg border border-[#E3E5DE] bg-white px-2.5 text-[14px] text-ink placeholder:text-[#8B9A9C] focus:border-primary"
                  id="patient-email-local"
                  onBlur={() => {
                    void persistPatientEmail();
                  }}
                  onChange={(event) =>
                    setLocalPatientFormState((currentState) => ({
                      ...currentState,
                      email: event.target.value,
                    }))
                  }
                  placeholder="email@exemplu.ro"
                  type="email"
                  value={localPatientFormState.email}
                />
                <p className="mt-1 text-[14px] text-[#6E8189]">
                  Se salvează automat și se folosește la trimiterea fișei.
                </p>
              </div>
            </div>
          </section>
        ) : null}

        {!isEditMode ? (
          <>
            <section className="order-1 rounded-3xl border border-slate-200 bg-white p-4 md:p-5">
              <div>
                <h3 className="text-lg font-medium text-ink">1. Alege specializarea și medicul</h3>
                <p className="mt-1 text-sm text-slate-500">
                  Specializarea filtrează în timp real doar medicii activi disponibili în clinica.
                </p>
              </div>

              <div className="mt-4 space-y-4">
                <div>
                  <p className="mb-3 block text-base font-medium text-ink">Specializare</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      className={`rounded-full border px-4 py-2 text-sm font-medium transition ${selectedSpecializationId === null ? "border-primary/30 bg-primarySoft text-primary" : "border-slate-200 bg-white text-slate-600 hover:border-primary/20 hover:bg-primary/5 hover:text-primary"}`}
                      onClick={() => {
                        setSelectedSpecializationId(null);
                        setDoctorSearchValue("");
                      }}
                      type="button"
                    >
                      Toate specializarile
                    </button>
                    {visibleSpecializations.map((specialization) => (
                      <button
                        className={`rounded-full border px-4 py-2 text-sm font-medium transition ${selectedSpecializationId === specialization.specialization_id ? "border-primary/30 bg-primarySoft text-primary" : "border-slate-200 bg-white text-slate-600 hover:border-primary/20 hover:bg-primary/5 hover:text-primary"}`}
                        key={specialization.specialization_id}
                        onClick={() => {
                          setSelectedSpecializationId(specialization.specialization_id);
                          setDoctorSearchValue("");
                        }}
                        type="button"
                      >
                        {specialization.specialization_display_name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.2fr)]">
                  <div className="rounded-3xl border border-slate-200 bg-slate-50 px-4 py-4">
                    <p className="text-sm font-medium text-slate-500">Specializarea selectată</p>
                    <p className="mt-2 text-base font-medium text-ink">
                      {selectedSpecializationId === null
                        ? "Toate specializarile"
                        : (visibleSpecializations.find(
                            (specialization) => specialization.specialization_id === selectedSpecializationId,
                          )?.specialization_display_name ?? "Toate specializarile")}
                    </p>
                    <p className="mt-2 text-sm text-slate-500">
                      {hasFilteredDoctors
                        ? `${filteredDoctors.length} ${filteredDoctors.length === 1 ? "medic disponibil" : "medici disponibili"}`
                        : "Nu există doctori disponibili pentru filtrarea curentă."}
                    </p>
                  </div>

                  <div>
                    <label className="mb-2 block text-base font-medium text-ink" htmlFor="doctor_id">
                      Medic activ
                    </label>
                    <div className="rounded-3xl border border-slate-200 bg-white p-3" id="doctor_id">
                      <input
                        className="input-base"
                        onChange={(event) => setDoctorSearchValue(event.target.value)}
                        placeholder="Caută doctor"
                        value={doctorSearchValue}
                      />

                      {filteredDoctors.length === 0 ? (
                        <div className="mt-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-500">
                          Nu exista doctori activi pentru filtrarea curenta.
                        </div>
                      ) : (
                        <div className="mt-3 max-h-72 overflow-y-auto rounded-2xl border border-slate-100">
                          {filteredDoctors.map((doctor: DoctorListItem) => (
                            <button
                              className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm transition ${selectedDoctorId === doctor.doctor_id ? "bg-primary/5 text-ink" : "text-slate-600 hover:bg-slate-50 hover:text-ink"}`}
                              key={doctor.doctor_id}
                              onClick={() => {
                                setValue("doctor_id", doctor.doctor_id, {
                                  shouldDirty: true,
                                  shouldValidate: true,
                                });
                              }}
                              type="button"
                            >
                              <div>
                                <span className="block font-medium">{doctor.doctor_display_name}</span>
                                <span className="mt-1 block text-[14px] text-slate-400">
                                  {doctor.specialization_display_name}
                                </span>
                              </div>
                              {selectedDoctorId === doctor.doctor_id ? (
                                <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[14px] font-normal text-primary">
                                  Selectat
                                </span>
                              ) : null}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {errors.doctor_id !== undefined ? (
                      <p className="mt-2 text-sm font-medium text-danger">{errors.doctor_id.message}</p>
                    ) : null}
                  </div>
                </div>
              </div>

              {hasDoctors && !hasFilteredDoctors ? (
                <div className="mt-3 rounded-3xl border border-sky-200 bg-sky-50 px-4 py-3 text-sky-900">
                  <p className="font-medium">Nu există doctori pentru filtrarea curentă</p>
                  <p className="mt-1 text-sm leading-6">
                    {selectedSpecializationId === null
                      ? "Alege o specializare sau selectează un medic din lista activă."
                      : normalizedDoctorSearchValue === ""
                        ? "Nu există doctori activi pentru specializarea aleasă."
                        : "Nu există doctori activi pentru căutarea curentă."}
                  </p>
                </div>
              ) : null}
            </section>

            <div className="order-2">
              <AppointmentServicesSelector
                doctor={selectedDoctor}
                slotDurationMinutes={selectedSlotDurationMinutes}
                subtitle="Serviciile disponibile se schimbă automat odată cu specializarea aleasă."
                title="2. Servicii medicale"
              />
            </div>

            <section className="order-3 rounded-3xl border border-slate-200 bg-white p-4 md:p-5">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h3 className="text-lg font-medium text-ink">3. Alege intervalul</h3>
                {hasSelectedDoctor ? <span className="text-sm text-slate-500">Săptămâna / luna</span> : null}
              </div>

              <div className="min-h-[320px]">
                {!hasSelectedDoctor ? (
                  <div className="flex min-h-[320px] items-center rounded-3xl border border-sky-200 bg-sky-50 px-4 py-3 text-sky-900">
                    <p className="font-medium">Alege mai întâi specializarea și doctorul</p>
                  </div>
                ) : doctorSchedulesQuery.isLoading || appointmentsAvailabilityQuery.isLoading ? (
                  <div className="flex min-h-[320px] items-center justify-center rounded-3xl border border-slate-200 bg-slate-50 px-4 py-3 text-primary">
                    <div className="flex items-center gap-3">
                      <LoaderCircle className="h-5 w-5 animate-spin" />
                      <span className="font-medium">Încărcăm programul doctorului și programările deja existente</span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                      <div className="inline-flex rounded-2xl bg-[#edf7f6] p-1">
                        <button
                          className={`min-h-11 rounded-2xl px-4 py-2 text-sm font-medium transition ${availabilityViewMode === "week" ? "bg-[#2e7e8f] text-white /20" : "text-[#406b69] hover:bg-white/70"}`}
                          onClick={() => {
                            setAvailabilityViewMode("week");
                            setAvailabilityPeriodIndex(0);
                          }}
                          type="button"
                        >
                          Săptămâna
                        </button>
                        <button
                          className={`min-h-11 rounded-2xl px-4 py-2 text-sm font-medium transition ${availabilityViewMode === "month" ? "bg-[#2e7e8f] text-white /20" : "text-[#406b69] hover:bg-white/70"}`}
                          onClick={() => {
                            setAvailabilityViewMode("month");
                            setAvailabilityPeriodIndex(0);
                          }}
                          type="button"
                        >
                          Luna
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                        <span className="rounded-full bg-[#eef7f6] px-3 py-1.5 font-medium text-[#285f5c]">
                          {availabilityPeriodLabel}
                        </span>
                        <button
                          className="button-secondary min-h-11 gap-2 px-4 py-2"
                          onClick={() => setAvailabilityPeriodIndex((currentValue) => currentValue - 1)}
                          type="button"
                        >
                          <ChevronLeft className="h-4 w-4" />
                          Anterior
                        </button>
                        <button
                          className="button-primary min-h-11 gap-2 px-4 py-2"
                          onClick={() => setAvailabilityPeriodIndex((currentValue) => currentValue + 1)}
                          type="button"
                        >
                          Next
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[14px] font-normal uppercase tracking-[0.16em] text-slate-500">
                      <span className="inline-flex items-center gap-2 rounded-full bg-[#eff7f6] px-3 py-1.5 text-[#356663]">
                        <span className="h-3 w-3 rounded-full bg-[#74c9c1]" />
                        Disponibil
                      </span>
                      <span className="inline-flex items-center gap-2 rounded-full bg-[#f3f6f5] px-3 py-1.5 text-slate-500">
                        <span className="h-3 w-3 rounded-full bg-[#cfd9d7]" />
                        Indisponibil
                      </span>
                      <span className="inline-flex items-center gap-2 rounded-full bg-[#dff3f1] px-3 py-1.5 text-[#245c59]">
                        <span className="h-3 w-3 rounded-full bg-[#2e7e8f]" />
                        Selectat
                      </span>
                    </div>

                    <p className="text-sm text-slate-500">
                      Orele sunt generate exclusiv din durata reală de consultație configurată pentru medic în programul
                      lui activ.
                    </p>

                    {selectedAvailabilitySummary !== null ? (
                      <div className="flex flex-col gap-3 rounded-[26px] border border-[#b8dfdb] bg-[#eaf6f4] px-4 py-4 md:flex-row md:items-center md:justify-between">
                        <div>
                          <p className="text-sm font-medium uppercase tracking-[0.16em] text-[#3d6f6b]">
                            Slot selectat
                          </p>
                          <p className="mt-1 text-base font-medium text-[#1f5250]">{selectedAvailabilitySummary}</p>
                        </div>
                        <button
                          className="button-secondary min-h-11 px-4 py-2"
                          onClick={() => {
                            setSelectedSlot(null);
                            setValue("start_date_time", "", {
                              shouldDirty: true,
                              shouldValidate: true,
                            });
                            setValue("end_date_time", "", {
                              shouldDirty: true,
                              shouldValidate: true,
                            });
                          }}
                          type="button"
                        >
                          Elimină selecția
                        </button>
                      </div>
                    ) : null}

                    {availabilityTimeLabels.length === 0 ? (
                      <div className="flex min-h-[220px] items-center rounded-[28px] border border-[#d6e7e5] bg-[#f7fbfb] px-4 py-3 text-[#5c7572]">
                        <p className="font-medium">Doctorul nu are intervale active în perioada afișată.</p>
                      </div>
                    ) : (
                      <div className="w-full rounded-[30px] border border-[#d7ebe8] bg-[linear-gradient(180deg,#fdfefe_0%,#f5fbfa_100%)] p-2 lg:p-3">
                        <div className="w-full">
                          <div
                            className="grid w-full gap-1.5 lg:gap-2"
                            style={{
                              gridTemplateColumns: `148px repeat(${availabilityTimeLabels.length}, minmax(0, 1fr))`,
                            }}
                          >
                            <div className="sticky left-0 z-20 flex min-h-[56px] items-center rounded-[18px] border border-white/80 bg-white/95 px-3 lg:min-h-[64px] lg:rounded-[22px] lg:px-4">
                              <div>
                                <p className="text-[14px] font-normal uppercase tracking-[0.18em] text-slate-400">Zi</p>
                                <p className="mt-1 text-[14px] font-normal text-slate-600 lg:text-sm">Program</p>
                              </div>
                            </div>

                            {availabilityTimeLabels.map((timeLabel) => (
                              <div
                                className="flex min-h-[56px] items-center justify-center rounded-[18px] border border-white/80 bg-white/95 px-1 text-center text-[14px] font-normal text-slate-700 lg:min-h-[64px] lg:rounded-[22px] lg:px-2 lg:text-sm"
                                key={`header-${timeLabel}`}
                              >
                                {timeLabel}
                              </div>
                            ))}

                            {availabilityDays.map((day) => {
                              const isSelectedDay = activeAvailabilityDay === day.value;
                              const monthLabel = day.display.startsWith(day.dayNumber)
                                ? day.display.slice(day.dayNumber.length).trim()
                                : day.display;

                              return (
                                <div className="contents" key={`day-row-${day.value}`}>
                                  <button
                                    className={`sticky left-0 z-10 flex min-h-[58px] items-center rounded-[18px] border px-3 text-left transition lg:min-h-[70px] lg:rounded-[22px] lg:px-4 ${isSelectedDay ? "border-[#6cbeb8] bg-[#def2f0] text-[#1f5350]" : day.isToday ? "border-[#bcdedb] bg-[#f0f8f7] text-[#356663]" : "border-white/80 bg-white/95 text-slate-600 hover:border-[#b8dfdb] hover:bg-[#f5fbfa]"}`}
                                    onClick={() => setSelectedAvailabilityDay(day.value)}
                                    type="button"
                                  >
                                    <div>
                                      <span className="block text-[14px] font-normal lg:text-sm">{day.title}</span>
                                      <span className="mt-1 block text-[14px] opacity-80 lg:text-sm">
                                        {day.dayNumber} {monthLabel}
                                      </span>
                                    </div>
                                  </button>

                                  {availabilityTimeLabels.map((timeLabel) => {
                                    const daySlots = availabilitySlotsByDay.get(day.value);
                                    const availableSlot = daySlots?.available.get(timeLabel) ?? null;
                                    const scheduledSlot = daySlots?.all.get(timeLabel) ?? null;
                                    const highlightedSlot = availableSlot ?? scheduledSlot;
                                    const isSelectedSlot =
                                      highlightedSlot !== null &&
                                      startDateTimeValue === highlightedSlot.start &&
                                      endDateTimeValue === highlightedSlot.end;

                                    if (availableSlot !== null) {
                                      return (
                                        <button
                                          aria-label={`${day.fullLabel} ${availableSlot.label}`}
                                          className={`min-h-[58px] rounded-[18px] border px-1 text-[14px] font-normal transition lg:min-h-[70px] lg:rounded-[22px] lg:text-sm ${isSelectedSlot ? "border-[#2e7e8f] bg-[#2e7e8f] text-white /25" : "border-[#84cbc4] bg-[#afe3dd] text-[#1f5653] hover:border-[#5db8b1] hover:bg-[#88d4cc]"}`}
                                          key={`${day.value}-${timeLabel}`}
                                          onClick={() => {
                                            setSelectedAvailabilityDay(day.value);
                                            setSelectedSlot({
                                              start_date_time: availableSlot.start,
                                              end_date_time: availableSlot.end,
                                              label: availableSlot.label,
                                              day_value: day.value,
                                            });
                                            setValue("start_date_time", availableSlot.start, {
                                              shouldDirty: true,
                                              shouldValidate: true,
                                            });
                                            setValue("end_date_time", availableSlot.end, {
                                              shouldDirty: true,
                                              shouldValidate: true,
                                            });
                                          }}
                                          type="button"
                                        >
                                          {availableSlot.label}
                                        </button>
                                      );
                                    }

                                    return (
                                      <div
                                        className={`min-h-[58px] rounded-[18px] border lg:min-h-[70px] lg:rounded-[22px] ${scheduledSlot !== null ? "border-[#d2dbda] bg-[#edf2f1]" : "border-[#edf2f1] bg-[#f8fbfa]"}`}
                                        key={`${day.value}-${timeLabel}`}
                                      />
                                    );
                                  })}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {!hasAvailableSlotsInDisplayedPeriod && availabilityTimeLabels.length > 0 ? (
                      <div className="rounded-[24px] border border-[#d8e3e1] bg-[#f6f9f8] px-4 py-3 text-sm font-medium text-slate-500">
                        În perioada afișată toate sloturile sunt ocupate, în trecut sau în afara programului activ.
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            </section>
          </>
        ) : null}

        {isEditMode && activeTab === "services" ? (
          <div className="space-y-2">
            <AppointmentServicesSelector
              doctor={resolvedDoctor}
              initialSelectedServiceIds={initialSelectedServiceIds}
              onSelectedServicesChange={setSelectedAppointmentServices}
              slotDurationMinutes={selectedSlotDurationMinutes}
              subtitle=""
              title="Servicii efectuate"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E3E5DE] bg-[#FFFFFF] px-3 py-2">
              <p className="text-[14px] font-normal text-[#5C6A6E]">
                {selectedAppointmentServices.length === 0
                  ? "Niciun serviciu bifat."
                  : `${selectedAppointmentServices.length} servicii bifate · ${new Intl.NumberFormat("ro-RO").format(selectedAppointmentServices.reduce((total, service) => total + service.price, 0))} lei`}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  className="inline-flex items-center gap-2 rounded-xl border border-[#E9ECE5] bg-white px-3 py-2 text-[14px] font-normal text-[#5C6A6E] transition hover:bg-[#F7F8F4] disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isSavingServices}
                  onClick={() => void persistAppointmentServices()}
                  type="button"
                >
                  {isSavingServices ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Salvează serviciile
                </button>
                <button
                  className="button-primary min-h-0 gap-2 px-4 py-2 text-[14px]"
                  disabled={isSavingServices || selectedAppointmentServices.length === 0}
                  onClick={() => {
                    void persistAppointmentServices().then((wasSaved) => {
                      if (wasSaved) {
                        setActiveTab("results");
                      }
                    });
                  }}
                  type="button"
                >
                  Continuă la rezultate
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* MED-DENTAL-DEMO-001: harta dentara 3D a fost mutata in platforma (doar demonstrativ). */}

        {isEditMode && activeTab === "payment" ? (
          <AppointmentPaymentCard
            appointmentId={appointmentId}
            doctorName={resolvedDoctor?.doctor_display_name ?? appointmentQuery.data?.doctor_display_name ?? "-"}
            patientName={selectedPatient?.patient_display_name ?? localPatientFormState.patient_display_name}
            specializationName={resolvedDoctor?.specialization_display_name ?? selectedSpecializationName}
            totalDue={appointmentServicesTotal}
            visitLabel={appointmentSummaryDateLabel}
            resultsFinalizedAt={appointmentQuery.data?.results_finalized_at ?? null}
            services={persistedAppointmentServices.map((service) => ({
              durationMinutes: service.duration_minutes,
              name: service.service_name,
              price: service.final_price,
            }))}
          />
        ) : null}

        {isEditMode ? (
          activeTab === "results" ? (
            <VisitResultsWorkspace
              appointmentId={appointmentQuery.data?.appointment_id ?? null}
              doctorId={resolvedDoctor?.doctor_id ?? appointmentQuery.data?.doctor_id ?? null}
              doctorName={resolvedDoctor?.doctor_display_name ?? appointmentQuery.data?.doctor_display_name ?? "-"}
              patientBirthDate={
                localPatientFormState.birth_date.trim() === "" ? null : localPatientFormState.birth_date
              }
              patientCity={localPatientFormState.city.trim() === "" ? null : localPatientFormState.city}
              patientCnp={
                localPatientFormState.cnp.trim() === "" ? (selectedPatient?.cnp ?? null) : localPatientFormState.cnp
              }
              patientPhone={
                localPatientFormState.phone_number.trim() === "" ? null : localPatientFormState.phone_number
              }
              visitAgeLabel={ageLabel.trim() === "" ? null : ageLabel}
              patientEmail={
                localPatientFormState.email.trim() !== "" ? localPatientFormState.email.trim() : selectedPatientEmail
              }
              patientName={selectedPatient?.patient_display_name ?? localPatientFormState.patient_display_name}
              specializationName={resolvedDoctor?.specialization_display_name ?? selectedSpecializationName}
              visitLabel={appointmentSummaryDateLabel}
              onEmitResult={async (motiv?: string) => {
                await finalizeConsultMutation.mutateAsync(motiv);
              }}
              resultsFinalizedAt={appointmentQuery.data?.results_finalized_at ?? null}
            />
          ) : null
        ) : (
          <div className="order-5">
            <PatientVisitResultCard
              subtitle="Rezultatele se salvează în fișa pacientului imediat după consultație."
              title="4. Rezultatele consultației"
            />
          </div>
        )}

        {!isEditMode || activeTab === "referral" ? (
          <div className={isEditMode ? "" : "order-6"}>
            <PatientReferralCard
              initialDoctorId={selectedDoctorId > 0 ? selectedDoctorId : null}
              initialSpecializationId={selectedDoctor?.specialization_id ?? selectedSpecializationId}
              onSelectReferralTarget={handleReferralTargetSelect}
              prefillPatientId={selectedPatientId > 0 ? selectedPatientId : prefillPatientId}
              subtitle="Poți porni imediat o reprogramare reală către același medic sau către o altă specializare."
              title={isEditMode ? "Reprogramare / trimitere" : "5. Reprogramare / trimitere"}
            />
          </div>
        ) : null}

        {errors.start_date_time !== undefined || errors.end_date_time !== undefined ? (
          <div className="order-7 rounded-3xl border border-danger/20 bg-orange-50 px-4 py-4 text-danger">
            {errors.start_date_time !== undefined ? (
              <p className="text-sm font-medium">{errors.start_date_time.message}</p>
            ) : null}
            {errors.end_date_time !== undefined ? (
              <p className="text-sm font-medium">{errors.end_date_time.message}</p>
            ) : null}
          </div>
        ) : null}

        {!isEditMode || activeTab === "appointment" ? (
          <div className="order-8 rounded-3xl border border-slate-200 bg-white p-4 md:p-5">
            <label className="mb-1 block text-[14px] font-normal text-ink" htmlFor="appointment_notes">
              Notițe programare
            </label>
            <textarea
              aria-invalid={errors.appointment_notes !== undefined}
              className="input-base min-h-0 resize-y rounded-xl px-3 py-2 text-[14px]"
              id="appointment_notes"
              placeholder="Detalii utile pentru echipa"
              rows={3}
              {...register("appointment_notes", {
                setValueAs: (value: string) => (typeof value === "string" ? value : ""),
              })}
            />
            {errors.appointment_notes !== undefined ? (
              <p className="mt-2 text-sm font-medium text-danger">{errors.appointment_notes.message}</p>
            ) : null}
          </div>
        ) : null}

        {mutation.isError ? (
          <div className="order-6 rounded-3xl border border-danger/20 bg-orange-50 px-4 py-4 text-danger">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 flex-none" />
              <div>
                <p className="font-medium">Nu am putut salva programarea</p>
                <p className="mt-1 text-sm text-danger/90">{getAppointmentMutationErrorMessage(mutation.error)}</p>
              </div>
            </div>
          </div>
        ) : null}

        {!isEditMode || activeTab === "sms" ? (
          <div className="order-7">
            <SmsPatientCard
              defaultTemplateKey="confirmation"
              onSend={async (payload) => {
                const response = await sendClinicSettingsTestSms({
                  phone_number: payload.phone_number,
                  message: payload.message,
                  patient_id: payload.patient_id,
                  appointment_id: isEditMode ? (appointmentQuery.data?.appointment_id ?? undefined) : undefined,
                  template_key: payload.type,
                });

                const historyItem = {
                  id: response.history_id,
                  patient_id: response.patient_id ?? payload.patient_id,
                  appointment_id: response.appointment_id,
                  type: payload.type,
                  doctor_name: smsDoctorName,
                  phone_number: response.phone_number,
                  message: response.message,
                  sent_at: response.sent_at,
                  status: response.status,
                  provider_response: response.provider_response ?? null,
                };

                showToast({
                  variant:
                    historyItem.status === "sent" ? "success" : historyItem.status === "failed" ? "error" : "loading",
                  title:
                    historyItem.status === "sent"
                      ? "SMS pacient pregătit și trimis"
                      : historyItem.status === "failed"
                        ? "SMS pacient eșuat"
                        : "SMS pacient în așteptare",
                  description:
                    historyItem.status === "sent"
                      ? "Mesajul a fost trimis pacientului."
                      : historyItem.status === "failed"
                        ? "Mesajul nu a putut fi trimis. Verifică numărul pacientului."
                        : "Mesajul este în așteptare.",
                });

                return historyItem;
              }}
              patientId={smsPatientId}
              phoneNumber={smsPhoneNumber}
              previewContext={smsContext}
              subtitle="Cardul folosește datele reale deja încărcate din programare și trimite mesajul prin gateway-ul SMS configurat."
              templates={smsTemplates}
              title="SMS pacient"
            />
          </div>
        ) : null}

        {!isEditMode || activeTab === "patient" || activeTab === "appointment" || activeTab === "referral" ? (
          <div className="sticky bottom-2 z-20 order-8 flex flex-col gap-3 rounded-2xl border border-[#E3E5DE] bg-[#FFFFFF] px-3 py-2.5 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <CalendarPlus className="h-4 w-4 text-primary" />
              {isEditMode
                ? "Salvează datele programării. Serviciile, rezultatele și încasarea se salvează din taburile lor."
                : "După salvare revii automat la lista reală de programări."}
            </div>

            <div className="flex items-center gap-2">
              {isEditMode ? (
                <button
                  className="button-secondary gap-2"
                  disabled={callMutation.isPending}
                  onClick={() => callMutation.mutate()}
                  type="button"
                >
                  {callMutation.isPending ? "Se apelează..." : "Sună pacientul"}
                  <PhoneCall className="h-5 w-5" />
                </button>
              ) : null}

              <button
                className="button-primary gap-2"
                disabled={!canSubmit || mutation.isPending || isSubmitting}
                type="submit"
              >
                {mutation.isPending ? "Salvăm..." : isEditMode ? "Salvează modificările" : "Adaugă programarea"}
                <Save className="h-5 w-5" />
              </button>
            </div>
          </div>
        ) : null}
      </form>
    </section>
  );
};
