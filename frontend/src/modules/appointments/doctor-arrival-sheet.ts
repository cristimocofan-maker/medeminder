import { buildDocumentHtml, escapeDocumentHtml } from "../../shared/documents/document-template";
import { getCurrentClinicProfile } from "../clinics/clinics.api";
import { getPatientById } from "../patients/patients.api";
import { calculateAgeLabelFromIsoDate } from "../patients/patient-demographics";
import { listAppointmentServices, markDoctorSheetPrinted } from "./appointments.api";
import type { AppointmentServiceItem } from "./appointments.api";
import type { AppointmentListItem } from "./appointments.types";

export interface DoctorArrivalSheetInput {
  appointment: AppointmentListItem;
  clinicProfile: {
    address?: string | null;
    display_name?: string | null;
    email?: string | null;
    legal_name?: string | null;
    phone?: string | null;
    registration_number?: string | null;
    website?: string | null;
  } | null;
  patient: {
    age_label?: string | null;
    birth_date?: string | null;
    cnp?: string | null;
    city?: string | null;
    email?: string | null;
    phone_number?: string | null;
  } | null;
  services: AppointmentServiceItem[];
}

const LINES = 6;

const buildNoteLines = (count: number): string =>
  Array.from({ length: count }, () => `<div class="note-line"></div>`).join("");

export const buildDoctorArrivalSheetHtml = ({
  appointment,
  clinicProfile,
  patient,
  services,
}: DoctorArrivalSheetInput): string => {
  const start = new Date(appointment.start_date_time);
  const end = new Date(appointment.end_date_time);
  const timeLabel = `${new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" }).format(start)} – ${new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" }).format(end)}`;
  const dateLabel = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit", year: "numeric" }).format(
    start,
  );
  const checkedInLabel =
    appointment.checked_in_at === null
      ? "Nu a sosit încă"
      : `Sosit la ${new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" }).format(new Date(appointment.checked_in_at))}`;
  const servicesTotal = services.reduce(
    (total, service) => total + Number(service.final_price ?? service.list_price ?? 0),
    0,
  );

  const html = buildDocumentHtml({
    clinic: {
      address: clinicProfile?.address ?? null,
      displayName: clinicProfile?.display_name ?? "Clinica",
      email: clinicProfile?.email ?? null,
      legalName: clinicProfile?.legal_name ?? null,
      phone: clinicProfile?.phone ?? null,
      registrationNumber: clinicProfile?.registration_number ?? null,
      website: clinicProfile?.website ?? null,
    },
    docNumber: `Programare #${appointment.appointment_id}`,
    docSubtitle: `${dateLabel}, ${timeLabel}`,
    docTitle: "Fișă de intrare",
    footerNotes: [
      "Document de lucru pentru medicul curant, generat la sosirea pacientului în clinică.",
      "Se arhivează împreună cu fișa consultației după încheierea actului medical.",
    ],
    meta: [
      { label: "Data programării", value: dateLabel },
      { label: "Interval", value: timeLabel },
      { label: "Stare sosire", value: checkedInLabel },
    ],
    parties: [
      {
        rows: [
          { label: "Nume și prenume", value: appointment.patient_display_name },
          { label: "CNP", value: patient?.cnp ?? "" },
          { label: "Data nașterii", value: patient?.birth_date ?? "" },
          { label: "Vârstă", value: patient?.age_label ?? "" },
          { label: "Telefon", value: patient?.phone_number ?? "" },
          { label: "Email", value: patient?.email ?? "" },
          { label: "Localitate", value: patient?.city ?? "" },
        ],
        title: "Pacient",
      },
      {
        rows: [
          { label: "Medic", value: appointment.doctor_display_name },
          { label: "Programare", value: `#${appointment.appointment_id}` },
          { label: "Status", value: appointment.appointment_status },
          { label: "Confirmare", value: appointment.confirmation_status },
        ],
        title: "Consultație",
      },
    ],
    printLabel: "Printează fișa",
    sections: [
      ...(appointment.appointment_notes === null || appointment.appointment_notes.trim() === ""
        ? []
        : [{ body: appointment.appointment_notes, title: "Motiv declarat / notițe din programare" }]),
      {
        table: {
          columns: [
            { label: "#", width: "26px" },
            { label: "Serviciu preconizat" },
            { align: "right", label: "Preț", width: "110px" },
          ],
          emptyLabel: "Nu au fost selectate servicii pentru această programare.",
          rows: services.map((service, index) => [
            String(index + 1).padStart(2, "0"),
            escapeDocumentHtml(service.service_name ?? "Serviciu"),
            new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
              Number(service.final_price ?? service.list_price ?? 0),
            ) + " lei",
          ]),
        },
        title: "Servicii preconizate",
      },
      ...(services.length === 0
        ? []
        : [
            {
              body: `${services.length} servicii · total estimat ${new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(servicesTotal)} lei`,
              title: "Total estimat",
            },
          ]),
      {
        html: `<div class="notes-box">${buildNoteLines(LINES)}</div>`,
        title: "Observații medic (de completat de mână)",
      },
    ],
    signatures: [
      { hint: "Recepție", label: "Pacient preluat de" },
      { hint: appointment.doctor_display_name, label: "Semnătura medicului" },
    ],
    stamp: appointment.checked_in_at === null ? null : "Sosit",
    title: `Fișă de intrare - ${appointment.patient_display_name}`,
  });

  return html;
};

export type DoctorSheetResult = "ok" | "blocked" | "error";

/** Deschide fisa de intrare pentru medic: fereastra se deschide imediat (anti popup-block), datele se incarca apoi. */
export const openDoctorArrivalSheet = async (appointment: AppointmentListItem): Promise<DoctorSheetResult> => {
  const sheetWindow = window.open("", "_blank", "width=920,height=1020");

  if (sheetWindow === null) {
    return "blocked";
  }

  sheetWindow.document.write(
    '<!doctype html><html><body style="font-family:Segoe UI,Arial,sans-serif;padding:28px;color:#33454c;font-size:14px">Se pregateste fisa de intrare...</body></html>',
  );

  try {
    const [patient, services, clinicProfile] = await Promise.all([
      getPatientById(appointment.patient_id).catch(() => null),
      listAppointmentServices(appointment.appointment_id).catch(() => []),
      getCurrentClinicProfile().catch(() => null),
    ]);
    const html = buildDoctorArrivalSheetHtml({
      appointment,
      clinicProfile: clinicProfile ?? null,
      patient:
        patient === null
          ? null
          : {
              age_label: patient.birth_date === null ? null : calculateAgeLabelFromIsoDate(patient.birth_date),
              birth_date: patient.birth_date,
              city: patient.city,
              cnp: patient.cnp,
              email: patient.email,
              phone_number: patient.phone_number,
            },
      services,
    });

    sheetWindow.document.open();
    sheetWindow.document.write(html);
    sheetWindow.document.close();
    sheetWindow.focus();

    // MED-OPERATIONAL-001: fisa listata se marcheaza in DB (fara a bloca tiparirea).
    void markDoctorSheetPrinted(appointment.appointment_id).catch(() => undefined);

    return "ok";
  } catch {
    sheetWindow.close();

    return "error";
  }
};
