import { decrypt } from "../../../shared/crypto/encryption";
import { buildMedsoftClient } from "../clients/medsoft.client";
import type { ClinicIntegrationsRepository } from "../repositories/clinic-integrations.repository";

export interface MedsoftBusyInterval {
  start_ms: number;
  end_ms: number;
}

interface CacheEntry {
  expires_at: number;
  intervale: MedsoftBusyInterval[] | null;
}

const CACHE_TTL_MS = 5 * 60_000;
/** MED-SLOT-010: timpul maxim de asteptare pentru MedSoft pe calea de disponibilitate. */
const SOFT_TIMEOUT_MS = 2_500;

/**
 * MED-SLOT-004: intervalele OCUPATE din MedSoft, pentru un medic si o zi.
 *
 * MedSoft nu expune lista programarilor, dar expune intervalele LIBERE ale medicului
 * (`doctorSchedule` = orar minus programari). Le intoarcem ca atare; complementul fata de
 * orarul nostru este timpul ocupat si este tratat ca indisponibil.
 *
 * Reguli:
 *  - fara conexiune activa sau fara legatura medicului -> null (nu blocam nimic);
 *  - eroare de retea/API -> null (fail-open: clinica rămâne utilizabila);
 *  - cache 60s, ca apelurile agentului vocal sa rămână rapide.
 */
export class MedsoftBusyService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly integrations: ClinicIntegrationsRepository) {}

  /**
   * MED-INTEG-005: intervalele libere declarate de MedSoft pentru medicul, ziua si LOCATIA cerute.
   * Fiecare locatie are propria conexiune API; daca locatia nu are MedSoft configurat (sau conexiunea
   * nu e activa), rezultatul este `null` -> locatia respectiva nu este blocata de MedSoft.
   */
  async freeIntervals(
    clinicId: number,
    medsoftDoctorId: number,
    dateIso: string,
    locationId: number,
  ): Promise<MedsoftBusyInterval[] | null> {
    const cheie = `${clinicId}:${locationId}:${medsoftDoctorId}:${dateIso}`;
    const acum = Date.now();
    const dinCache = this.cache.get(cheie);

    if (dinCache !== undefined && dinCache.expires_at > acum) {
      return dinCache.intervale;
    }

    const intervale = await this.load(clinicId, locationId, medsoftDoctorId, dateIso);
    this.cache.set(cheie, { expires_at: acum + CACHE_TTL_MS, intervale });

    return intervale;
  }

  private async load(
    clinicId: number,
    locationId: number,
    medsoftDoctorId: number,
    dateIso: string,
  ): Promise<MedsoftBusyInterval[] | null> {
    try {
      const conexiune = await this.integrations.find(clinicId, locationId, "medsoft");

      if (conexiune === null || !conexiune.is_active || conexiune.api_key_encrypted === null) {
        return null;
      }

      const apiKey = decrypt(conexiune.api_key_encrypted);

      if (apiKey === "" || (conexiune.client_path ?? "") === "") {
        return null;
      }

      const client = buildMedsoftClient({
        base_url: conexiune.base_url,
        client_path: conexiune.client_path,
        api_key: apiKey,
        // MED-SLOT-010: nu blocam agenda clinicii daca MedSoft raspunde greu.
        timeoutMs: SOFT_TIMEOUT_MS,
      });
      const libere = await client.doctorSchedule(medsoftDoctorId, dateIso, dateIso);

      return libere
        .filter((interval) => interval.is_available)
        .map((interval) => ({
          start_ms: new Date(interval.start_date_time).getTime(),
          end_ms: new Date(interval.end_date_time).getTime(),
        }))
        .filter((interval) => Number.isFinite(interval.start_ms) && Number.isFinite(interval.end_ms));
    } catch {
      // Fail-open: o problema la MedSoft nu trebuie sa blocheze agenda clinicii.
      return null;
    }
  }
}
