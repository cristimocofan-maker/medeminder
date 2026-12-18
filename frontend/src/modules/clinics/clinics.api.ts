import type { ApiSuccessResponse } from "../../shared/types/api";
import { apiClient } from "../../api/client";

export interface ClinicProfile {
  clinic_id: number;
  display_name: string;
  legal_name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  registration_number: string | null;
  is_vat_payer: boolean;
  vat_rate: number;
}

export interface ClinicProfileUpdatePayload {
  display_name: string;
  legal_name?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  registration_number?: string | null;
  is_vat_payer?: boolean;
  vat_rate?: number | null;
}

export const getCurrentClinicProfile = async (): Promise<ClinicProfile> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicProfile>>("/clinics/current");

  return response.data.data;
};

export const updateCurrentClinicProfile = async (payload: ClinicProfileUpdatePayload): Promise<ClinicProfile> => {
  const response = await apiClient.patch<ApiSuccessResponse<ClinicProfile>>("/clinics/current", payload);

  return response.data.data;
};
