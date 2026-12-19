/**
 * MED-INTEG-001: conexiunile API ale clinicii (platforma -> clinica).
 *
 * Fiecare furnizor are propriul contract; ecranul de platforma primeste doar o vedere
 * mascata (cheia API nu iese niciodata intreaga din server).
 */
export const INTEGRATION_PROVIDERS = ["medsoft"] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export const MEDSOFT_DEFAULT_BASE_URL = "https://web.med-soft.ro";

export interface IntegrationProviderMeta {
  key: IntegrationProvider;
  label: string;
  docs_note: string;
  default_base_url: string;
  /** Numeste campul `client_path` in UI (MedSoft: path-ul clinicii). */
  client_path_label: string;
  accepts_api_key: boolean;
}

export const INTEGRATION_PROVIDER_META: Record<IntegrationProvider, IntegrationProviderMeta> = {
  medsoft: {
    key: "medsoft",
    label: "MedSoft (programări online)",
    docs_note:
      "Adresa API și numele client sunt cele din documentația MedSoft: URL-ul cererilor este " +
      "https://web.med-soft.ro/integrations/programari-online/public/{NUME_CLIENT}/… . Numele client este " +
      "identificatorul clinicii din MedSoft (ex. clinicamea), nu emailul și nu linkul complet.",
    default_base_url: MEDSOFT_DEFAULT_BASE_URL,
    client_path_label: "Nume client (Client path)",
    accepts_api_key: true,
  },
};

export interface ClinicIntegrationRow {
  integration_id: number;
  clinic_id: number;
  /** MED-INTEG-005: integrarea este pe LOCATIE (fiecare locatie are propriile date de conectare). */
  location_id: number;
  provider: string;
  base_url: string;
  client_path: string | null;
  api_key_encrypted: string | null;
  is_active: boolean;
  config: Record<string, unknown>;
  last_test_at: string | null;
  last_test_status: string | null;
  last_test_message: string | null;
  updated_at: string;
}

/** MED-INTEG-005: o locatie a clinicii, pentru selectorul de integrare din platforma. */
export interface ClinicLocationOption {
  location_id: number;
  name: string;
  city: string;
  is_active: boolean;
}

/** Ce vede platforma: cheia API doar mascata („••••••abcd"). */
export interface ClinicIntegrationView {
  provider: IntegrationProvider;
  label: string;
  docs_note: string;
  client_path_label: string;
  base_url: string;
  client_path: string;
  api_key_hint: string;
  has_api_key: boolean;
  is_active: boolean;
  config: Record<string, unknown>;
  last_test_at: string | null;
  last_test_status: "ok" | "error" | null;
  last_test_message: string;
  updated_at: string | null;
  configured: boolean;
}

export interface ClinicIntegrationSavePayload {
  base_url: string;
  client_path: string;
  /** Lipsește = se pastreaza cheia existenta; string gol = se sterge cheia. */
  api_key?: string;
  is_active: boolean;
  /**
   * MED-INTEG-003: `config.write_enabled` este SINGURA poarta pentru scrieri in MedSoft.
   * Implicit false: integrarea doar citeste programul clinicii.
   */
  config?: Record<string, unknown>;
}

export interface ClinicIntegrationTestResult {
  provider: IntegrationProvider;
  ok: boolean;
  message: string;
  checked_at: string;
  /** Detalii utile pentru platforma (ex. punctele de lucru gasite in MedSoft). */
  details: string[];
}

/**
 * MED-INTEG-003: previzualizarea este STRICT CITIRE.
 * Nu creeaza pacienti, nu creeaza programari si nu scrie nimic in sistemul clinicii.
 */
export interface ClinicIntegrationPreview {
  provider: IntegrationProvider;
  read_only: true;
  checked_at: string;
  locations: Array<{ location_id: number; name: string }>;
  doctors: Array<{
    location_id: number;
    location_name: string;
    doctor_id: number;
    name: string;
    specialty_name: string;
    slot_duration: number | null;
  }>;
  scopes: Array<{ name: string; duration_minutes: number | null }>;
  prices_count: number;
  warnings: string[];
}
