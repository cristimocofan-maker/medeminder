import type { DatabaseClient } from "../../../shared/types/database.types";
import {
  activePractitionerForDoctorQuery,
  doctorIdsForPractitionerQuery,
  practitionerForDoctorQuery,
} from "./doctor-practitioner-lookup.queries";

/**
 * Rezolva identitatea fizica (practitioner_id) a unui doctor_id.
 * NU filtreaza pe status: odata ce un doctor a fost asociat, identitatea lui
 * fizica ramane cunoscuta si dupa revocare (protectia conflictelor existente).
 */
export class DoctorPractitionerLookupRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async resolvePractitionerForDoctor(doctorId: number): Promise<number | null> {
    const result = await this.databaseClient.query<{ practitioner_id: string | number }>(
      practitionerForDoctorQuery,
      [doctorId],
    );

    return result.rows.length > 0 ? Number(result.rows[0].practitioner_id) : null;
  }

  async resolveActivePractitionerForDoctor(doctorId: number): Promise<number | null> {
    const result = await this.databaseClient.query<{ practitioner_id: string | number }>(
      activePractitionerForDoctorQuery,
      [doctorId],
    );

    return result.rows.length > 0 ? Number(result.rows[0].practitioner_id) : null;
  }

  async listDoctorIdsForPractitioner(practitionerId: number): Promise<number[]> {
    const result = await this.databaseClient.query<{ doctor_id: number }>(
      doctorIdsForPractitionerQuery,
      [practitionerId],
    );

    return result.rows.map((row) => Number(row.doctor_id));
  }
}
