import type { DatabaseClient } from "../../../shared/types/database.types";
import {
  clinicIntegrationDeleteQuery,
  clinicIntegrationTestResultQuery,
  clinicIntegrationUpsertQuery,
  clinicIntegrationsListQuery,
  clinicLocationBelongsToClinicQuery,
  clinicLocationsForIntegrationsQuery,
} from "./clinic-integrations.queries";
import type { ClinicIntegrationRow, ClinicLocationOption } from "../types/clinic-integrations.types";

/**
 * MED-INTEG-005: accesul la tabela `clinic_api_integrations`, PE LOCATIE.
 *
 * Un singur rand per (clinic_id, location_id, provider); upsert-ul este atomic, deci ecranul de
 * platforma poate salva de oricate ori fara sa creeze duplicate.
 */
export class ClinicIntegrationsRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async listByLocation(clinicId: number, locationId: number): Promise<ClinicIntegrationRow[]> {
    const result = await this.databaseClient.query<ClinicIntegrationRow>(clinicIntegrationsListQuery, [
      clinicId,
      locationId,
    ]);

    return result.rows;
  }

  async find(clinicId: number, locationId: number, provider: string): Promise<ClinicIntegrationRow | null> {
    const rows = await this.listByLocation(clinicId, locationId);

    return rows.find((row) => row.provider === provider) ?? null;
  }

  async upsert(input: {
    clinicId: number;
    locationId: number;
    provider: string;
    baseUrl: string;
    clientPath: string | null;
    apiKeyEncrypted: string | null;
    clearApiKey: boolean;
    isActive: boolean;
    config: Record<string, unknown>;
  }): Promise<ClinicIntegrationRow> {
    const result = await this.databaseClient.query<ClinicIntegrationRow>(clinicIntegrationUpsertQuery, [
      input.clinicId,
      input.locationId,
      input.provider,
      input.baseUrl,
      input.clientPath,
      input.apiKeyEncrypted,
      input.isActive,
      JSON.stringify(input.config),
      input.clearApiKey,
    ]);

    return result.rows[0];
  }

  async saveTestResult(
    clinicId: number,
    locationId: number,
    provider: string,
    status: "ok" | "error",
    message: string,
  ): Promise<void> {
    await this.databaseClient.query(clinicIntegrationTestResultQuery, [
      clinicId,
      locationId,
      provider,
      status,
      message.slice(0, 500),
    ]);
  }

  async remove(clinicId: number, locationId: number, provider: string): Promise<number> {
    const result = await this.databaseClient.query(clinicIntegrationDeleteQuery, [clinicId, locationId, provider]);

    return result.rowCount ?? 0;
  }

  /** MED-INTEG-005: locatiile clinicii, pentru selectorul din ecranul de platforma. */
  async listLocations(clinicId: number): Promise<ClinicLocationOption[]> {
    const result = await this.databaseClient.query<ClinicLocationOption>(clinicLocationsForIntegrationsQuery, [
      clinicId,
    ]);

    return result.rows;
  }

  async locationBelongsToClinic(clinicId: number, locationId: number): Promise<boolean> {
    const result = await this.databaseClient.query(clinicLocationBelongsToClinicQuery, [clinicId, locationId]);

    return result.rowCount !== 0;
  }
}
