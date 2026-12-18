import type { DatabaseClient } from "../types/database.types";
import type { OutboundAddonKey } from "./outbound.constants";

/**
 * MED-SAAS-008: poate clinica sa trimita outbound (SMS de confirmare/memento, apel vocal)?
 *
 * Regula:
 *  - lipsa randului din `clinic_service_assignments` = ACTIV (serviciul vine din abonament,
 *    exact comportamentul de dinainte; asa o clinica nu poate fi oprita accidental);
 *  - rand existent = valoarea lui (superadmin-ul opreste sau porneste explicit serviciul).
 *
 * Flagul este verificat la trimitere (workerul de SMS, respectiv serviciul de apeluri), nu doar
 * afisat in platforma - altfel „oprit" ar fi doar o eticheta.
 */
export class OutboundGateService {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async isAddonEnabled(clinicId: number, key: OutboundAddonKey): Promise<boolean> {
    const result = await this.databaseClient.query<{ is_enabled: boolean }>(
      `SELECT is_enabled FROM clinic_service_assignments WHERE clinic_id = $1 AND service_key = $2 LIMIT 1`,
      [clinicId, key],
    );

    return result.rows[0]?.is_enabled !== false;
  }
}
