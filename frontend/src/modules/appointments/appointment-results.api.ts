import type { ApiSuccessResponse } from "../../shared/types/api";
import { apiClient } from "../../api/client";

export interface AppointmentResults {
  appointment_id: number;
  diagnosis: string | null;
  follow_up_date: string | null;
  follow_up_enabled: boolean;
  follow_up_time: string | null;
  investigations: string | null;
  notification_lead_days: string | null;
  observations: string | null;
  recommendations: string | null;
  symptoms: string | null;
  treatment: string | null;
  updated_at: string | null;
}

export type AppointmentResultsPayload = Omit<AppointmentResults, "appointment_id" | "updated_at">;

// MED-RESULTS-001: rezultatele consultatiei se salveaza in DB (nu mai stau doar in browser).
export const getAppointmentResults = async (appointmentId: number): Promise<AppointmentResults> => {
  const response = await apiClient.get<ApiSuccessResponse<AppointmentResults>>(`/appointment-results/${appointmentId}`);

  return response.data.data;
};

export const saveAppointmentResults = async (
  appointmentId: number,
  payload: AppointmentResultsPayload,
): Promise<AppointmentResults> => {
  const response = await apiClient.put<ApiSuccessResponse<AppointmentResults>>(
    `/appointment-results/${appointmentId}`,
    payload,
  );

  return response.data.data;
};

export interface AppointmentResultsEmailResult {
  error: string | null;
  provider: "telnyx" | "smtp" | "none";
  sent: boolean;
  to: string;
}

// MED-RESULTS-EMAIL-001: rezultatele pleaca de pe server (Telnyx sau SMTP), nu prin mailto.
export const sendAppointmentResultsEmail = async (appointmentId: number): Promise<AppointmentResultsEmailResult> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentResultsEmailResult>>(
    `/appointment-results/${appointmentId}/send-email`,
  );

  return response.data.data;
};
