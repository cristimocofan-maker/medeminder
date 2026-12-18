import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useAuth } from "../../auth/auth-context";
import { LAST_CLINIC_STORAGE_KEY, getClinicBranding } from "./clinic-branding.api";
import type { ClinicBranding } from "./clinic-branding.api";

/**
 * MED-BRAND-001: logo-ul clinicii, o singura data per sesiune.
 * Fallback pe numele clinicii din sesiune daca cererea inca nu a raspuns, ca
 * antetul sa nu „sara" vizual la incarcare.
 */
export const useClinicBranding = (): { branding: ClinicBranding | null; displayName: string; isLoading: boolean } => {
  const { isAuthenticated, session } = useAuth();
  const brandingQuery = useQuery({
    queryKey: ["clinic-branding"],
    queryFn: getClinicBranding,
    enabled: isAuthenticated,
    staleTime: 5 * 60_000,
  });

  // MED-BRAND-001: retinem clinica pentru ca ecranul de login sa poata arata logo-ul.
  useEffect(() => {
    if (brandingQuery.data !== undefined) {
      window.localStorage.setItem(LAST_CLINIC_STORAGE_KEY, String(brandingQuery.data.clinic_id));
    }
  }, [brandingQuery.data]);

  return {
    branding: brandingQuery.data ?? null,
    displayName: brandingQuery.data?.display_name ?? session?.clinic.display_name ?? "",
    isLoading: brandingQuery.isPending,
  };
};
