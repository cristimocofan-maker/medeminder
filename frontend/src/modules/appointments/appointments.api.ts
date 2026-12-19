import type { ApiSuccessResponse, PaginatedResponse } from "../../shared/types/api";
import { apiClient } from "../../api/client";
import type { PatientsListResponse } from "../patients/patients.types";
import type {
  AppointmentCreatePayload,
  AppointmentDetails,
  AppointmentDoctorOption,
  AppointmentHold,
  AppointmentHoldPayload,
  AppointmentListItem,
  AppointmentMutationPayload,
  AppointmentPatientOption,
  AppointmentsListParams,
  AppointmentsListResponse,
  AppointmentsSummaryResponse,
} from "./appointments.types";

interface DoctorsListItemResponse {
  doctor_id: number;
  doctor_display_name: string;
  specialization_id: number;
  specialization_display_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

type DoctorsListResponse = PaginatedResponse<DoctorsListItemResponse>;

const loadAllPages = async <TItem>(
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

export const listAppointments = async (params: AppointmentsListParams): Promise<AppointmentsListResponse> => {
  const response = await apiClient.get<ApiSuccessResponse<AppointmentsListResponse>>("/appointments", {
    params,
  });

  return response.data.data;
};

/**
 * MED-SCALE-001: cifrele agregate pentru dashboard, fara descarcarea programarilor.
 * group_by = "location" sau "doctor".
 */
export const getAppointmentsSummary = async (params: {
  start_date_time_from: string;
  start_date_time_to: string;
  group_by: "location" | "doctor";
}): Promise<AppointmentsSummaryResponse> => {
  const response = await apiClient.get<ApiSuccessResponse<AppointmentsSummaryResponse>>("/appointments/summary", {
    params,
  });

  return response.data.data;
};

export const listAllAppointments = async (
  params: Omit<AppointmentsListParams, "page" | "page_size"> = {
    sort_by: "start_date_time",
    sort_direction: "asc",
  },
): Promise<AppointmentListItem[]> => {
  return loadAllPages<AppointmentListItem>("/appointments", {
    ...params,
  });
};

export const getAppointmentById = async (appointmentId: number): Promise<AppointmentDetails> => {
  const response = await apiClient.get<ApiSuccessResponse<AppointmentDetails>>(`/appointments/${appointmentId}`);

  return response.data.data;
};

export interface AppointmentSmsContext {
  confirmation_link: string;
  reschedule_link: string;
  cancel_link: string;
  clinic_name: string | null;
  location_name: string | null;
  location_address: string | null;
  location_city: string | null;
}

/**
 * MED-SMS-LINK-006/007: contextul SMS pentru o programare - linkurile in cea mai scurta forma posibila
 * (domeniul scurt + /s/<6 caractere>) si adresa LOCATIEI programarii (nu adresa firmei).
 */
export const getAppointmentSmsContext = async (appointmentId: number): Promise<AppointmentSmsContext> => {
  const response = await apiClient.get<ApiSuccessResponse<AppointmentSmsContext>>(
    `/appointments/${appointmentId}/sms-context`,
  );

  return response.data.data;
};

export const createAppointment = async (payload: AppointmentCreatePayload): Promise<AppointmentDetails> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentDetails>>("/appointments", payload);

  return response.data.data;
};

export const updateAppointment = async (
  appointmentId: number,
  payload: AppointmentMutationPayload,
): Promise<AppointmentDetails> => {
  const response = await apiClient.patch<ApiSuccessResponse<AppointmentDetails>>(
    `/appointments/${appointmentId}`,
    payload,
  );

  return response.data.data;
};

// MED-CHECKIN-001: sosirea pacientului la receptie (un click din agenda).
/**
 * MED-FLOW-004: anularea programarii din clinica (receptie/manager). Programarea iese din agenda
 * activa, evenimentul se sterge din calendarul medicului, iar pacientul primeste SMS.
 */
export const cancelAppointment = async (appointmentId: number): Promise<AppointmentDetails> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentDetails>>(
    `/appointments/${appointmentId}/cancel`,
  );

  return response.data.data;
};

export const checkInAppointment = async (appointmentId: number): Promise<AppointmentDetails> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentDetails>>(
    `/appointments/${appointmentId}/check-in`,
  );

  return response.data.data;
};

export const undoCheckInAppointment = async (appointmentId: number): Promise<AppointmentDetails> => {
  const response = await apiClient.delete<ApiSuccessResponse<AppointmentDetails>>(
    `/appointments/${appointmentId}/check-in`,
  );

  return response.data.data;
};

// MED-OPERATIONAL-001: marcheaza ca fisa de intrare a fost listata pentru medic.
export const markDoctorSheetPrinted = async (appointmentId: number): Promise<void> => {
  await apiClient.post(`/appointments/${appointmentId}/doctor-sheet-printed`);
};

// MED-FLOW-001: medicul a preluat pacientul in cabinet.
export const startConsultAppointment = async (appointmentId: number): Promise<AppointmentDetails> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentDetails>>(
    `/appointments/${appointmentId}/start-consult`,
  );

  return response.data.data;
};

export const undoStartConsultAppointment = async (appointmentId: number): Promise<AppointmentDetails> => {
  const response = await apiClient.delete<ApiSuccessResponse<AppointmentDetails>>(
    `/appointments/${appointmentId}/start-consult`,
  );

  return response.data.data;
};

// MED-FLOW-001: "Emite rezultatul" - inchide consultatia si marcheaza rezultatul final.
export const finalizeConsultAppointment = async (
  appointmentId: number,
  motiv?: string,
): Promise<AppointmentDetails> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentDetails>>(
    `/appointments/${appointmentId}/finalize-consult`,
    motiv === undefined ? {} : { motiv },
  );

  return response.data.data;
};

export const reopenConsultAppointment = async (appointmentId: number, motiv?: string): Promise<AppointmentDetails> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentDetails>>(
    `/appointments/${appointmentId}/reopen-consult`,
    motiv === undefined ? {} : { motiv },
  );

  return response.data.data;
};

// MED-FLOW-001: finalizarea programarii la incasare (permisa si cu plata partiala).
export const finalizeAppointment = async (appointmentId: number): Promise<AppointmentDetails> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentDetails>>(
    `/appointments/${appointmentId}/finalize`,
  );

  return response.data.data;
};

export const createAppointmentHold = async (payload: AppointmentHoldPayload): Promise<AppointmentHold> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentHold>>("/appointment-holds", payload, {
    headers: { "X-Request-Key": `hold-${crypto.randomUUID()}` },
  });

  return response.data.data;
};

export const extendAppointmentHold = async (holdId: number): Promise<AppointmentHold> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentHold>>(`/appointment-holds/${holdId}/extend`);

  return response.data.data;
};

export const releaseAppointmentHold = async (holdId: number): Promise<void> => {
  await apiClient.delete(`/appointment-holds/${holdId}`);
};

export const listActiveAppointmentHolds = async (
  doctorId: number,
  dateFrom: string,
  dateTo: string,
): Promise<AppointmentHold[]> => {
  const response = await apiClient.get<ApiSuccessResponse<{ items: AppointmentHold[] }>>("/appointment-holds", {
    params: { doctor_id: doctorId, date_from: dateFrom, date_to: dateTo },
  });

  return response.data.data.items;
};

export const listDoctorOptions = async (): Promise<AppointmentDoctorOption[]> => {
  const items = await loadAllPages<DoctorsListItemResponse>("/doctors", {
    is_active: true,
    sort_by: "doctor_id",
    sort_direction: "asc",
  });

  return items.map((doctor) => ({
    doctor_id: doctor.doctor_id,
    doctor_display_name: doctor.doctor_display_name,
    is_active: doctor.is_active,
  }));
};

export const listPatientOptions = async (): Promise<AppointmentPatientOption[]> => {
  const items = await loadAllPages<PatientsListResponse["items"][number]>("/patients", {
    is_active: true,
    sort_by: "patient_id",
    sort_direction: "asc",
  });

  return items.map((patient) => ({
    patient_id: patient.patient_id,
    patient_display_name: patient.patient_display_name,
    is_active: patient.is_active,
  }));
};

/**
 * MED-CALL-002: apel automat de confirmare prin agentul vocal ElevenLabs.
 * Fara apasare de taste: agentul vorbeste cu pacientul ca la un apel normal.
 */
export interface AppointmentCallResult {
  call_id: number;
  appointment_id: number | null;
  phone_number: string;
  status: string;
  conversation_id: string | null;
  first_message: string;
}

export const placeAppointmentCall = async (appointmentId: number): Promise<AppointmentCallResult> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentCallResult>>("/voice-calls", {
    appointment_id: appointmentId,
  });

  return response.data.data;
};
/** MED-VISIT-SERVICES-001: serviciile efectuate la o programare, persistate in DB. */
export interface AppointmentServiceItem {
  appointment_service_id: number;
  appointment_id: number;
  service_id: string;
  service_name: string;
  list_price: number;
  final_price: number;
  duration_minutes: number | null;
  notes: string | null;
  is_performed: boolean;
}

export interface AppointmentServiceWritePayload {
  service_id: string;
  service_name: string;
  list_price: number;
  final_price: number;
  duration_minutes: number | null;
  notes: string | null;
  is_performed: boolean;
}

export const listAppointmentServices = async (appointmentId: number): Promise<AppointmentServiceItem[]> => {
  const response = await apiClient.get<ApiSuccessResponse<{ appointment_id: number; items: AppointmentServiceItem[] }>>(
    `/appointment-services/${appointmentId}`,
  );

  return response.data.data.items;
};

export const replaceAppointmentServices = async (
  appointmentId: number,
  services: AppointmentServiceWritePayload[],
): Promise<AppointmentServiceItem[]> => {
  const response = await apiClient.put<ApiSuccessResponse<{ appointment_id: number; items: AppointmentServiceItem[] }>>(
    `/appointment-services/${appointmentId}`,
    { services },
  );

  return response.data.data.items;
};
