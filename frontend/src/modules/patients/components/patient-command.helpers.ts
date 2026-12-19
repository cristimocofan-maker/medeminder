import type { AppointmentListItem } from "../../appointments/appointments.types";
import type { PatientDetails } from "../patients.types";
import type { SmsHistoryItem } from "../../settings/sms-gateway.types";

export type ObservationTagKey = "important" | "treatment" | "preferences";

export interface TimelineItem {
  id: string;
  kind: "appointment" | "sms" | "note" | "reschedule";
  title: string;
  description: string;
  timestamp: string;
  status?: string;
}

export interface ConsultationRow {
  id: number;
  date: string;
  doctor: string;
  specialty: string | null;
  diagnosis: string | null;
  recommendation: string | null;
  nextStep: string | null;
  status: string;
}

export const formatPatientInitials = (name: string): string => {
  const tokens = name
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .slice(0, 2);

  return tokens.map((token) => token.charAt(0).toUpperCase()).join("") || "P";
};

export const formatShortCnp = (cnp: string | null): string => {
  if (cnp === null || cnp.trim() === "") {
    return "CNP lipsă";
  }

  if (cnp.length <= 6) {
    return cnp;
  }

  return `${cnp.slice(0, 3)}••••${cnp.slice(-2)}`;
};

export const formatAgeCity = (ageLabel: string, city: string | null): string => {
  if (city !== null && city.trim() !== "") {
    return `${ageLabel} · ${city}`;
  }

  return ageLabel;
};

export const extractObservationTags = (notes: string | null): ObservationTagKey[] => {
  const normalizedNotes = (notes ?? "").toLocaleLowerCase();
  const tags: ObservationTagKey[] = [];

  if (normalizedNotes.includes("important") || normalizedNotes.includes("urgent") || normalizedNotes.includes("aten")) {
    tags.push("important");
  }

  if (normalizedNotes.includes("tratament") || normalizedNotes.includes("medica")) {
    tags.push("treatment");
  }

  if (
    normalizedNotes.includes("prefer") ||
    normalizedNotes.includes("program") ||
    normalizedNotes.includes("contact")
  ) {
    tags.push("preferences");
  }

  return tags;
};

export const getObservationTagLabel = (tag: ObservationTagKey): string => {
  switch (tag) {
    case "important":
      return "Important";
    case "treatment":
      return "Tratament";
    case "preferences":
      return "Preferințe";
    default:
      return tag;
  }
};

export const buildTimelineItems = (
  patient: PatientDetails,
  appointments: AppointmentListItem[],
  smsHistory: SmsHistoryItem[],
  specializationByDoctorId: Map<number, string>,
): TimelineItem[] => {
  const appointmentItems: TimelineItem[] = appointments.map((appointment) => ({
    id: `appointment-${appointment.appointment_id}`,
    kind: appointment.appointment_status === "Cerere de reprogramare" ? "reschedule" : "appointment",
    title:
      appointment.appointment_status === "Cerere de reprogramare"
        ? "Cerere de reprogramare"
        : appointment.appointment_status,
    description: `${appointment.doctor_display_name}${specializationByDoctorId.get(appointment.doctor_id) ? ` · ${specializationByDoctorId.get(appointment.doctor_id)}` : ""}`,
    timestamp: appointment.start_date_time,
    status: appointment.confirmation_status,
  }));

  const smsItems: TimelineItem[] = smsHistory.map((item) => ({
    id: `sms-${item.id}`,
    kind: item.type === "reschedule" ? "reschedule" : "sms",
    title: `SMS ${item.type === "follow-up" ? "follow-up" : item.type}`,
    description: item.message,
    timestamp: item.sent_at,
    status: item.status,
  }));

  const noteItems: TimelineItem[] =
    patient.notes !== null && patient.notes.trim() !== ""
      ? [
          {
            id: `note-${patient.patient_id}`,
            kind: "note",
            title: "Observații pacient",
            description: patient.notes,
            timestamp: patient.updated_at,
          },
        ]
      : [];

  return [...appointmentItems, ...smsItems, ...noteItems].sort((leftItem, rightItem) => {
    return new Date(rightItem.timestamp).getTime() - new Date(leftItem.timestamp).getTime();
  });
};

export const buildConsultationRows = (
  appointments: AppointmentListItem[],
  specializationByDoctorId: Map<number, string>,
): ConsultationRow[] => {
  return appointments.map((appointment) => ({
    id: appointment.appointment_id,
    date: appointment.start_date_time,
    doctor: appointment.doctor_display_name,
    specialty: specializationByDoctorId.get(appointment.doctor_id) ?? null,
    diagnosis: null,
    recommendation: appointment.appointment_notes,
    nextStep:
      appointment.confirmation_status === "Răspuns REPROGRAMEAZĂ" ? "Necesită contact pentru reprogramare" : null,
    status: appointment.appointment_status,
  }));
};

export const formatDateTimeLabel = (value: string): string => {
  return new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
};
