/** MED-INTEG-005: o locatie a clinicii — fiecare locatie are propriile date de conectare API. */
export interface ClinicLocationOption {
  location_id: number;
  name: string;
  city: string;
  is_active: boolean;
}

/** MED-INTEG-001: conexiunile API ale clinicii, asa cum le vede platforma (cheia mascata). */
export interface ClinicIntegrationView {
  provider: "medsoft";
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
  /** MED-INTEG-003: `write_enabled` este poarta pentru scrieri (implicit oprita). */
  config?: Record<string, unknown>;
}

export interface ClinicIntegrationTestResult {
  provider: "medsoft";
  ok: boolean;
  message: string;
  checked_at: string;
  details: string[];
}

/** MED-INTEG-003: previzualizare STRICT CITIRE (nu se scrie nimic in sistemul clinicii). */
export interface ClinicIntegrationPreview {
  provider: "medsoft";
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
