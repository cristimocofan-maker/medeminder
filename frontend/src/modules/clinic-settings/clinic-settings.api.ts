import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../../shared/types/api";
import type { ClinicSettingsDetails, ClinicSettingsUpdatePayload } from "./clinic-settings.types";

export interface SendTestSmsPayload {
  phone_number: string;
  message: string;
  patient_id?: number;
  appointment_id?: number;
  template_key?: string;
}

export interface SendTestSmsResponse {
  history_id: string;
  patient_id: number | null;
  appointment_id: number | null;
  template_key: string;
  doctor_name: string | null;
  specialization_name: string | null;
  phone_number: string;
  message: string;
  sent_at: string;
  status: "sent" | "failed" | "pending";
  provider_response?: string | null;
}

export interface SmsHistoryResponseItem {
  id: string;
  patient_id: number | null;
  appointment_id: number | null;
  type: string;
  doctor_name: string | null;
  specialization_name: string | null;
  phone_number: string;
  message: string;
  sent_at: string;
  status: "sent" | "failed" | "pending";
  provider_response?: string | null;
}

export const getClinicSettings = async (): Promise<ClinicSettingsDetails> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicSettingsDetails>>("/clinic-settings/current");

  return response.data.data;
};

export const updateClinicSettings = async (payload: ClinicSettingsUpdatePayload): Promise<ClinicSettingsDetails> => {
  const response = await apiClient.patch<ApiSuccessResponse<ClinicSettingsDetails>>(
    "/clinic-settings/current",
    payload,
  );

  return response.data.data;
};

export const sendClinicSettingsTestSms = async (payload: SendTestSmsPayload): Promise<SendTestSmsResponse> => {
  const response = await apiClient.post<ApiSuccessResponse<SendTestSmsResponse>>(
    "/clinic-settings/current/send-test-sms",
    payload,
  );

  return response.data.data;
};

export const listClinicSettingsSmsHistory = async (patientId: number): Promise<SmsHistoryResponseItem[]> => {
  const response = await apiClient.get<ApiSuccessResponse<SmsHistoryResponseItem[]>>(
    "/clinic-settings/current/sms-history",
    {
      params: {
        patient_id: patientId,
      },
    },
  );

  return response.data.data;
};
