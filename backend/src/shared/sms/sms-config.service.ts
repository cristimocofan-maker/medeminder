import { decrypt, encrypt } from "../crypto/encryption";
import type { DatabaseClient } from "../types/database.types";

/**
 * MED-SAAS-004: gateway-ul SMS este o setare de PLATFORMA.
 *
 * Credentialele (un singur cont Smsense) sunt aceleasi pentru toate clinicile, deci sunt
 * pastrate o singura data in `platform_settings`, cu valorile sensibile criptate.
 * O clinica poate avea un override propriu (cont separat): daca randul din `clinic_settings`
 * are provider + credentiale complete, acela are prioritate.
 *
 * Ordinea de rezolvare: override clinica -> setarea platformei -> variabile de mediu
 * (`SMS_PROVIDER` / `SMS_API_BASE_URL` / `SMS_USERNAME` / `SMS_PASSWORD` / `SMS_TOKEN` /
 * `SMS_SENDER`) -> `none`. Fara nicio configurare, trimiterea nu mai este simulata ca „sent".
 */

export const PLATFORM_SMS_KEYS = {
  provider: "sms.provider_name",
  sender: "sms.sender_name",
  username: "sms.username",
  password: "sms.password",
  token: "sms.token",
} as const;

export type SmsConfigSource = "clinic" | "platform" | "environment" | "none";

export interface PlatformSmsConfig {
  provider_name: string;
  sender_name: string;
  username: string;
  password: string;
  token: string;
  is_configured: boolean;
  updated_at: string | null;
}

export interface PlatformSmsConfigInput {
  provider_name: string;
  sender_name: string;
  username: string;
  /** Gol/null = pastreaza parola existenta. */
  password?: string | null;
  /** Gol/null = pastreaza tokenul existent. */
  token?: string | null;
}

/** Ce poate suprascrie o clinica (fara sa expunem vreodata secretele in API). */
export interface ClinicSmsOverride {
  provider_name: string;
  sender_name: string;
  username: string;
  password_present: boolean;
  token_present: boolean;
  has_credentials: boolean;
  patient_action_base_path: string;
}

export interface ResolvedSmsConfig {
  clinic_id: number;
  provider_name: string;
  sender_name: string;
  username: string;
  password: string;
  token: string;
  patient_action_base_path: string;
  source: SmsConfigSource;
  is_configured: boolean;
  clinic_override: ClinicSmsOverride;
  platform: PlatformSmsConfig;
}

interface PlatformSettingRow {
  setting_key: string;
  setting_value: string | null;
  updated_at: string | Date;
}

interface ClinicSmsRow {
  sms_provider_name: string | null;
  sms_sender_name: string | null;
  sms_username: string | null;
  sms_password: string | null;
  sms_token: string | null;
  sms_patient_action_base_path: string | null;
}

interface SmsLayer {
  provider_name: string;
  sender_name: string;
  username: string;
  password: string;
  token: string;
  patient_action_base_path: string;
}

const clean = (value: string | null | undefined): string => (value ?? "").trim();

const readSecret = (value: string | null | undefined): string =>
  value === null || value === undefined || value === "" ? "" : decrypt(value);

/** Un gateway e utilizabil doar daca are provider SI credentiale (user+parola sau token). */
export const isSmsLayerConfigured = (layer: {
  provider_name: string;
  username: string;
  password: string;
  token: string;
}): boolean =>
  layer.provider_name !== "" && ((layer.username !== "" && layer.password !== "") || layer.token !== "");

export class SmsConfigService {
  constructor(private readonly databaseClient: DatabaseClient) {}

  private async readClinicLayer(clinicId: number): Promise<SmsLayer> {
    const result = await this.databaseClient.query<ClinicSmsRow>(
      `SELECT sms_provider_name, sms_sender_name, sms_username, sms_password, sms_token,
              sms_patient_action_base_path
         FROM clinic_settings
        WHERE clinic_id = $1
        LIMIT 1`,
      [clinicId],
    );
    const row = result.rows[0] ?? null;

    return {
      provider_name: clean(row?.sms_provider_name),
      sender_name: clean(row?.sms_sender_name),
      username: clean(row?.sms_username),
      password: readSecret(row?.sms_password),
      token: readSecret(row?.sms_token),
      patient_action_base_path: clean(row?.sms_patient_action_base_path) || "/pacient/sms",
    };
  }

  /** Override-ul clinicii, fara secrete (pentru API-ul de platforma). */
  async getClinicOverride(clinicId: number): Promise<ClinicSmsOverride> {
    const layer = await this.readClinicLayer(clinicId);

    return {
      provider_name: layer.provider_name,
      sender_name: layer.sender_name,
      username: layer.username,
      password_present: layer.password !== "",
      token_present: layer.token !== "",
      has_credentials: isSmsLayerConfigured(layer),
      patient_action_base_path: layer.patient_action_base_path,
    };
  }

  /**
   * Setarile globale de SMS (cu secretele decriptate; se folosesc doar pe server).
   */
  async getPlatformConfig(): Promise<PlatformSmsConfig> {
    const result = await this.databaseClient.query<PlatformSettingRow>(
      `SELECT setting_key, setting_value, updated_at
         FROM platform_settings
        WHERE setting_key = ANY($1::text[])`,
      [Object.values(PLATFORM_SMS_KEYS)],
    );
    const rows = new Map(result.rows.map((row) => [row.setting_key, row]));
    const value = (key: string): string => clean(rows.get(key)?.setting_value);
    const providerName = value(PLATFORM_SMS_KEYS.provider);
    const username = value(PLATFORM_SMS_KEYS.username);
    const password = readSecret(rows.get(PLATFORM_SMS_KEYS.password)?.setting_value);
    const token = readSecret(rows.get(PLATFORM_SMS_KEYS.token)?.setting_value);
    const updatedAt = result.rows.reduce<string | null>((latest, row) => {
      const stamp = row.updated_at === null ? null : new Date(row.updated_at).toISOString();

      if (stamp === null) {
        return latest;
      }

      return latest === null || stamp > latest ? stamp : latest;
    }, null);

    return {
      provider_name: providerName,
      sender_name: value(PLATFORM_SMS_KEYS.sender),
      username,
      password,
      token,
      is_configured: isSmsLayerConfigured({ provider_name: providerName, username, password, token }),
      updated_at: updatedAt,
    };
  }

  /** Salveaza setarile globale; parola/token goale pastreaza valorile existente. */
  async savePlatformConfig(input: PlatformSmsConfigInput): Promise<PlatformSmsConfig> {
    const entries: Array<[string, string]> = [
      [PLATFORM_SMS_KEYS.provider, input.provider_name.trim()],
      [PLATFORM_SMS_KEYS.sender, input.sender_name.trim()],
      [PLATFORM_SMS_KEYS.username, input.username.trim()],
    ];
    const password = (input.password ?? "").trim();
    const token = (input.token ?? "").trim();

    if (password !== "") {
      entries.push([PLATFORM_SMS_KEYS.password, encrypt(password)]);
    }

    if (token !== "") {
      entries.push([PLATFORM_SMS_KEYS.token, encrypt(token)]);
    }

    for (const [key, value] of entries) {
      await this.databaseClient.query(
        `INSERT INTO platform_settings (setting_key, setting_value, updated_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP)
         ON CONFLICT (setting_key)
         DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = CURRENT_TIMESTAMP`,
        [key, value],
      );
    }

    return this.getPlatformConfig();
  }

  private environmentLayer(): SmsLayer {
    return {
      provider_name: clean(process.env.SMS_PROVIDER) || clean(process.env.SMS_API_BASE_URL),
      sender_name: clean(process.env.SMS_SENDER),
      username: clean(process.env.SMS_USERNAME),
      password: clean(process.env.SMS_PASSWORD),
      token: clean(process.env.SMS_TOKEN),
      patient_action_base_path: "/pacient/sms",
    };
  }

  /**
   * Configurarea efectiva pentru o clinica: override -> platforma -> mediu -> none.
   * `source` spune de unde vine, ca platforma sa vada cine „plateste" SMS-urile.
   */
  async resolveForClinic(clinicId: number): Promise<ResolvedSmsConfig> {
    const clinic = await this.readClinicLayer(clinicId);
    const platform = await this.getPlatformConfig();
    const environment = this.environmentLayer();
    const clinicOverride = await this.getClinicOverride(clinicId);
    const senderFallback = clinic.sender_name || platform.sender_name || environment.sender_name;
    const base = {
      clinic_id: clinicId,
      patient_action_base_path: clinic.patient_action_base_path,
      clinic_override: clinicOverride,
      platform,
    };

    if (isSmsLayerConfigured(clinic)) {
      return {
        ...base,
        provider_name: clinic.provider_name,
        sender_name: senderFallback,
        username: clinic.username,
        password: clinic.password,
        token: clinic.token,
        source: "clinic",
        is_configured: true,
      };
    }

    if (isSmsLayerConfigured(platform)) {
      return {
        ...base,
        provider_name: platform.provider_name,
        sender_name: senderFallback,
        username: platform.username,
        password: platform.password,
        token: platform.token,
        source: "platform",
        is_configured: true,
      };
    }

    if (isSmsLayerConfigured(environment)) {
      return {
        ...base,
        provider_name: environment.provider_name,
        sender_name: senderFallback,
        username: environment.username,
        password: environment.password,
        token: environment.token,
        source: "environment",
        is_configured: true,
      };
    }

    return {
      ...base,
      provider_name: "",
      sender_name: senderFallback,
      username: "",
      password: "",
      token: "",
      source: "none",
      is_configured: false,
    };
  }
}
