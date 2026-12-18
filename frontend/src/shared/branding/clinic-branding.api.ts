import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../types/api";

/**
 * MED-BRAND-001: identitatea vizuala a clinicii (logo).
 *
 * Logo-ul este servit public (`/api/public/clinic-logo/:id`), deci se vede si pe
 * ecranul de login, si pe factura — nu doar dupa autentificare.
 */
export interface ClinicBranding {
  clinic_id: number;
  display_name: string;
  logo_url: string | null;
  logo_updated_at: string | null;
  initials: string;
}

export interface PublicClinicBranding {
  clinic_id: number;
  display_name: string;
  logo_url: string | null;
}

/** Retinem ultima clinica folosita, ca sa putem arata logo-ul si pe ecranul de login. */
export const LAST_CLINIC_STORAGE_KEY = "medreminder.last-clinic-id";

const unwrap = <T>(response: { data: ApiSuccessResponse<T> }): T => response.data.data;

const apiOrigin = (): string => (import.meta.env.DEV ? "" : (import.meta.env.VITE_API_BASE_URL ?? ""));

export const getClinicBranding = async (): Promise<ClinicBranding> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicBranding>>("/clinic/branding");

  return unwrap(response);
};

export const uploadClinicLogo = async (dataUrl: string): Promise<ClinicBranding> => {
  const response = await apiClient.post<ApiSuccessResponse<ClinicBranding>>("/clinic/branding/logo", {
    data_url: dataUrl,
  });

  return unwrap(response);
};

export const deleteClinicLogo = async (): Promise<ClinicBranding> => {
  const response = await apiClient.delete<ApiSuccessResponse<ClinicBranding>>("/clinic/branding/logo");

  return unwrap(response);
};

/** Fara token: se foloseste pe ecranul de login, inainte de autentificare. */
export const getPublicClinicBranding = async (clinicId: number): Promise<PublicClinicBranding | null> => {
  try {
    const response = await fetch(`${apiOrigin()}/public/clinic-branding/${clinicId}`, {
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as ApiSuccessResponse<PublicClinicBranding>;

    return payload.data ?? null;
  } catch {
    return null;
  }
};

/** URL absolut (factura, email) sau relativ (aplicatie) pentru logo. */
export const absoluteLogoUrl = (logoUrl: string | null): string | null => {
  if (logoUrl === null || logoUrl === "") {
    return null;
  }

  return logoUrl.startsWith("http") ? logoUrl : `${apiOrigin()}${logoUrl}`;
};
