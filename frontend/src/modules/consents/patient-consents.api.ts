import type { ApiSuccessResponse } from "../../shared/types/api";
import { apiClient } from "../../api/client";

/**
 * MED-FLOW-001: acord GDPR consemnat pe programare.
 * Semnatura se face pe hartie (documentul tiparit), in sistem se retine doar consemnarea.
 */

export interface PatientConsent {
  appointment_id: number | null;
  consent_type: string;
  consent_version: string;
  granted_at: string;
  granted_by_user_id: number | null;
}

export interface PatientConsentState {
  consented: boolean;
  consent: PatientConsent | null;
}

export const getAppointmentConsent = async (appointmentId: number): Promise<PatientConsentState> => {
  const response = await apiClient.get<ApiSuccessResponse<PatientConsentState>>(
    `/consents/appointments/${appointmentId}`,
  );

  return response.data.data;
};

export const grantAppointmentConsent = async (appointmentId: number): Promise<PatientConsentState> => {
  const response = await apiClient.post<ApiSuccessResponse<PatientConsentState>>(
    `/consents/appointments/${appointmentId}`,
    {
      version: "1.0",
    },
  );

  return response.data.data;
};

export const revokeAppointmentConsent = async (appointmentId: number): Promise<PatientConsentState> => {
  const response = await apiClient.delete<ApiSuccessResponse<PatientConsentState>>(
    `/consents/appointments/${appointmentId}`,
  );

  return response.data.data;
};
