import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import {
  AlertCircle,
  CalendarCheck2,
  ClipboardPlus,
  FileArchive,
  LoaderCircle,
  MessageSquareMore,
  RefreshCcw,
  UserRound,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router-dom";
import { confirmFormSave } from "../../shared/utils/confirm-actions";
import { useToast } from "../../shared/ui/toast-provider";
import type { ApiErrorResponse } from "../../shared/types/api";
import { buildSmsContextForAppointment, getPersistedSmsTemplates } from "../settings/sms-gateway.local";
import type { SmsHistoryItem, SmsTemplateKey } from "../settings/sms-gateway.types";
import {
  getClinicSettings,
  listClinicSettingsSmsHistory,
  sendClinicSettingsTestSms,
} from "../clinic-settings/clinic-settings.api";
import { listAllAppointments } from "../appointments/appointments.api";
import type { AppointmentListItem } from "../appointments/appointments.types";
import { getDoctorSchedules } from "../doctor-schedules/doctor-schedules.api";
import type { DoctorScheduleDay } from "../doctor-schedules/doctor-schedules.types";
// MED-SCHED-REC-001 / MED-SCHED-NWD-001 / MED-SCHED-OFF-001: recurenta programului,
// zilele nelucratoare ale clinicii si zilele libere ale medicului.
import { scheduleOccursOn } from "../doctor-schedules/schedule-occurrence";
import { buildNonWorkingCalendar, getNonWorkingDays } from "../doctor-schedules/non-working-days.api";
import { getDoctorDaysOff } from "../doctor-schedules/doctor-days-off.api";
import { listDoctors, listSpecializationOptions } from "../doctors/doctors.api";
import type { DoctorListItem, SpecializationOption } from "../doctors/doctors.types";
import { PatientEditDrawer } from "./components/PatientEditDrawer";
import { PatientHeader } from "./components/PatientHeader";
import { PatientInfoCard } from "./components/PatientInfoCard";
import { QuickActionsCard } from "./components/QuickActionsCard";
import { PatientVisitServicesCard } from "./components/PatientVisitServicesCard";
import { SmsDrawer } from "./components/SmsDrawer";
import { TabsSection } from "./components/TabsSection";
import { TimelineCard } from "./components/TimelineCard";
import {
  buildConsultationRows,
  buildTimelineItems,
  extractObservationTags,
  formatAgeCity,
  formatPatientInitials,
} from "./components/patient-command.helpers";
import { createPatient, getPatientById, updatePatient } from "./patients.api";
import {
  calculateAgeLabelFromIsoDate,
  formatPatientBirthDate,
  normalizePatientCnpInput,
  previewPatientDemographicsFromCnp,
} from "./patient-demographics";
import { patientFormSchema, type PatientFormValues } from "./patients.schema";

type PatientBottomTab = "patient" | "consultations" | "services" | "reschedules" | "sms" | "documents";
type ResultSubTab = "symptoms" | "diagnosis" | "treatment" | "follow-up";
type AvailabilityInterval = "all" | "morning" | "afternoon";

/** Taburile paginii de pacient: datele personale sunt primul lucru vizibil. */
const patientTabs = [
  { key: "patient", label: "Date pacient", icon: UserRound },
  { key: "consultations", label: "Consultații & Rezultate", icon: CalendarCheck2 },
  { key: "services", label: "Servicii & plată", icon: ClipboardPlus },
  { key: "reschedules", label: "Reprogramări", icon: RefreshCcw },
  { key: "sms", label: "SMS & Notificări", icon: MessageSquareMore },
  { key: "documents", label: "Documente", icon: FileArchive },
] as const;

const defaultValues: PatientFormValues = {
  patient_display_name: "",
  cnp: "",
  city: "",
  phone_number: "",
  email: null,
  blood_type: null,
  allergies: null,
  chronic_conditions: null,
  current_medication: null,
  notes: null,
  is_active: true,
};

const mapApiErrorToForm = (
  error: AxiosError<ApiErrorResponse>,
  setError: ReturnType<typeof useForm<PatientFormValues>>["setError"],
): void => {
  const fieldErrors = error.response?.data.field_errors ?? [];

  fieldErrors.forEach((fieldError) => {
    if (
      fieldError.field === "patient_display_name" ||
      fieldError.field === "cnp" ||
      fieldError.field === "city" ||
      fieldError.field === "phone_number" ||
      fieldError.field === "email" ||
      fieldError.field === "blood_type" ||
      fieldError.field === "allergies" ||
      fieldError.field === "chronic_conditions" ||
      fieldError.field === "current_medication" ||
      fieldError.field === "notes" ||
      fieldError.field === "is_active"
    ) {
      setError(fieldError.field, {
        type: "server",
        message: fieldError.message,
      });
    }
  });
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
): Array<{ end: string; label: string; start: string }> => {
  const slots: Array<{ end: string; label: string; start: string }> = [];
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
  slot: { end: string; start: string },
  appointment: Pick<AppointmentListItem, "appointment_status" | "end_date_time" | "start_date_time">,
): boolean => {
  if (appointment.appointment_status === "Anulată") {
    return false;
  }

  const slotStart = new Date(slot.start).getTime();
  const slotEnd = new Date(slot.end).getTime();
  const appointmentStart = new Date(appointment.start_date_time).getTime();
  const appointmentEnd = new Date(appointment.end_date_time).getTime();

  return slotStart < appointmentEnd && slotEnd > appointmentStart;
};

const formatDayLabel = (date: Date): string => {
  return new Intl.DateTimeFormat("ro-RO", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  })
    .format(date)
    .replace(/\./g, "");
};

const filterSlotByInterval = (slotLabel: string, interval: AvailabilityInterval): boolean => {
  if (interval === "all") {
    return true;
  }

  const [hours] = slotLabel.split(":").map(Number);

  if (interval === "morning") {
    return hours < 12;
  }

  return hours >= 12;
};

export const PatientsFormPage = (): JSX.Element => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast, updateToast } = useToast();
  const params = useParams();
  const patientId = params.patient_id === undefined ? null : Number(params.patient_id);
  const isEditMode = patientId !== null;

  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setError,
    setValue,
    watch,
  } = useForm<PatientFormValues>({
    resolver: zodResolver(patientFormSchema),
    defaultValues,
  });
  const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(!isEditMode);
  const [isSmsDrawerOpen, setIsSmsDrawerOpen] = useState(false);
  const [isObservationsCollapsed, setIsObservationsCollapsed] = useState(true);
  const [activeTab, setActiveTab] = useState<PatientBottomTab>("patient");
  const [activeResultSubTab, setActiveResultSubTab] = useState<ResultSubTab>("symptoms");
  const [resultDrafts, setResultDrafts] = useState<Record<ResultSubTab, string>>({
    symptoms: "",
    diagnosis: "",
    treatment: "",
    "follow-up": "",
  });
  const [selectedAvailabilitySlot, setSelectedAvailabilitySlot] = useState<{ end: string; start: string } | null>(null);
  const [selectedSpecializationId, setSelectedSpecializationId] = useState<number | null>(null);
  const [selectedDoctorId, setSelectedDoctorId] = useState<number | null>(null);
  const [availabilityInterval, setAvailabilityInterval] = useState<AvailabilityInterval>("all");
  const [availabilityViewMode, setAvailabilityViewMode] = useState<"week" | "month">("week");
  const [availabilityPeriodIndex, setAvailabilityPeriodIndex] = useState(0);

  const watchedCnp = watch("cnp");
  const watchedIsActive = watch("is_active");
  const watchedPatientDisplayName = watch("patient_display_name");
  const watchedPhoneNumber = watch("phone_number");
  const watchedEmail = watch("email");
  const watchedCity = watch("city");
  const watchedBloodType = watch("blood_type");
  const watchedAllergies = watch("allergies");
  const watchedChronicConditions = watch("chronic_conditions");
  const watchedCurrentMedication = watch("current_medication");
  const watchedNotes = watch("notes");

  const patientQuery = useQuery({
    queryKey: ["patient", patientId],
    queryFn: async () => getPatientById(patientId as number),
    enabled: isEditMode && Number.isInteger(patientId) && (patientId as number) > 0,
  });

  const appointmentsQuery = useQuery({
    queryKey: ["patient", patientId, "appointments"],
    queryFn: async () =>
      listAllAppointments({
        patient_id: patientId as number,
        sort_by: "start_date_time",
        sort_direction: "desc",
      }),
    enabled: isEditMode && Number.isInteger(patientId) && (patientId as number) > 0,
  });

  const doctorsQuery = useQuery({
    queryKey: ["patient-command-doctors"],
    queryFn: async () =>
      listDoctors({
        page: 1,
        page_size: 100,
        sort_by: "doctor_id",
        sort_direction: "asc",
      }),
  });

  const specializationsQuery = useQuery({
    queryKey: ["patient-command-specializations"],
    queryFn: listSpecializationOptions,
  });

  const doctorSchedulesQuery = useQuery({
    queryKey: ["doctor-schedules", selectedDoctorId],
    queryFn: async () => getDoctorSchedules(selectedDoctorId as number),
    enabled: typeof selectedDoctorId === "number" && selectedDoctorId > 0,
  });

  // MED-SCHED-NWD-001 / MED-SCHED-OFF-001: zilele inchise ale clinicii si zilele libere ale medicului.
  const availabilityWindow = useMemo(() => {
    const today = getStartOfDay(new Date());
    const dayCount = availabilityViewMode === "week" ? 7 : 30;
    const start = addDays(today, availabilityPeriodIndex * dayCount);
    const end = addDays(start, dayCount - 1);

    return { from: toDateValue(start), to: toDateValue(end) };
  }, [availabilityPeriodIndex, availabilityViewMode]);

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
    enabled: typeof selectedDoctorId === "number" && selectedDoctorId > 0,
  });
  const doctorDaysOffSet = useMemo(
    () => new Set((doctorDaysOffQuery.data?.days ?? []).map((zi) => zi.day_date)),
    [doctorDaysOffQuery.data],
  );

  const doctorAppointmentsQuery = useQuery({
    queryKey: ["doctor", selectedDoctorId, "appointments-availability"],
    queryFn: async () =>
      listAllAppointments({
        doctor_id: selectedDoctorId as number,
        sort_by: "start_date_time",
        sort_direction: "asc",
      }),
    enabled: typeof selectedDoctorId === "number" && selectedDoctorId > 0,
  });

  const clinicSettingsQuery = useQuery({
    queryKey: ["clinic-settings", "patient-command"],
    queryFn: getClinicSettings,
  });

  const patientSmsHistoryQuery = useQuery({
    queryKey: ["patient", patientId, "sms-history"],
    queryFn: async () => listClinicSettingsSmsHistory(patientId as number),
    enabled: isEditMode && Number.isInteger(patientId) && (patientId as number) > 0,
  });

  const derivedDemographics = useMemo(() => previewPatientDemographicsFromCnp(watchedCnp ?? ""), [watchedCnp]);
  const derivedBirthDate = derivedDemographics?.birthDateIso ?? patientQuery.data?.birth_date ?? null;
  const derivedBirthDateDisplay =
    derivedDemographics?.birthDateDisplay ?? formatPatientBirthDate(patientQuery.data?.birth_date ?? null);
  const derivedSex = derivedDemographics?.sex ?? patientQuery.data?.sex ?? "";
  const ageLabel = useMemo(() => calculateAgeLabelFromIsoDate(derivedBirthDate), [derivedBirthDate]);
  const statusLabel = watchedIsActive ? "Activ" : "Inactiv";

  const doctors = doctorsQuery.data?.items ?? [];
  const specializations = specializationsQuery.data ?? [];
  const patientAppointments = appointmentsQuery.data ?? [];
  const latestAppointment = patientAppointments[0] ?? null;
  const latestAppointmentDateLabel =
    latestAppointment === null
      ? null
      : new Intl.DateTimeFormat("ro-RO", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date(latestAppointment.start_date_time));
  const patientSmsHistory = useMemo<SmsHistoryItem[]>(() => {
    return (patientSmsHistoryQuery.data ?? []).map((item) => ({
      id: item.id,
      patient_id: item.patient_id ?? patientId ?? 0,
      appointment_id: item.appointment_id,
      type: item.type as SmsHistoryItem["type"],
      doctor_name: item.doctor_name,
      specialization_name: item.specialization_name,
      phone_number: item.phone_number,
      message: item.message,
      sent_at: item.sent_at,
      status: item.status,
      provider_response: item.provider_response ?? null,
    }));
  }, [patientId, patientSmsHistoryQuery.data]);

  const specializationByDoctorId = useMemo(() => {
    return new Map<number, string>(doctors.map((doctor) => [doctor.doctor_id, doctor.specialization_display_name]));
  }, [doctors]);

  const selectedDoctor = useMemo(() => {
    return doctors.find((doctor) => doctor.doctor_id === selectedDoctorId) ?? null;
  }, [doctors, selectedDoctorId]);

  const filteredDoctors = useMemo(() => {
    return doctors.filter((doctor) => {
      if (!doctor.is_active) {
        return false;
      }

      if (selectedSpecializationId === null) {
        return true;
      }

      return doctor.specialization_id === selectedSpecializationId;
    });
  }, [doctors, selectedSpecializationId]);

  const smsTemplates = useMemo(() => getPersistedSmsTemplates(clinicSettingsQuery.data), [clinicSettingsQuery.data]);
  const patientSmsContext = useMemo(
    () =>
      buildSmsContextForAppointment({
        appointmentId: latestAppointment?.appointment_id ?? null,
        patientName:
          patientQuery.data?.patient_display_name ??
          (watchedPatientDisplayName?.trim() === "" ? null : (watchedPatientDisplayName ?? null)),
        doctorName: latestAppointment?.doctor_display_name ?? null,
        specialization:
          latestAppointment === null ? null : (specializationByDoctorId.get(latestAppointment.doctor_id) ?? null),
        appointmentStart: latestAppointment?.start_date_time ?? null,
        clinicName: null,
        actionBasePath: clinicSettingsQuery.data?.sms_patient_action_base_path ?? null,
      }),
    [
      clinicSettingsQuery.data?.sms_patient_action_base_path,
      latestAppointment,
      patientQuery.data?.patient_display_name,
      specializationByDoctorId,
      watchedPatientDisplayName,
    ],
  );

  const timelineItems = useMemo(() => {
    if (patientQuery.data === undefined) {
      return [];
    }

    return buildTimelineItems(patientQuery.data, patientAppointments, patientSmsHistory, specializationByDoctorId);
  }, [patientAppointments, patientQuery.data, patientSmsHistory, specializationByDoctorId]);

  const consultationRows = useMemo(
    () => buildConsultationRows(patientAppointments, specializationByDoctorId),
    [patientAppointments, specializationByDoctorId],
  );
  const observationTags = useMemo(
    () => extractObservationTags(watchedNotes ?? patientQuery.data?.notes ?? null),
    [patientQuery.data?.notes, watchedNotes],
  );
  const patientDisplayName = patientQuery.data?.patient_display_name ?? watchedPatientDisplayName ?? "Pacient nou";
  const patientPhoneNumber = patientQuery.data?.phone_number ?? watchedPhoneNumber ?? "Număr lipsă";
  const patientEmail = patientQuery.data?.email ?? watchedEmail ?? null;
  const patientCity = patientQuery.data?.city ?? watchedCity ?? null;
  const patientInitials = formatPatientInitials(patientDisplayName);
  const patientAgeCity = formatAgeCity(ageLabel, patientCity);
  const documents: Array<{ date: string; fileName: string; sizeLabel: string }> = [];

  useEffect(() => {
    if (patientQuery.data !== undefined) {
      reset({
        patient_display_name: patientQuery.data.patient_display_name,
        cnp: patientQuery.data.cnp ?? "",
        city: patientQuery.data.city ?? "",
        phone_number: patientQuery.data.phone_number,
        email: patientQuery.data.email,
        blood_type: patientQuery.data.blood_type,
        allergies: patientQuery.data.allergies,
        chronic_conditions: patientQuery.data.chronic_conditions,
        current_medication: patientQuery.data.current_medication,
        notes: patientQuery.data.notes,
        is_active: patientQuery.data.is_active,
      });
      setIsObservationsCollapsed((patientQuery.data.notes ?? "").trim() === "");
    }
  }, [patientQuery.data, reset]);

  useEffect(() => {
    if (latestAppointment === null) {
      return;
    }

    setSelectedDoctorId((currentValue) => currentValue ?? latestAppointment.doctor_id);
    const currentDoctor = doctors.find((doctor) => doctor.doctor_id === latestAppointment.doctor_id);
    setSelectedSpecializationId((currentValue) => currentValue ?? currentDoctor?.specialization_id ?? null);
  }, [doctors, latestAppointment]);

  useEffect(() => {
    if (filteredDoctors.length === 0) {
      setSelectedDoctorId(null);
      return;
    }

    const doctorStillVisible =
      selectedDoctorId !== null && filteredDoctors.some((doctor) => doctor.doctor_id === selectedDoctorId);

    if (!doctorStillVisible) {
      setSelectedDoctorId(filteredDoctors[0].doctor_id);
    }
  }, [filteredDoctors, selectedDoctorId]);

  const mutation = useMutation({
    mutationFn: async (values: PatientFormValues) => {
      if (isEditMode) {
        return updatePatient(patientId as number, values);
      }

      return createPatient(values);
    },
    onMutate: () => {
      const toastId = showToast({
        variant: "loading",
        title: isEditMode ? "Salvăm modificările pacientului" : "Adăugăm pacientul",
        description: "Trimitem datele către endpointul real al backend-ului.",
      });

      return { toastId };
    },
    onSuccess: async (_data, _variables, context) => {
      await queryClient.invalidateQueries({ queryKey: ["patients"] });
      await queryClient.invalidateQueries({ queryKey: ["patient", patientId] });
      if (context?.toastId !== undefined) {
        updateToast(context.toastId, {
          variant: "success",
          title: isEditMode ? "Pacient actualizat" : "Pacient adăugat",
          description: "Profilul pacientului a fost actualizat din API.",
        });
      }

      if (isEditMode) {
        setIsEditDrawerOpen(false);
        return;
      }

      navigate("/pacienti", { replace: true });
    },
    onError: (error: AxiosError<ApiErrorResponse>, _variables, context) => {
      if (context?.toastId !== undefined) {
        updateToast(context.toastId, {
          variant: "error",
          title: "Nu am putut salva pacientul",
          description: error.response?.data.message ?? "Verifică datele introduse și încearcă din nou.",
        });
      }

      mapApiErrorToForm(error, setError);
    },
  });

  const submitPatientForm = handleSubmit((values) => {
    if (!confirmFormSave("pacient", isEditMode)) {
      return;
    }

    mutation.mutate(values);
  });

  const scrollToTabs = (): void => {
    document.getElementById("patient-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleQuickAppointment = (): void => {
    if (patientId === null || patientId <= 0) {
      setIsEditDrawerOpen(true);
      return;
    }

    navigate(`/programari/nou_1?patient_id=${patientId}`);
  };

  const handleReschedule = (): void => {
    setActiveTab("reschedules");
    scrollToTabs();
  };

  const handleEmail = (): void => {
    if (patientEmail === null || patientEmail.trim() === "") {
      return;
    }

    window.location.href = `mailto:${patientEmail}`;
  };

  const handleFollowUp = (): void => {
    setActiveTab("consultations");
    setActiveResultSubTab("follow-up");
    scrollToTabs();
  };

  const handleAddNote = (): void => {
    setIsEditDrawerOpen(true);
    setIsObservationsCollapsed(false);
  };

  const handleSendSms = async (payload: {
    message: string;
    patient_id: number;
    phone_number: string;
    type: SmsTemplateKey;
  }): Promise<SmsHistoryItem> => {
    const response = await sendClinicSettingsTestSms({
      phone_number: payload.phone_number,
      message: payload.message,
      patient_id: payload.patient_id,
      appointment_id: latestAppointment?.appointment_id ?? undefined,
      template_key: payload.type,
    });

    await queryClient.invalidateQueries({ queryKey: ["patient", patientId, "sms-history"] });

    const historyItem = {
      id: response.history_id,
      patient_id: response.patient_id ?? payload.patient_id,
      appointment_id: response.appointment_id,
      type: response.template_key as SmsHistoryItem["type"],
      doctor_name: response.doctor_name,
      specialization_name: response.specialization_name,
      phone_number: response.phone_number,
      message: response.message,
      sent_at: response.sent_at,
      status: response.status,
      provider_response: response.provider_response ?? null,
    };

    showToast({
      variant: historyItem.status === "sent" ? "success" : historyItem.status === "failed" ? "error" : "loading",
      title:
        historyItem.status === "sent"
          ? "SMS pacient trimis"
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
  };

  const handleRetrySms = async (historyId: string): Promise<void> => {
    const historyItem = patientSmsHistory.find((item) => item.id === historyId);

    if (historyItem === undefined) {
      return;
    }

    const result = await sendClinicSettingsTestSms({
      phone_number: historyItem.phone_number,
      message: historyItem.message,
      patient_id: historyItem.patient_id,
      appointment_id: historyItem.appointment_id ?? latestAppointment?.appointment_id ?? undefined,
      template_key: historyItem.type,
    });

    await queryClient.invalidateQueries({ queryKey: ["patient", patientId, "sms-history"] });

    showToast({
      variant: result.status === "sent" ? "success" : result.status === "failed" ? "error" : "loading",
      title:
        result.status === "sent"
          ? "SMS retrimis"
          : result.status === "failed"
            ? "Retrimiterea a eșuat"
            : "SMS retrimis și rămas în așteptare",
      description:
        result.status === "sent"
          ? "Mesajul a fost trimis din nou pacientului."
          : result.status === "failed"
            ? "Mesajul nu a putut fi trimis. Verifică numărul pacientului."
            : "Mesajul este în așteptare.",
    });
  };

  const availabilityDays = useMemo(() => {
    const schedules = doctorSchedulesQuery.data?.schedules ?? [];
    const doctorAppointments = doctorAppointmentsQuery.data ?? [];
    const today = getStartOfDay(new Date());
    const dayCount = availabilityViewMode === "week" ? 7 : 30;
    const startOffset = availabilityPeriodIndex * dayCount;

    return Array.from({ length: dayCount }, (_, index) => {
      const date = addDays(today, startOffset + index);
      const dateValue = toDateValue(date);
      const weekday = getScheduleWeekdayFromLocalDate(dateValue);
      // MED-SCHED-REC-001: programul se ia in calcul doar daca chiar are loc in ziua respectiva.
      const schedule =
        schedules.find(
          (scheduleDay) =>
            scheduleDay.weekday === weekday && scheduleDay.is_active && scheduleOccursOn(scheduleDay, dateValue),
        ) ?? null;
      // MED-SCHED-NWD-001 / MED-SCHED-OFF-001: ziua inchisa sau ziua libera nu are ore.
      const ziInchisa =
        nonWorkingCalendar.isClosed(dateValue, schedule?.location_id ?? null) || doctorDaysOffSet.has(dateValue);
      const slots =
        schedule === null || ziInchisa
          ? []
          : buildQuickSlots(dateValue, schedule)
              .filter((slot) => filterSlotByInterval(slot.label, availabilityInterval))
              .map((slot) => {
                const hasConflict = doctorAppointments.some((appointment) =>
                  intersectsWithAppointment(slot, appointment),
                );
                const isPast = new Date(`${slot.start}:00`).getTime() <= Date.now();
                const isSelected = selectedAvailabilitySlot?.start === slot.start;

                return {
                  ...slot,
                  state: isSelected
                    ? ("selected" as const)
                    : hasConflict || isPast
                      ? ("unavailable" as const)
                      : ("available" as const),
                };
              });

      return {
        dateValue,
        dateLabel: formatDayLabel(date),
        // MED-UX-WIZ-011: starea zilei, ca cardul sa arate „N libere” / „ocupat” / „fără program” / „zi liberă”.
        state: doctorDaysOffSet.has(dateValue)
          ? ("day_off" as const)
          : nonWorkingCalendar.isClosed(dateValue, schedule?.location_id ?? null)
            ? ("closed" as const)
            : schedule === null
              ? ("no_schedule" as const)
              : slots.some((slot) => slot.state === "available" || slot.state === "selected")
                ? ("free" as const)
                : ("booked" as const),
        slots,
      };
    });
  }, [
    availabilityInterval,
    availabilityPeriodIndex,
    availabilityViewMode,
    doctorAppointmentsQuery.data,
    doctorDaysOffSet,
    doctorSchedulesQuery.data?.schedules,
    nonWorkingCalendar,
    selectedAvailabilitySlot,
  ]);

  const availabilityPeriodLabel = useMemo(() => {
    const firstDay = availabilityDays[0];
    const lastDay = availabilityDays[availabilityDays.length - 1];

    if (firstDay === undefined || lastDay === undefined) {
      return "";
    }

    return `${firstDay.dateLabel} – ${lastDay.dateLabel}`;
  }, [availabilityDays]);

  const handleSelectFirstAvailable = (): void => {
    const firstSlot = availabilityDays.flatMap((day) => day.slots).find((slot) => slot.state === "available");

    if (firstSlot === undefined) {
      return;
    }

    setSelectedAvailabilitySlot({ start: firstSlot.start, end: firstSlot.end });
  };

  const handleOpenSelectedSlot = (): void => {
    if (patientId === null || patientId <= 0 || selectedDoctorId === null || selectedAvailabilitySlot === null) {
      return;
    }

    const searchParams = new URLSearchParams({
      patient_id: String(patientId),
      doctor_id: String(selectedDoctorId),
      start: selectedAvailabilitySlot.start,
      end: selectedAvailabilitySlot.end,
    });

    navigate(`/programari/nou_1?${searchParams.toString()}`);
  };

  const reprogramControls = (
    <div className="grid grid-cols-1 gap-4 rounded-[18px] border border-slate-200 bg-slate-50 p-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_280px]">
      <div>
        <p className="text-[14px] font-normal uppercase tracking-[0.14em] text-slate-400">1. Specializare</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {specializations.map((specialization: SpecializationOption) => (
            <button
              className={`rounded-full px-4 py-2 text-sm font-medium transition ${selectedSpecializationId === specialization.specialization_id ? "bg-emerald-600 text-white" : "bg-white text-slate-600 hover:bg-slate-100"}`}
              key={specialization.specialization_id}
              onClick={() => setSelectedSpecializationId(specialization.specialization_id)}
              type="button"
            >
              {specialization.specialization_display_name}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="text-[14px] font-normal uppercase tracking-[0.14em] text-slate-400">2. Medic & interval</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {filteredDoctors.map((doctor: DoctorListItem) => (
            <button
              className={`rounded-full px-4 py-2 text-sm font-medium transition ${selectedDoctorId === doctor.doctor_id ? "bg-slate-900 text-white" : "bg-white text-slate-600 hover:bg-slate-100"}`}
              key={doctor.doctor_id}
              onClick={() => setSelectedDoctorId(doctor.doctor_id)}
              type="button"
            >
              {doctor.doctor_display_name}
            </button>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          {(
            [
              { key: "all", label: "Toată ziua" },
              { key: "morning", label: "Dimineață" },
              { key: "afternoon", label: "După-amiază" },
            ] as const
          ).map((interval) => (
            <button
              className={`rounded-full px-3 py-1.5 text-[14px] font-normal transition ${availabilityInterval === interval.key ? "bg-white text-ink" : "text-slate-500 hover:bg-white/70"}`}
              key={interval.key}
              onClick={() => setAvailabilityInterval(interval.key)}
              type="button"
            >
              {interval.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-[16px] border border-slate-200 bg-white p-4">
        <p className="text-[14px] font-normal uppercase tracking-[0.14em] text-slate-400">3. Slot ales</p>
        <p className="mt-3 text-sm font-medium text-ink">
          {selectedAvailabilitySlot === null
            ? "Alege un slot din grila de disponibilitate"
            : `${selectedDoctor?.doctor_display_name ?? "Medic"} · ${selectedAvailabilitySlot.start.replace("T", "")}`}
        </p>
        <button
          className="button-primary mt-4 w-full gap-2"
          disabled={selectedAvailabilitySlot === null || selectedDoctorId === null}
          onClick={handleOpenSelectedSlot}
          type="button"
        >
          Deschide programarea selectată
        </button>
      </div>
    </div>
  );

  if (isEditMode && (!Number.isInteger(patientId) || (patientId as number) <= 0)) {
    return (
      <section className="panel p-6 md:p-8">
        <span className="badge-soft">Pacienți</span>
        <h2 className="mt-4">ID-ul pacientului nu este valid</h2>
        <p className="mt-3">Deschide din nou lista de pacienți și selectează un pacient cu patient_id numeric valid.</p>
        <Link className="button-secondary mt-6 w-full md:w-auto" to="/pacienti">
          Înapoi la listă
        </Link>
      </section>
    );
  }

  if (isEditMode && patientQuery.isLoading) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-center gap-3 text-primary">
          <LoaderCircle className="h-5 w-5 animate-spin" />
          <span className="font-medium">Încărcăm Command Center-ul pacientului</span>
        </div>
        <p className="mt-3">Preluăm datele reale din API și construim contextul clinic al pacientului.</p>
      </section>
    );
  }

  if (isEditMode && patientQuery.isError) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-start gap-3 text-danger">
          <AlertCircle className="mt-0.5 h-5 w-5" />
          <div>
            <h2>Nu am putut încărca pacientul</h2>
            <p className="mt-3">Verifică dacă patient_id există în clinică și încearcă din nou.</p>
          </div>
        </div>
        <div className="mt-6 flex flex-col gap-3 md:flex-row">
          <button className="button-primary" onClick={() => void patientQuery.refetch()} type="button">
            Reîncearcă
          </button>
          <Link className="button-secondary" to="/pacienti">
            Înapoi la listă
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-5 pb-8">
      <PatientHeader
        ageCity={patientAgeCity}
        hideActionsOnDesktop={activeTab === "patient"}
        initials={patientInitials}
        isActive={watchedIsActive}
        name={patientDisplayName}
        onOpenSms={() => setIsSmsDrawerOpen(true)}
        onQuickAppointment={handleQuickAppointment}
        onReschedule={handleReschedule}
        phoneNumber={patientPhoneNumber}
      />

      {/* Bara de taburi: primul rand dupa antet, lipita la scroll. */}
      <nav
        aria-label="Secțiunile pacientului"
        className="panel sticky top-2 z-20 flex flex-wrap items-center gap-2 px-3 py-2"
        id="patient-tabs"
      >
        {/* MED-UX-066: pe mobil taburile stau cate 3 pe rind (2 rinduri, fara derulare orizontala);
                    pe desktop revin pe un singur rind. */}
        <div className="grid grid-cols-3 gap-1.5 lg:flex lg:flex-1 lg:flex-wrap">
          {patientTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;

            return (
              <button
                aria-current={isActive ? "page" : undefined}
                className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-center text-[14px] font-normal leading-[1.15] transition lg:min-h-0 lg:flex-row lg:gap-1.5 lg:px-3 lg:py-2 lg:text-[14px] ${
                  isActive ? "bg-primary text-white" : "bg-[#F7F8F4] text-[#33454C] hover:bg-[#EFF2EA]"
                }`}
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                type="button"
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="line-clamp-2 lg:line-clamp-none">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {activeTab === "patient" ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,0.95fr)]">
          {/* MED-UX-002: pe mobil ordinea se schimba - intai activitatea (ce s-a intamplat / ce
 urmeaza), apoi fisa completa. Inainte fisa (1055px) impingea activitatea sub 2 ecrane. */}
          <div className="order-2 space-y-4 lg:order-1">
            <PatientInfoCard
              allergies={patientQuery.data?.allergies ?? watchedAllergies ?? null}
              birthDate={derivedBirthDateDisplay}
              bloodType={patientQuery.data?.blood_type ?? watchedBloodType ?? null}
              city={patientCity}
              cnp={patientQuery.data?.cnp ?? watchedCnp ?? null}
              chronicConditions={patientQuery.data?.chronic_conditions ?? watchedChronicConditions ?? null}
              email={patientEmail}
              name={patientDisplayName}
              notes={watchedNotes ?? patientQuery.data?.notes ?? null}
              onEdit={() => setIsEditDrawerOpen(true)}
              currentMedication={patientQuery.data?.current_medication ?? watchedCurrentMedication ?? null}
              phoneNumber={patientPhoneNumber}
              sex={derivedSex}
              statusLabel={statusLabel}
              tags={observationTags}
            />
          </div>

          <div className="order-1 space-y-4 lg:order-2">
            {/* MED-UX-002: pe mobil antetul are deja acțiunile principale (Programare rapidă, SMS,
 Reprogramează), deci cardul „Acțiuni rapide” era dublura lui (428px). Il pastram
 doar pe desktop, unde antetul e compact. */}
            <div className="hidden lg:block">
              <QuickActionsCard
                disableEmail={patientEmail === null || patientEmail.trim() === ""}
                onAddNote={handleAddNote}
                onEmail={handleEmail}
                onFollowUp={handleFollowUp}
                onQuickAppointment={handleQuickAppointment}
                onReschedule={handleReschedule}
                onSms={() => setIsSmsDrawerOpen(true)}
              />
            </div>

            <TimelineCard items={timelineItems} />
          </div>
        </div>
      ) : (
        <TabsSection
          activeResultSubTab={activeResultSubTab}
          activeTab={activeTab}
          availabilityPeriodLabel={availabilityPeriodLabel}
          availabilityViewMode={availabilityViewMode}
          consultationRows={consultationRows}
          documents={documents}
          onResultSubTabChange={setActiveResultSubTab}
          onRetrySms={handleRetrySms}
          onSelectFirstAvailable={handleSelectFirstAvailable}
          onSelectReprogramSlot={setSelectedAvailabilitySlot}
          onShiftAvailabilityPeriod={(delta) =>
            setAvailabilityPeriodIndex((currentValue) => Math.max(0, currentValue + delta))
          }
          onToggleAvailabilityViewMode={() => {
            setAvailabilityViewMode((currentValue) => (currentValue === "week" ? "month" : "week"));
            setAvailabilityPeriodIndex(0);
          }}
          reprogramControls={reprogramControls}
          reprogramDays={availabilityDays}
          resultDrafts={resultDrafts}
          selectedAvailabilitySlot={selectedAvailabilitySlot}
          servicesContent={
            <PatientVisitServicesCard
              doctorName={latestAppointment?.doctor_display_name ?? null}
              initialDoctorId={latestAppointment?.doctor_id ?? null}
              initialSpecializationId={selectedDoctor?.specialization_id ?? null}
              initialSpecializationName={
                latestAppointment === null ? null : (specializationByDoctorId.get(latestAppointment.doctor_id) ?? null)
              }
              subtitle="Serviciile consultației, prețul final și totalul de încasat."
              title="Serviciile consultației"
              visitDateLabel={latestAppointmentDateLabel}
              visitStatus={latestAppointment?.appointment_status ?? null}
            />
          }
          smsHistory={patientSmsHistory}
          updateResultDraft={(tab, value) =>
            setResultDrafts((currentValue) => ({
              ...currentValue,
              [tab]: value,
            }))
          }
        />
      )}

      <PatientEditDrawer
        ageLabel={ageLabel}
        allergiesLength={(watchedAllergies ?? "").trim().length}
        bloodType={patientQuery.data?.blood_type ?? watchedBloodType ?? null}
        chronicConditionsLength={(watchedChronicConditions ?? "").trim().length}
        currentMedicationLength={(watchedCurrentMedication ?? "").trim().length}
        derivedBirthDateDisplay={derivedBirthDateDisplay}
        derivedSex={derivedSex}
        errors={errors as Record<string, { message?: string } | undefined>}
        isObservationsCollapsed={isObservationsCollapsed}
        isOpen={isEditDrawerOpen}
        isPending={mutation.isPending}
        isSubmitting={isSubmitting}
        mutationError={mutation.error ?? null}
        onClose={() => setIsEditDrawerOpen(false)}
        onSubmit={() => void submitPatientForm()}
        onToggleObservations={() => setIsObservationsCollapsed((currentValue) => !currentValue)}
        registerAllergies={register("allergies", {
          setValueAs: (value: string) => (typeof value === "string" ? value : ""),
        })}
        onBloodTypeChange={(value) => {
          setValue("blood_type", value, { shouldDirty: true, shouldValidate: true });
        }}
        registerChronicConditions={register("chronic_conditions", {
          setValueAs: (value: string) => (typeof value === "string" ? value : ""),
        })}
        registerCity={register("city")}
        registerCnp={register("cnp", {
          setValueAs: (value: string) => (typeof value === "string" ? normalizePatientCnpInput(value) : ""),
        })}
        registerCurrentMedication={register("current_medication", {
          setValueAs: (value: string) => (typeof value === "string" ? value : ""),
        })}
        registerEmail={register("email", {
          setValueAs: (value: string) => (typeof value === "string" ? value : ""),
        })}
        registerNotes={register("notes", {
          setValueAs: (value: string) => (typeof value === "string" ? value : ""),
        })}
        registerPatientDisplayName={register("patient_display_name")}
        registerPhoneNumber={register("phone_number")}
        setValue={(fieldName, value) =>
          setValue(fieldName, value, {
            shouldDirty: true,
            shouldValidate: true,
          })
        }
        statusLabel={statusLabel}
        watchedIsActive={watchedIsActive}
        watchedNotesLength={(watchedNotes ?? "").trim().length}
      />

      {isEditMode && patientId !== null && patientId > 0 ? (
        <SmsDrawer
          defaultTemplateKey="follow-up"
          isOpen={isSmsDrawerOpen}
          onClose={() => setIsSmsDrawerOpen(false)}
          onSend={handleSendSms}
          patientId={patientId}
          phoneNumber={patientPhoneNumber}
          previewContext={patientSmsContext}
          templates={smsTemplates}
        />
      ) : null}
    </section>
  );
};
