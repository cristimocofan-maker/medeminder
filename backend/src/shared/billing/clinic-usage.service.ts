import type { DatabaseClient } from "../types/database.types";
import {
  countSmsSegments,
  PRICE_KEYS,
  REPRICE_UNPRICED_EVENTS_QUERY,
  toBillableMinutes,
  type PriceKey,
  type UsageChannel,
  type UsageStatus,
  type UsageUnit,
} from "./clinic-usage.constants";

/**
 * MED-SAAS-001: registrul de consum al fiecarei clinici.
 *
 * Fiecare segment de SMS, mesaj de email, mesaj WhatsApp si minut de convorbire este
 * inregistrat o singura data (index unic pe provider + referinta), evaluat cu tariful
 * din `platform_pricing` si pastrat pentru raportul financiar al platformei.
 *
 * Serviciul nu arunca niciodata erori catre fluxul principal: o problema de
 * contorizare nu trebuie sa blocheze un SMS sau un apel.
 */

export interface RecordUsageInput {
  clinic_id: number;
  channel: UsageChannel;
  provider: string;
  quantity: number;
  unit: UsageUnit;
  price_key: PriceKey;
  status?: UsageStatus;
  reference_type?: string | null;
  reference_id?: string | null;
  occurred_at?: Date | string | null;
  metadata?: Record<string, unknown>;
  /** Tarif explicit (folosit cand furnizorul raporteaza deja costul exact). */
  unit_cost_override?: number | null;
}

interface PricingRow {
  price_key: string;
  unit_cost: string | number;
  currency: string;
}

const PRICING_CACHE_TTL_MS = 30_000;
const MAX_PROVIDER_LENGTH = 32;

/**
 * `clinic_settings.sms_provider_name` contine, la unele clinici, URL-ul gateway-ului
 * ("https://rest.smsense.com/rest/send_sms"), care depaseste lungimea coloanei
 * `provider` (varchar 32). Normalizam eticheta furnizorului ca evenimentul de consum
 * sa poata fi inregistrat.
 */
const PROVIDER_ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/smsense/i, "smsense"],
  [/elevenlabs/i, "elevenlabs"],
  [/telnyx/i, "telnyx"],
  [/twilio/i, "twilio"],
  [/whatsapp|meta/i, "whatsapp"],
  [/smtp|mail/i, "smtp"],
];

const normalizeProvider = (provider: string): string => {
  const raw = (provider ?? "").trim();

  if (raw === "") {
    return "unknown";
  }

  for (const [pattern, alias] of PROVIDER_ALIASES) {
    if (pattern.test(raw)) {
      return alias;
    }
  }

  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");

  return slug.slice(0, MAX_PROVIDER_LENGTH) === "" ? "unknown" : slug.slice(0, MAX_PROVIDER_LENGTH);
};

export class ClinicUsageService {
  private pricingCache: Map<string, { unit_cost: number; currency: string }> | null = null;
  private pricingCachedAt = 0;

  constructor(private readonly databaseClient: DatabaseClient) {}

  invalidatePricingCache(): void {
    this.pricingCache = null;
    this.pricingCachedAt = 0;
  }

  private async loadPricing(): Promise<Map<string, { unit_cost: number; currency: string }>> {
    const isFresh =
      this.pricingCache !== null && Date.now() - this.pricingCachedAt < PRICING_CACHE_TTL_MS;

    if (isFresh && this.pricingCache !== null) {
      return this.pricingCache;
    }

    const result = await this.databaseClient.query<PricingRow>(
      `SELECT price_key, unit_cost, currency FROM platform_pricing WHERE is_active = TRUE`,
    );
    const cache = new Map<string, { unit_cost: number; currency: string }>();

    for (const row of result.rows) {
      cache.set(row.price_key, {
        unit_cost: Number(row.unit_cost),
        currency: row.currency,
      });
    }

    this.pricingCache = cache;
    this.pricingCachedAt = Date.now();

    return cache;
  }

  /**
   * MED-SAAS-004: evalueaza evenimentele inregistrate cand tarifele erau inca 0,
   * folosind tarifele actuale. Randurile deja evaluate nu sunt atinse.
   * Returneaza numarul de evenimente corectate.
   */
  async repriceUnpricedEvents(): Promise<number> {
    const result = await this.databaseClient.query(REPRICE_UNPRICED_EVENTS_QUERY);

    if (result.rowCount > 0) {
      this.invalidatePricingCache();
    }

    return result.rowCount;
  }

  /**
   * Inregistreaza un eveniment de consum. Deduplicarea se face pe
   * (provider, reference_type, reference_id) pentru a nu factura de doua ori acelasi lucru.
   */
  async record(input: RecordUsageInput): Promise<void> {
    try {
      const pricing = await this.loadPricing();
      const price = pricing.get(input.price_key);
      const unitCost =
        input.unit_cost_override !== null && input.unit_cost_override !== undefined
          ? input.unit_cost_override
          : (price?.unit_cost ?? 0);
      const currency = price?.currency ?? "RON";
      const quantity = Number.isFinite(input.quantity) ? Math.max(input.quantity, 0) : 0;
      const status: UsageStatus = input.status ?? "billable";
      const amount = status === "billable" ? Number((quantity * unitCost).toFixed(4)) : 0;

      await this.databaseClient.query(
        `INSERT INTO clinic_usage_events (
           clinic_id, channel, provider, quantity, unit, unit_cost, amount, currency,
           status, reference_type, reference_id, occurred_at, metadata
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, COALESCE($12::timestamptz, now()), $13::jsonb)
         ON CONFLICT DO NOTHING`,
        [
          input.clinic_id,
          input.channel,
          normalizeProvider(input.provider),
          quantity,
          input.unit,
          unitCost,
          amount,
          currency,
          status,
          input.reference_type ?? null,
          input.reference_id ?? null,
          input.occurred_at ?? null,
          JSON.stringify(input.metadata ?? {}),
        ],
      );
    } catch (error) {
      console.error(
        JSON.stringify({
          tag: "usage-record-failed",
          clinic_id: input.clinic_id,
          channel: input.channel,
          provider: input.provider,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }

  /** SMS: numara segmentele reale ale mesajului trimis. */
  async recordSms(input: {
    clinic_id: number;
    provider: string;
    message: string;
    status: "sent" | "failed" | "pending" | string;
    sms_id: string | number;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    const segments = countSmsSegments(input.message);
    const isBillable = input.status === "sent";

    await this.record({
      clinic_id: input.clinic_id,
      channel: "sms",
      provider: input.provider === "" ? "sms" : input.provider,
      quantity: isBillable ? segments : 0,
      unit: "segment",
      price_key: PRICE_KEYS.smsSegment,
      status: isBillable ? "billable" : "failed",
      reference_type: "sms_history",
      reference_id: String(input.sms_id),
      metadata: { ...input.metadata, segments, provider_status: input.status },
    });
  }

  /** Email: un mesaj trimis cu succes. */
  async recordEmail(input: {
    clinic_id: number;
    message_id: string | number;
    provider?: string;
    sent: boolean;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.record({
      clinic_id: input.clinic_id,
      channel: "email",
      provider: input.provider ?? "smtp",
      quantity: input.sent ? 1 : 0,
      unit: "message",
      price_key: PRICE_KEYS.emailMessage,
      status: input.sent ? "billable" : "failed",
      reference_type: "message",
      reference_id: String(input.message_id),
      metadata: input.metadata ?? {},
    });
  }
}

let clinicUsageServiceInstance: ClinicUsageService | null = null;

/** Initializeaza instanta globala folosita de fluxurile aplicatiei (SMS worker, email, voce). */
export const initClinicUsageService = (databaseClient: DatabaseClient): ClinicUsageService => {
  clinicUsageServiceInstance = new ClinicUsageService(databaseClient);

  return clinicUsageServiceInstance;
};

export const getClinicUsageService = (): ClinicUsageService | null => clinicUsageServiceInstance;
