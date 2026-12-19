import { decrypt, encrypt } from "../../../shared/crypto/encryption";
import { AppException } from "../../../shared/exceptions/app.exception";
import { MedsoftApiError, buildMedsoftClient } from "../clients/medsoft.client";
import type { ClinicIntegrationsRepository } from "../repositories/clinic-integrations.repository";
import {
  INTEGRATION_PROVIDERS,
  INTEGRATION_PROVIDER_META,
} from "../types/clinic-integrations.types";
import type {
  ClinicIntegrationPreview,
  ClinicIntegrationRow,
  ClinicIntegrationSavePayload,
  ClinicIntegrationTestResult,
  ClinicIntegrationView,
  ClinicLocationOption,
  IntegrationProvider,
} from "../types/clinic-integrations.types";

const MASK = "••••";

/** Cheia nu iese niciodata intreaga din server: doar ultimele 4 caractere. */
const maskApiKey = (encrypted: string | null): { hint: string; hasKey: boolean } => {
  if (encrypted === null || encrypted === "") {
    return { hint: "", hasKey: false };
  }

  const plain = decrypt(encrypted);

  if (plain === "") {
    return { hint: "", hasKey: false };
  }

  return { hint: plain.length <= 4 ? MASK : `${MASK}${plain.slice(-4)}`, hasKey: true };
};

const normalizeProvider = (provider: string): IntegrationProvider => {
  const value = provider.trim().toLocaleLowerCase("ro-RO");

  if (!(INTEGRATION_PROVIDERS as readonly string[]).includes(value)) {
    throw new AppException(
      400,
      "UNKNOWN_INTEGRATION_PROVIDER",
      `Furnizorul „${provider}” nu este suportat. Disponibili: ${INTEGRATION_PROVIDERS.join(", ")}.`,
    );
  }

  return value as IntegrationProvider;
};

/**
 * MED-INTEG-001: conexiunile API ale unei clinici, administrate din platforma.
 *
 * Responsabilitati:
 *  - citirea lor intr-o forma mascata (cheia API nu se afiseaza integral);
 *  - salvarea cu criptare (aceeasi cheie ca la gateway-ul SMS);
 *  - testul de conexiune, care chiar loveste API-ul furnizorului si memoreaza rezultatul.
 */
export class ClinicIntegrationsService {
  constructor(private readonly repository: ClinicIntegrationsRepository) {}

  /**
   * MED-INTEG-005: conexiunile se administreaza PE LOCATIE (ecranul este doar al platformei;
   * clientul nu vede datele de conectare).
   */
  async listLocations(clinicId: number): Promise<ClinicLocationOption[]> {
    return this.repository.listLocations(clinicId);
  }

  private async assertLocationBelongs(clinicId: number, locationId: number): Promise<void> {
    const exista = await this.repository.locationBelongsToClinic(clinicId, locationId);

    if (!exista) {
      throw new AppException(404, "LOCATION_NOT_FOUND", "Locatia nu apartine clinicii selectate.");
    }
  }

  async list(clinicId: number, locationId: number): Promise<ClinicIntegrationView[]> {
    await this.assertLocationBelongs(clinicId, locationId);

    const rows = await this.repository.listByLocation(clinicId, locationId);

    return INTEGRATION_PROVIDERS.map((provider) => {
      const row = rows.find((item) => item.provider === provider) ?? null;

      return this.toView(provider, row);
    });
  }

  async save(
    clinicId: number,
    locationId: number,
    providerInput: string,
    payload: ClinicIntegrationSavePayload,
  ): Promise<ClinicIntegrationView> {
    await this.assertLocationBelongs(clinicId, locationId);
    const provider = normalizeProvider(providerInput);
    const baseUrl = payload.base_url.trim().replace(/\/+$/, "");
    const clientPath = payload.client_path.trim().replace(/^\/+|\/+$/g, "");
    const apiKey = payload.api_key === undefined ? undefined : payload.api_key.trim();

    if (baseUrl === "" || !/^https?:\/\//i.test(baseUrl)) {
      throw new AppException(400, "INVALID_BASE_URL", "Adresa API trebuie sa inceapa cu http:// sau https://.");
    }

    if (clientPath === "") {
      throw new AppException(400, "INVALID_CLIENT_PATH", "Numele client (Client path) este obligatoriu.");
    }

    // MED-INTEG-004: „nume client" este identificatorul clinicii din MedSoft, nu email/link.
    if (clientPath.includes("@")) {
      throw new AppException(
        400,
        "INVALID_CLIENT_PATH",
        "Numele client arata ca un email. Pune identificatorul clinicii din MedSoft (ex. clinicamea), fara @.",
      );
    }

    if (/^https?:|\.ro$|\.com$/i.test(clientPath) || clientPath.includes("/")) {
      throw new AppException(
        400,
        "INVALID_CLIENT_PATH",
        "Numele client este doar partea de clinica din adresa (ex. clinicamea), nu linkul complet.",
      );
    }

    const row = await this.repository.upsert({
      clinicId,
      locationId,
      provider,
      baseUrl,
      clientPath,
      apiKeyEncrypted: apiKey === undefined || apiKey === "" ? null : encrypt(apiKey),
      clearApiKey: apiKey === "",
      isActive: payload.is_active,
      config: payload.config ?? {},
    });

    if (row.is_active && (row.api_key_encrypted === null || (row.client_path ?? "") === "")) {
      throw new AppException(
        400,
        "MISSING_CREDENTIALS",
        "Conexiunea nu poate fi activa fara path-ul clinicii si cheia API.",
      );
    }

    return this.toView(provider, row);
  }

  /** Loveste API-ul furnizorului (clinicLocations) si memoreaza rezultatul. */
  async test(clinicId: number, locationId: number, providerInput: string): Promise<ClinicIntegrationTestResult> {
    await this.assertLocationBelongs(clinicId, locationId);

    const provider = normalizeProvider(providerInput);
    const row = await this.repository.find(clinicId, locationId, provider);
    const checkedAt = new Date().toISOString();

    if (row === null) {
      return {
        provider,
        ok: false,
        message: "Conexiunea nu este configurata. Salveaza intai adresa, path-ul clinicii si cheia API.",
        checked_at: checkedAt,
        details: [],
      };
    }

    const apiKey = row.api_key_encrypted === null ? "" : decrypt(row.api_key_encrypted);

    if (apiKey === "" || (row.client_path ?? "") === "") {
      const message = "Lipsesc datele de conectare (path clinică / cheie API).";
      await this.repository.saveTestResult(clinicId, locationId, provider, "error", message);

      return { provider, ok: false, message, checked_at: checkedAt, details: [] };
    }

    try {
      const client = buildMedsoftClient({
        base_url: row.base_url,
        client_path: row.client_path,
        api_key: apiKey,
      });
      const locations = await client.clinicLocations();

      if (locations.length === 0) {
        // Un path greșit poate produce un raspuns gol; nu-l raportam ca succes.
        const message =
          "Raspuns fara puncte de lucru. Verifica path-ul clinicii si cheia API (MedSoft poate raspunde cu lista goala).";
        await this.repository.saveTestResult(clinicId, locationId, provider, "error", message);

        return { provider, ok: false, message, checked_at: checkedAt, details: [] };
      }

      const details = locations.map((location) => `${location.name} (#${location.location_id})`);
      const message = `Conexiune OK. ${locations.length} punct(e) de lucru: ${details.join(", ")}.`;

      await this.repository.saveTestResult(clinicId, locationId, provider, "ok", message);

      return { provider, ok: true, message, checked_at: checkedAt, details };
    } catch (error) {
      const message =
        error instanceof MedsoftApiError
          ? `${error.message}${error.status === 401 || error.status === 403 ? " Verifica cheia API." : ""}`
          : error instanceof Error
            ? error.message
            : "Testul de conexiune a esuat.";

      await this.repository.saveTestResult(clinicId, locationId, provider, "error", message);

      return { provider, ok: false, message, checked_at: checkedAt, details: [] };
    }
  }

  /**
   * MED-INTEG-003: poarta unica pentru orice scriere in sistemul clinicii.
   *
   * Pana cand platforma nu bifeaza explicit „permite scrierea", integrarea este DOAR
   * citire: nicio programare si niciun pacient nu se creeaza in MedSoft din aplicatia noastra.
   */
  async assertWritesAllowed(clinicId: number, locationId: number, providerInput: string): Promise<void> {
    const provider = normalizeProvider(providerInput);
    const row = await this.repository.find(clinicId, locationId, provider);

    if (row === null || !row.is_active) {
      throw new AppException(409, "INTEGRATION_INACTIVE", "Conexiunea API nu este activa.");
    }

    if (row.config?.write_enabled !== true) {
      throw new AppException(
        409,
        "INTEGRATION_READ_ONLY",
        "Integrarea este doar citire. Scrierea in sistemul clinicii se activeaza explicit din platforma.",
      );
    }
  }

  /** MED-INTEG-003: previzualizare STRICT CITIRE (puncte de lucru, medici, scopuri, tarife). */
  async preview(clinicId: number, locationId: number, providerInput: string): Promise<ClinicIntegrationPreview> {
    await this.assertLocationBelongs(clinicId, locationId);

    const provider = normalizeProvider(providerInput);
    const row = await this.repository.find(clinicId, locationId, provider);

    if (row === null) {
      throw new AppException(404, "INTEGRATION_NOT_CONFIGURED", "Conexiunea nu este configurata.");
    }

    const apiKey = row.api_key_encrypted === null ? "" : decrypt(row.api_key_encrypted);

    if (apiKey === "" || (row.client_path ?? "") === "") {
      throw new AppException(400, "MISSING_CREDENTIALS", "Lipsesc path-ul clinicii sau cheia API.");
    }

    const client = buildMedsoftClient({ base_url: row.base_url, client_path: row.client_path, api_key: apiKey });

    try {
      const locations = await client.clinicLocations();
      const doctors: ClinicIntegrationPreview["doctors"] = [];
      const warnings: string[] = [];

      for (const location of locations.slice(0, 5)) {
        const locationDoctors = await client.locationDoctors(location.location_id);
        doctors.push(
          ...locationDoctors.map((doctor) => ({
            location_id: location.location_id,
            location_name: location.name,
            doctor_id: doctor.doctor_id,
            name: doctor.name,
            specialty_name: doctor.specialty_name,
            slot_duration: doctor.slot_duration,
          })),
        );
      }

      if (locations.length > 5) {
        warnings.push(`Sunt ${locations.length} puncte de lucru; s-au citit medicii doar pentru primele 5.`);
      }

      const scopes = (await client.appointmentScopes().catch(() => [])) ?? [];
      const prices = (await client.priceList().catch(() => [])) ?? [];

      if (scopes.length === 0) {
        warnings.push("Nu am putut citi scopurile de programare (appointmentScop).");
      }

      return {
        provider,
        read_only: true,
        checked_at: new Date().toISOString(),
        locations,
        doctors,
        scopes: scopes.map((scope) => ({ name: scope.name, duration_minutes: scope.duration_minutes })),
        prices_count: prices.length,
        warnings,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Citirea datelor din MedSoft a esuat.";

      throw new AppException(502, "INTEGRATION_PREVIEW_FAILED", message);
    }
  }

  async remove(clinicId: number, locationId: number, providerInput: string): Promise<{ removed: boolean }> {
    await this.assertLocationBelongs(clinicId, locationId);

    const provider = normalizeProvider(providerInput);
    const removed = await this.repository.remove(clinicId, locationId, provider);

    if (removed === 0) {
      throw new AppException(404, "INTEGRATION_NOT_FOUND", "Conexiunea nu exista.");
    }

    return { removed: true };
  }

  private toView(provider: IntegrationProvider, row: ClinicIntegrationRow | null): ClinicIntegrationView {
    const meta = INTEGRATION_PROVIDER_META[provider];
    const { hint, hasKey } = maskApiKey(row?.api_key_encrypted ?? null);
    const testStatus = row?.last_test_status ?? null;

    return {
      provider,
      label: meta.label,
      docs_note: meta.docs_note,
      client_path_label: meta.client_path_label,
      base_url: row?.base_url ?? meta.default_base_url,
      client_path: row?.client_path ?? "",
      api_key_hint: hint,
      has_api_key: hasKey,
      is_active: row?.is_active ?? false,
      config: row?.config ?? {},
      last_test_at: row?.last_test_at ?? null,
      last_test_status: testStatus === "ok" ? "ok" : testStatus === "error" ? "error" : null,
      last_test_message: row?.last_test_message ?? "",
      updated_at: row?.updated_at ?? null,
      configured: row !== null,
    };
  }
}
