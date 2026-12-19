import type { AuthContext } from "../../../shared/auth/auth.types";
import { AuthSessionService } from "../../../shared/auth/auth-session.service";
import { ValidationException } from "../../../shared/exceptions/validation.exception";
import { ResourceNotFoundException } from "../../../shared/exceptions/resource-not-found.exception";
import { ClinicUsageService } from "../../../shared/billing/clinic-usage.service";
import { USAGE_CHANNEL_LABELS, type UsageChannel } from "../../../shared/billing/clinic-usage.constants";
import { sendTransactionalEmail } from "../../../shared/email/email-sender";
import { SmsService } from "../../../shared/sms/sms.service";
import { SmsConfigService, type SmsConfigSource } from "../../../shared/sms/sms-config.service";
import { CHANNEL_TYPE_VALUES } from "../../../shared/enums/channel-type.enum";
import {
  OUTBOUND_ADDON_KEYS,
  REMINDER_SMS_TEMPLATE_KEYS,
} from "../../../shared/outbound/outbound.constants";
import { buildInvoiceEmailHtml } from "./invoice-document.service";
import { SuperadminRepository, type BillingUpsertPayload } from "../repositories/superadmin.repository";
import { listCallSummary } from "./call-summary.service";
import { VoiceUsageService } from "./voice-usage.service";
import type { PricingRefreshService } from "../../../shared/pricing/pricing-refresh.service";
import type { UsersService } from "../../users/services/users.service";
import type {
  ClinicDetailsRecord,
  ClinicListItemRecord,
  ClinicReadinessItem,
  ClinicReadinessView,
  ClinicView,
  FinancialReportView,
  PlatformOverviewView,
  SmsHistoryRecord,
  UsageChannelSummaryRecord,
  UsageChannelTotal,
} from "../types/superadmin.types";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** MED-SAAS-003: numere romanesti acceptate pentru testele de SMS. */
const ROMANIAN_PHONE_PATTERN = /^(\+40[0-9]{9}|0[0-9]{9})$/;

const matchesRomanianPhone = (value: string): boolean => ROMANIAN_PHONE_PATTERN.test(value.trim());

const toNumber = (value: string | number | null | undefined): number => {
  const numeric = typeof value === "number" ? value : Number(value ?? 0);

  return Number.isFinite(numeric) ? numeric : 0;
};

/** Rotunjire comerciala (half-up) pe 2 zecimale, fara erorile de virgula mobila. */
const roundMoney = (value: number): number => {
  const scalat = Number((value * 100).toFixed(6));

  return Math.round(scalat) / 100;
};

/** +40xxxxxxxxx din orice format romanesc (07xx, 0040, 40...). */
const normalizePhoneNumber = (value: string): string => {
  const cifre = value.replace(/\D/g, "");

  if (cifre === "") {
    return "";
  }

  if (cifre.startsWith("0040")) {
    return `+${cifre.slice(2)}`;
  }

  // MED-VOICE-ASSIGN-002: acceptam si numerele scrise fara „+” sau fara „0”.
  if (cifre.length === 10 && cifre.startsWith("0")) {
    return `+40${cifre.slice(1)}`;
  }

  if (cifre.length === 11 && cifre.startsWith("40")) {
    return `+${cifre}`;
  }

  if (cifre.length === 9) {
    return `+40${cifre}`;
  }

  if (cifre.startsWith("40")) {
    return `+${cifre}`;
  }

  return `+${cifre}`;
};

const todayInRomania = (): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest" }).format(new Date());

/** Perioada implicita: de la inceputul lunii pana azi (ora Romaniei). */
export const resolvePeriod = (from?: string, to?: string): { from: string; to: string } => {
  const today = todayInRomania();
  const resolvedTo = to !== undefined && DATE_PATTERN.test(to) ? to : today;
  const resolvedFrom = from !== undefined && DATE_PATTERN.test(from) ? from : `${resolvedTo.slice(0, 8)}01`;

  if (resolvedFrom > resolvedTo) {
    return { from: resolvedTo, to: resolvedFrom };
  }

  return { from: resolvedFrom, to: resolvedTo };
};

export interface CreateClinicInput {
  display_name: string;
  admin_email?: string;
  admin_password?: string;
  plan_name?: string;
  /** Abonamentul ales din lista (are prioritate fata de plan_name). */
  plan_id?: number;
  monthly_fee?: number;
  currency?: string;
  billing_contact_email?: string;
  /** MED-ONB-001: date pentru factura si pentru memento-uri. */
  legal_name?: string;
  address?: string;
  phone?: string;
  email?: string;
  registration_number?: string;
  location_name?: string;
  location_address?: string;
  location_city?: string;
  /** MED-ONB-002: administratorul din registrul-comert (apare pe contract). */
  legal_representative?: string;
}

export interface UpdateClinicInput {
  display_name?: string;
  is_active?: boolean;
  plan_name?: string;
  monthly_fee?: number;
  currency?: string;
  billing_contact_email?: string;
  billing_notes?: string;
  is_billing_active?: boolean;
  /** MED-REG-003: date legale editabile (si prin import din registrul de firme). */
  legal_name?: string;
  address?: string;
  phone?: string;
  email?: string;
  registration_number?: string;
  legal_representative?: string;
}

/** MED-VOICE-ASSIGN-001: agentul vocal si numarul alocat unei clinici. */
export interface UpdateClinicVoiceAgentInput {
  agent_id?: string;
  agent_name?: string;
  phone_number?: string;
  phone_number_id?: string;
  is_active?: boolean;
  notes?: string;
}

/**
 * MED-SAAS-004: override-ul unei clinici peste gateway-ul SMS al platformei.
 *
 * Gateway-ul (provider + credentiale) este o setare de platforma; per clinica se mai
 * editeaza doar expeditorul si calea linkurilor pentru pacient.
 */
export interface UpdateClinicSmsOverrideInput {
  sender_name?: string;
  patient_action_base_path?: string | null;
  /**
   * MED-TPL-001: sabloanele SMS ale clinicii (aceeasi sursa pe care o citeste worker-ul).
   * Cheie absenta = se pastreaza valoarea existenta; text gol/null = revine la textul implicit.
   */
  templates?: {
    confirmation?: string | null;
    reminder?: string | null;
    reschedule?: string | null;
    cancel?: string | null;
    follow_up?: string | null;
  };
  /** Sterge credentialele proprii ale clinicii (revine la gateway-ul platformei). */
  clear_clinic_credentials?: boolean;
}

/**
 * MED-SAAS-009: setarile tehnice ale clinicii (fus orar, canal implicit, memento, revenire).
 * Se vad si se schimba doar din platforma, pe clinica respectiva; aplicatia clinicii nu le afiseaza
 * (cererea utilizatorului, 19.12.2026: „orice setare tehnica se face din Platforma pe clinica respectiva”).
 */
export interface ClinicTechnicalSettingsView {
  clinic_id: number;
  timezone: string;
  default_channel_type: string;
  appointment_reminder_hours_before: number;
  follow_up_delay_days: number;
  updated_at: string | null;
}

export interface UpdateClinicTechnicalSettingsInput {
  timezone?: string;
  default_channel_type?: string;
  appointment_reminder_hours_before?: number;
  follow_up_delay_days?: number;
}

/** MED-SAAS-004: cum trimite SMS-urile o clinica (fara sa expunem vreodata secrete). */
export interface ClinicSmsGatewayView {
  clinic_id: number;
  source: SmsConfigSource;
  is_configured: boolean;
  provider_name: string;
  sender_name: string;
  patient_action_base_path: string;
  username_set: boolean;
  password_set: boolean;
  token_set: boolean;
  clinic_override_active: boolean;
  /** MED-TPL-001: sabloanele SMS ale clinicii (null = textul implicit al platformei). */
  templates: {
    confirmation: string | null;
    reminder: string | null;
    reschedule: string | null;
    cancel: string | null;
    follow_up: string | null;
  };
  platform: {
    provider_name: string;
    sender_name: string;
    is_configured: boolean;
    updated_at: string | null;
  };
}

/** MED-SAAS-004: setarile globale de SMS, asa cum le vede platforma. */
export interface PlatformSmsMessagingView {
  provider_name: string;
  sender_name: string;
  username: string;
  username_set: boolean;
  password_set: boolean;
  token_set: boolean;
  is_configured: boolean;
  updated_at: string | null;
}

export interface UpdatePlatformSmsMessagingInput {
  provider_name?: string;
  sender_name?: string;
  username?: string;
  /** Gol = pastreaza parola existenta. */
  password?: string | null;
  /** Gol = pastreaza tokenul existent. */
  token?: string | null;
}

/** MED-SAAS-004: rezultatul unui SMS de test trimis din platforma. */
export interface ClinicSmsTestResult {
  history_id: string | null;
  phone_number: string;
  message: string;
  status: string;
  sent_at: string;
  provider_response: string | null;
}

/** Serviciile care pot fi incluse intr-un abonament si alocate pe clinica. */
export const PLATFORM_SERVICES = [
  { key: "sms", label: "SMS" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "voice_agent", label: "Agent vocal" },
  { key: "email", label: "Email" },
] as const;

/**
 * MED-PRICING-003: tarife facturate de furnizor in RON (nu in USD).
 * Pentru acestea NU are sens conversia din curs: referinta USD rămâne goala, iar
 * recalculul zilnic le sare (vezi PricingRefreshService), deci valoarea editata
 * in platforma rămâne neschimbata indiferent de cursul zilei.
 * Smsense factureaza in lei (880 SMS = 162 lei net), deci SMS-ul este un astfel de tarif.
 */
export const RON_FIXED_PRICE_KEYS = new Set<string>(["sms_segment"]);

/**
 * MED-BILL-008: add-on-uri facturate pe volum (per programare), pe langa abonament.
 * Ele cresc cu numarul de programari, deci se vand separat de cotele abonamentului.
 * MED-SAAS-007: „outbound” in etichete - asa se recunosc imediat in fisa clinicii si in facturi
 * (confirmarea SMS pleaca spre pacient, apelul vocal suna pacientul).
 */
export const PLAN_ADDONS = [
  { key: "reminder_sms", label: "Confirmare + reminder SMS (outbound)", unit_label: "programare" },
  { key: "reminder_voice", label: "Apel vocal outbound (reconfirmare)", unit_label: "apel" },
  // MED-REMINDERS-003: intrerupatorul pentru APELUL AUTOMAT de reconfirmare, inainte de programare.
  // Nu se factureaza separat (minutele intra la add-on-ul de voce), deci ramane fara cota si fara pret:
  // este strict o stare pe clinica, afisata in acelasi bloc de outbound din platforma.
  { key: "reminder_voice_auto", label: "Apel automat de reconfirmare (inainte de programare)", unit_label: "apel automat", is_opt_in: true },
] as const;

export interface PlanAddonInput {
  included_units?: number;
  unit_price?: number;
  unit_label?: string;
  notes?: string;
  is_active?: boolean;
}

export interface PlanInput {
  plan_name: string;
  monthly_fee?: number;
  currency?: string;
  included_sms_segments?: number;
  included_whatsapp_messages?: number;
  included_voice_minutes?: number;
  included_email_messages?: number;
  /** Pret RON pe unitate pentru depasirea cotei (null/absent = tariful platformei). */
  overage_sms_segment_price?: number | null;
  overage_voice_minute_price?: number | null;
  overage_email_price?: number | null;
  overage_whatsapp_price?: number | null;
  includes_voice_agent?: boolean;
  description?: string;
  is_active?: boolean;
}

export class SuperadminService {
  constructor(
    private readonly repository: SuperadminRepository,
    private readonly usersService: UsersService,
    private readonly usageService: ClinicUsageService,
    private readonly voiceUsageService: VoiceUsageService,
    private readonly authSessionService: AuthSessionService,
    private readonly sessionExpiresInSeconds: number,
    private readonly pricingRefreshService: PricingRefreshService,
    private readonly smsConfigService: SmsConfigService,
  ) {}

  /** MED-SAAS-003: testul de SMS foloseste exact credentialele clinicii. */
  private smsService = new SmsService();


  private toClinicView(record: ClinicListItemRecord | ClinicDetailsRecord): ClinicView {
    const legal = "legal_name" in record ? record : null;

    return {
      clinic_id: record.clinic_id,
      display_name: record.display_name,
      is_active: record.is_active,
      created_at: record.created_at,
      legal_name: legal === null ? "" : (legal.legal_name ?? ""),
      registration_number: legal === null ? "" : (legal.registration_number ?? ""),
      legal_representative: legal === null ? "" : (legal.legal_representative ?? ""),
      address: legal === null ? "" : (legal.address ?? ""),
      phone: legal === null ? "" : (legal.phone ?? ""),
      email: legal === null ? "" : (legal.email ?? ""),
      plan_name: record.plan_name,
      monthly_fee: toNumber(record.monthly_fee),
      currency: record.currency,
      is_billing_active: record.is_billing_active,
      billing_contact_email: record.billing_contact_email,
      billing_notes: "billing_notes" in record ? record.billing_notes : "",
      doctors_count: record.doctors_count,
      specializations_count: record.specializations_count,
      users_count: record.users_count,
      patients_count: record.patients_count,
      appointments_total: record.appointments_total,
      appointments_period: record.appointments_period,
      appointments_next_30_days: record.appointments_next_30_days,
      usage_amount_period: toNumber(record.usage_amount_period),
      usage_amount_month: toNumber(record.usage_amount_month),
      usage_amount_total: toNumber(record.usage_amount_total),
      last_usage_at: record.last_usage_at,
      voice_agent_id: record.voice_agent_id ?? "",
      voice_agent_name: record.voice_agent_name ?? "",
      voice_phone_number: record.voice_phone_number ?? "",
      voice_phone_number_id: record.voice_phone_number_id ?? "",
      voice_agent_active: Boolean(record.voice_agent_active),
      voice_enabled: Boolean(record.voice_enabled),
    };
  }

  private buildChannelTotals(rows: UsageChannelSummaryRecord[]): UsageChannelTotal[] {
    const totals = new Map<string, UsageChannelTotal>();

    for (const row of rows) {
      const billableEvents = toNumber(row.billable_events ?? row.events);
      const existing = totals.get(row.channel) ?? {
        channel: row.channel,
        channel_label: USAGE_CHANNEL_LABELS[row.channel as UsageChannel] ?? row.channel,
        quantity: 0,
        amount: 0,
        events: 0,
        count: 0,
        failed_events: 0,
        providers: [],
      };

      existing.amount += toNumber(row.amount);
      existing.events += row.events;
      existing.count += billableEvents;
      existing.failed_events += row.events - billableEvents;
      existing.providers.push({
        provider: row.provider,
        quantity: toNumber(row.quantity),
        amount: toNumber(row.amount),
        events: row.events,
        count: billableEvents,
      });

      totals.set(row.channel, existing);
    }

    // MED-SAAS-004: la voce, fiecare convorbire scrie cate un rand per furnizor
    // (ElevenLabs = agentul, Telnyx = terminarea apelului), cu ACELEASI minute.
    // Minutele se afiseaza o singura data (maximul), iar costul ramane suma reala
    // a furnizorilor. Numarul de convorbiri = randurile unui singur furnizor.
    return Array.from(totals.values()).map((item) => {
      const esteVoce = item.channel.startsWith("voice");
      const quantity = esteVoce
        ? item.providers.reduce((maxim, provider) => Math.max(maxim, provider.quantity), 0)
        : item.providers.reduce((suma, provider) => suma + provider.quantity, 0);
      const conversations = esteVoce
        ? item.providers.reduce((maxim, provider) => Math.max(maxim, provider.count), 0)
        : undefined;

      return {
        ...item,
        quantity,
        // la voce numaram convorbirile, la SMS/email numarul de mesaje facturate
        count: esteVoce ? (conversations ?? 0) : item.count,
        conversations,
        amount: roundMoney(item.amount),
      };
    });
  }

  private async getUnconfiguredPrices(): Promise<string[]> {
    const pricing = await this.repository.listPricing();

    return pricing
      .filter((price) => price.is_active && toNumber(price.unit_cost) === 0 && price.price_key !== "email_message")
      .map((price) => price.label);
  }

  private actorContext(actor: AuthContext, clinicId: number): AuthContext {
    return { ...actor, clinic_id: clinicId, is_super_admin: true };
  }

  /**
   * MED-CALLS-002: sumarul apelurilor vocale + urmarirea (programare, SMS, reminder, callback).
   */
  async callsSummary(from: string, to: string, page: number, pageSize: number) {
    return listCallSummary(from, to, page, pageSize, (appointmentIds) =>
      this.repository.listCallTracking(appointmentIds));
  }

  async overview(actor: AuthContext, from?: string, to?: string): Promise<PlatformOverviewView> {
    const period = resolvePeriod(from, to);
    const [totals, channels, clinics, unconfigured, invoiceSummary] = await Promise.all([
      this.repository.getOverviewTotals(period.from, period.to),
      this.repository.getPlatformChannelSummary(period.from, period.to),
      this.repository.listClinics(period.from, period.to),
      this.getUnconfiguredPrices(),
      this.repository.getPlatformInvoiceSummary(),
    ]);

    return {
      from: period.from,
      to: period.to,
      currency: clinics[0]?.currency ?? "RON",
      totals: {
        clinics_total: totals.clinics_total,
        clinics_active: totals.clinics_active,
        patients_total: totals.patients_total,
        doctors_total: totals.doctors_total,
        users_total: totals.users_total,
        appointments_period: totals.appointments_period,
        sms_period: totals.sms_period,
        calls_period: totals.calls_period,
        usage_period: roundMoney(toNumber(totals.usage_period)),
        usage_month: roundMoney(toNumber(totals.usage_month)),
        monthly_recurring_revenue: roundMoney(toNumber(totals.monthly_recurring_revenue)),
        invoices_outstanding: roundMoney(toNumber(invoiceSummary.outstanding)),
        invoices_paid_total: roundMoney(toNumber(invoiceSummary.paid_total)),
        invoices_outstanding_count: invoiceSummary.outstanding_count,
        invoices_overdue_count: invoiceSummary.overdue_count,
      },
      channels: this.buildChannelTotals(channels),
      clinics: clinics.map((clinic) => this.toClinicView(clinic)),
      unconfigured_prices: unconfigured,
    };
  }

  async listClinics(from?: string, to?: string): Promise<{ from: string; to: string; clinics: ClinicView[] }> {
    const period = resolvePeriod(from, to);
    const clinics = await this.repository.listClinics(period.from, period.to);

    return { from: period.from, to: period.to, clinics: clinics.map((clinic) => this.toClinicView(clinic)) };
  }

  /** Raport de consum la nivel de platforma (toate clinicile), pe canale si pe zile. */
  async usageReport(from?: string, to?: string): Promise<unknown> {
    const period = resolvePeriod(from, to);
    const [channels, daily, clinics, pricing] = await Promise.all([
      this.repository.getPlatformChannelSummary(period.from, period.to),
      this.repository.getPlatformDailySummary(period.from, period.to),
      this.repository.listClinics(period.from, period.to),
      this.repository.listPricing(),
    ]);
    const channelTotals = this.buildChannelTotals(channels);
    // Totalul se rotunjeste o singura data, din sumele reale ale evenimentelor, ca sa fie
    // identic cu cifra din dashboard si din pagina clinicii (suma cardurilor rotunjite
    // poate diferi cu un ban).
    const usageTotal = roundMoney(channels.reduce((sum, row) => sum + toNumber(row.amount), 0));
    const unconfigured = pricing
      .filter((price) => price.is_active && toNumber(price.unit_cost) === 0 && price.price_key !== "email_message")
      .map((price) => price.label);

    return {
      from: period.from,
      to: period.to,
      currency: clinics.length > 0 ? clinics[0].currency : "RON",
      usage_total: usageTotal,
      channels: channelTotals,
      daily: daily.map((row) => ({
        day: row.day,
        channel: row.channel,
        quantity: toNumber(row.quantity),
        amount: roundMoney(toNumber(row.amount)),
        events: row.events,
      })),
      clinics: clinics
        .map((clinic) => this.toClinicView(clinic))
        .sort((left, right) => right.usage_amount_period - left.usage_amount_period),
      unconfigured_prices: unconfigured,
    };
  }

  async getClinic(clinicId: number, from?: string, to?: string): Promise<ClinicView> {
    const period = resolvePeriod(from, to);
    const clinic = await this.repository.getClinic(clinicId, period.from, period.to);

    if (clinic === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    return this.toClinicView(clinic);
  }

  /**
   * Salveaza agentul vocal (ElevenLabs) si numarul de telefon alocat clinicii.
   * Sunt acceptate doar agentii/numeralele introduse de administratorul platformei;
   * daca un camp lipseste, valoarea existenta rămâne neschimbata.
   */
  async updateClinicVoiceAgent(
    clinicId: number,
    input: UpdateClinicVoiceAgentInput,
    authContext: AuthContext,
  ): Promise<ClinicView> {
    const clinic = await this.repository.getClinic(clinicId, resolvePeriod().from, resolvePeriod().to);

    if (clinic === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    // MED-VOICE-ASSIGN-002: campurile goale păstreaza valoarea salvata (inainte, un camp
    // lasat gol stergea numarul/ID-ul numarului clinicii).
    const agentId = (input.agent_id ?? clinic.voice_agent_id ?? "").trim();
    const agentName = (input.agent_name ?? clinic.voice_agent_name ?? "").trim();
    const phoneNumberInput = (input.phone_number ?? "").trim();
    const phoneNumber = normalizePhoneNumber(
      phoneNumberInput === "" ? clinic.voice_phone_number ?? "" : phoneNumberInput,
    );
    const phoneNumberIdInput = (input.phone_number_id ?? "").trim();
    const phoneNumberId = (
      phoneNumberIdInput === "" ? clinic.voice_phone_number_id ?? "" : phoneNumberIdInput
    ).trim();

    if (agentId !== "" && !/^agent_[A-Za-z0-9]{8,64}$/.test(agentId)) {
      throw new ValidationException("Identificatorul agentului nu are formatul ElevenLabs (agent_...).", "agent_id");
    }

    if (phoneNumber !== "" && !/^\+40[0-9]{9}$/.test(phoneNumber)) {
      throw new ValidationException(
        "Numarul de telefon trebuie sa fie in format +40xxxxxxxxx (ex. +40351060014).",
        "phone_number",
      );
    }

    // MED-BILL-009: bifa "Agent vocal" din abonament chiar conteaza - daca abonamentul nu
    // include agentul vocal, acesta nu poate fi activat pe clinica.
    if (input.is_active === true) {
      const planId = (await this.repository.listClinicServices()).find((row) => Number(row.clinic_id) === clinicId)?.plan_id;
      const plan =
        planId === undefined || Number(planId) === 0
          ? undefined
          : (await this.repository.listPlans()).find((item) => Number(item.plan_id) === Number(planId));

      if (plan !== undefined && !plan.includes_voice_agent) {
        throw new ValidationException(
          `Abonamentul "${plan.plan_name}" nu include agent vocal. Bifeaza "Include agent vocal" in abonament sau schimba abonamentul.`,
          "is_active",
        );
      }
    }

    if (phoneNumberId !== "" && !/^phnum_[A-Za-z0-9]{8,64}$/.test(phoneNumberId)) {
      throw new ValidationException("Identificatorul numarului nu are formatul ElevenLabs (phnum_...).", "phone_number_id");
    }

    await this.repository.upsertClinicVoiceAgent(
      clinicId,
      {
        provider: "elevenlabs",
        agent_id: agentId === "" ? null : agentId,
        agent_name: agentName === "" ? null : agentName,
        phone_number: phoneNumber === "" ? null : phoneNumber,
        phone_number_id: phoneNumberId === "" ? null : phoneNumberId,
        is_active: input.is_active ?? Boolean(clinic.voice_agent_active),
        notes: (input.notes ?? "").trim() === "" ? null : (input.notes as string).trim(),
      },
      authContext.user_id,
    );

    return this.getClinic(clinicId);
  }

  /**
   * MED-SAAS-009: setarile tehnice ale clinicii, asa cum le vede platforma.
   * Valorile de baza (cand clinica nu are rand in `clinic_settings`) sunt exact cele cu care il
   * creeaza `superadminCreateClinicSettingsQuery`: 'Europe/Bucharest', 'SMS', 24, 7.
   */
  async getClinicTechnicalSettings(clinicId: number): Promise<ClinicTechnicalSettingsView> {
    if (!(await this.repository.clinicExists(clinicId))) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    const row = await this.repository.getClinicTechnicalSettings(clinicId);
    const canalBrut = String(row?.default_channel_type ?? "SMS").trim();
    const canal =
      CHANNEL_TYPE_VALUES.find((item) => item.toLowerCase() === canalBrut.toLowerCase()) ?? "SMS";

    return {
      clinic_id: clinicId,
      timezone: row?.timezone ?? "Europe/Bucharest",
      default_channel_type: canal,
      appointment_reminder_hours_before: Number(row?.appointment_reminder_hours_before ?? 24),
      follow_up_delay_days: Number(row?.follow_up_delay_days ?? 7),
      updated_at: row?.updated_at ?? null,
    };
  }

  /**
   * MED-SAAS-009: salveaza setarile tehnice ale clinicii. Aceleasi reguli ca vechiul ecran al
   * clinicii (`clinic-settings.validator.ts`): timezone 1..100 caractere, canal WhatsApp/SMS/Email,
   * memento 1..168 ore, revenire 0..365 zile.
   */
  async updateClinicTechnicalSettings(
    clinicId: number,
    input: UpdateClinicTechnicalSettingsInput,
  ): Promise<ClinicTechnicalSettingsView> {
    const curent = await this.getClinicTechnicalSettings(clinicId);
    const timezone = String(input.timezone ?? curent.timezone).trim();

    if (timezone === "") {
      throw new ValidationException("Fusul orar (timezone) este obligatoriu.", "timezone");
    }

    if (timezone.length > 100) {
      throw new ValidationException("Fusul orar poate avea cel mult 100 de caractere.", "timezone");
    }

    const canalBrut = String(input.default_channel_type ?? curent.default_channel_type).trim();
    const canal = CHANNEL_TYPE_VALUES.find((item) => item === canalBrut);

    if (canal === undefined) {
      throw new ValidationException(
        "Canalul implicit trebuie sa fie WhatsApp, SMS sau Email.",
        "default_channel_type",
      );
    }

    const ore = Number(input.appointment_reminder_hours_before ?? curent.appointment_reminder_hours_before);

    if (!Number.isInteger(ore) || ore < 1 || ore > 168) {
      throw new ValidationException(
        "Mementoul se trimite cu 1-168 de ore inainte (numar intreg).",
        "appointment_reminder_hours_before",
      );
    }

    const zile = Number(input.follow_up_delay_days ?? curent.follow_up_delay_days);

    if (!Number.isInteger(zile) || zile < 0 || zile > 365) {
      throw new ValidationException(
        "Revenirea se programeaza la 0-365 de zile (numar intreg).",
        "follow_up_delay_days",
      );
    }

    const salvat = await this.repository.updateClinicTechnicalSettings(clinicId, {
      timezone,
      default_channel_type: canal,
      appointment_reminder_hours_before: ore,
      follow_up_delay_days: zile,
    });
    const canalSalvat = String(salvat.default_channel_type ?? canal);

    return {
      clinic_id: clinicId,
      timezone: salvat.timezone,
      default_channel_type:
        CHANNEL_TYPE_VALUES.find((item) => item.toLowerCase() === canalSalvat.toLowerCase()) ?? canal,
      appointment_reminder_hours_before: Number(salvat.appointment_reminder_hours_before),
      follow_up_delay_days: Number(salvat.follow_up_delay_days),
      updated_at: salvat.updated_at ?? null,
    };
  }

  /**
   * MED-SAAS-004: cum trimite SMS-urile o clinica. Gateway-ul vine de la platforma
   * (sau din override-ul clinicii); aici se vad doar expeditorul si starea credentialelor.
   */
  async getClinicSmsGateway(clinicId: number): Promise<ClinicSmsGatewayView> {
    if (!(await this.repository.clinicExists(clinicId))) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    const resolved = await this.smsConfigService.resolveForClinic(clinicId);
    const templates = await this.repository.getClinicSmsTemplates(clinicId);

    return {
      clinic_id: clinicId,
      source: resolved.source,
      is_configured: resolved.is_configured,
      provider_name: resolved.provider_name,
      sender_name: resolved.sender_name,
      patient_action_base_path: resolved.patient_action_base_path,
      username_set: resolved.username !== "",
      password_set: resolved.password !== "",
      token_set: resolved.token !== "",
      clinic_override_active: resolved.source === "clinic",
      templates: {
        confirmation: templates === null ? null : templates.template_confirmation,
        reminder: templates === null ? null : templates.template_reminder,
        reschedule: templates === null ? null : templates.template_reschedule,
        cancel: templates === null ? null : templates.template_cancel,
        follow_up: templates === null ? null : templates.template_follow_up,
      },
      platform: {
        provider_name: resolved.platform.provider_name,
        sender_name: resolved.platform.sender_name,
        is_configured: resolved.platform.is_configured,
        updated_at: resolved.platform.updated_at,
      },
    };
  }

  /** Salveaza doar override-ul clinicii (expeditor + calea linkurilor de pacient). */
  async updateClinicSmsGateway(clinicId: number, input: UpdateClinicSmsOverrideInput): Promise<ClinicSmsGatewayView> {
    const current = await this.getClinicSmsGateway(clinicId);
    const senderName = (input.sender_name ?? current.sender_name).trim();
    const basePath = (input.patient_action_base_path ?? current.patient_action_base_path).trim();

    if (senderName !== "" && !/^[A-Za-z0-9 .-]{1,11}$/.test(senderName)) {
      throw new ValidationException(
        "Expeditorul SMS accepta maxim 11 caractere (litere, cifre, spatiu, punct, cratima).",
        "sender_name",
      );
    }

    // MED-TPL-001: sabloanele SMS se editeaza tot de aici (Platforma > Setari platforma), ca sa fie
    // o singura sursa de adevar. Cheie absenta = pastreaza; text gol = revine la textul implicit.
    const resolveTemplate = (value: string | null | undefined, fallback: string | null): string | null => {
      if (value === undefined) {
        return fallback;
      }

      return value === null || value.trim() === "" ? null : value;
    };
    const currentTemplates = await this.repository.getClinicSmsTemplates(clinicId);
    const templates = input.templates;

    await this.repository.ensureClinicSettings(clinicId);
    await this.repository.updateClinicSmsOverride(clinicId, {
      sender_name: senderName === "" ? null : senderName,
      patient_action_base_path: basePath === "" ? null : basePath,
      template_confirmation: resolveTemplate(templates?.confirmation, currentTemplates?.template_confirmation ?? null),
      template_reminder: resolveTemplate(templates?.reminder, currentTemplates?.template_reminder ?? null),
      template_reschedule: resolveTemplate(templates?.reschedule, currentTemplates?.template_reschedule ?? null),
      template_cancel: resolveTemplate(templates?.cancel, currentTemplates?.template_cancel ?? null),
      template_follow_up: resolveTemplate(templates?.follow_up, currentTemplates?.template_follow_up ?? null),
    });

    if (input.clear_clinic_credentials === true) {
      await this.repository.clearClinicSmsCredentials(clinicId);
    }

    return this.getClinicSmsGateway(clinicId);
  }

  /** MED-SAAS-004: setarile globale de SMS (secretele nu ies niciodata din server). */
  async getPlatformSmsMessaging(): Promise<PlatformSmsMessagingView> {
    const platform = await this.smsConfigService.getPlatformConfig();

    return {
      provider_name: platform.provider_name,
      sender_name: platform.sender_name,
      username: platform.username,
      username_set: platform.username !== "",
      password_set: platform.password !== "",
      token_set: platform.token !== "",
      is_configured: platform.is_configured,
      updated_at: platform.updated_at,
    };
  }

  /** Salveaza gateway-ul SMS global, folosit implicit de toate clinicile. */
  async updatePlatformSmsMessaging(input: UpdatePlatformSmsMessagingInput): Promise<PlatformSmsMessagingView> {
    const current = await this.smsConfigService.getPlatformConfig();
    const providerName = (input.provider_name ?? current.provider_name).trim();
    const senderName = (input.sender_name ?? current.sender_name).trim();
    const username = (input.username ?? current.username).trim();
    const password = input.password === undefined || input.password === null ? "" : input.password.trim();
    const token = input.token === undefined || input.token === null ? "" : input.token.trim();
    const hasCredentials =
      (username !== "" && (password !== "" || current.password !== "")) || token !== "" || current.token !== "";

    if (providerName !== "" && !hasCredentials) {
      throw new ValidationException("Completeaza user + parola sau tokenul gateway-ului SMS.", "username");
    }

    if (senderName !== "" && !/^[A-Za-z0-9 .-]{1,11}$/.test(senderName)) {
      throw new ValidationException(
        "Expeditorul SMS implicit accepta maxim 11 caractere (litere, cifre, spatiu, punct, cratima).",
        "sender_name",
      );
    }

    await this.smsConfigService.savePlatformConfig({
      provider_name: providerName,
      sender_name: senderName,
      username,
      password: password === "" ? null : password,
      token: token === "" ? null : token,
    });

    return this.getPlatformSmsMessaging();
  }

  /** MED-SAAS-004: SMS de test cu gateway-ul global (nu atinge istoricul niciunei clinici). */
  async sendPlatformTestSms(input: { phone_number: string; message: string }): Promise<ClinicSmsTestResult> {
    const platform = await this.smsConfigService.getPlatformConfig();
    const phoneNumber = input.phone_number.trim();
    const message = input.message.trim();

    if (!matchesRomanianPhone(phoneNumber)) {
      throw new ValidationException(
        "Numarul de telefon trebuie sa fie in format +40xxxxxxxxx sau 07xxxxxxxx.",
        "phone_number",
      );
    }

    if (message === "") {
      throw new ValidationException("Mesajul de test nu poate fi gol.", "message");
    }

    if (!platform.is_configured) {
      throw new ValidationException(
        "Gateway-ul SMS al platformei nu este configurat (provider + credentiale).",
        "provider_name",
      );
    }

    const sendResult = await this.smsService.sendSmsViaProvider(phoneNumber, message, {
      token: platform.token === "" ? undefined : platform.token,
      username: platform.username === "" ? undefined : platform.username,
      password: platform.password === "" ? undefined : platform.password,
      providerName: platform.provider_name,
      senderName: platform.sender_name === "" ? undefined : platform.sender_name,
    });

    return {
      history_id: null,
      phone_number: phoneNumber,
      message,
      status: sendResult.status,
      sent_at: new Date().toISOString(),
      provider_response: sendResult.providerResponse ?? null,
    };
  }

  /**
   * MED-SAAS-004: trimite un SMS de test pentru o clinica, cu gateway-ul efectiv
   * (override-ul clinicii sau cel al platformei) si il inregistreaza in istoricul clinicii.
   */
  async sendClinicTestSms(
    clinicId: number,
    input: { phone_number: string; message: string; template_key?: string | null },
  ): Promise<ClinicSmsTestResult> {
    if (!(await this.repository.clinicExists(clinicId))) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    const smsConfig = await this.smsConfigService.resolveForClinic(clinicId);
    const phoneNumber = input.phone_number.trim();
    const message = input.message.trim();

    if (!matchesRomanianPhone(phoneNumber)) {
      throw new ValidationException(
        "Numarul de telefon trebuie sa fie in format +40xxxxxxxxx sau 07xxxxxxxx.",
        "phone_number",
      );
    }

    if (message === "") {
      throw new ValidationException("Mesajul de test nu poate fi gol.", "message");
    }

    if (!smsConfig.is_configured) {
      throw new ValidationException(
        "Gateway-ul SMS nu este configurat (nici la nivel de platforma, nici pentru aceasta clinica).",
        "provider_name",
      );
    }

    const sendResult = await this.smsService.sendSmsViaProvider(phoneNumber, message, {
      token: smsConfig.token === "" ? undefined : smsConfig.token,
      username: smsConfig.username === "" ? undefined : smsConfig.username,
      password: smsConfig.password === "" ? undefined : smsConfig.password,
      providerName: smsConfig.provider_name,
      senderName: smsConfig.sender_name === "" ? undefined : smsConfig.sender_name,
    });

    const history: SmsHistoryRecord = await this.repository.insertSmsHistory({
      clinic_id: clinicId,
      phone_number: phoneNumber,
      message,
      template_key: input.template_key ?? "test",
      status: sendResult.status,
      provider_response: sendResult.providerResponse ?? null,
    });

    return {
      history_id: String(history.id),
      phone_number: history.phone_number,
      message: history.message,
      status: sendResult.status,
      sent_at: String(history.created_at),
      provider_response: sendResult.providerResponse ?? null,
    };
  }

  async financial(clinicId: number, from?: string, to?: string, limit = 100): Promise<FinancialReportView> {
    const period = resolvePeriod(from, to);
    const clinic = await this.repository.getClinic(clinicId, period.from, period.to);

    if (clinic === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    const [counters, channels, daily, events, unconfigured, invoiceSummary] = await Promise.all([
      this.repository.getClinicCounters(clinicId, period.from, period.to),
      this.repository.getChannelSummary(clinicId, period.from, period.to),
      this.repository.getDailySummary(clinicId, period.from, period.to),
      this.repository.getRecentEvents(clinicId, period.from, period.to, Math.min(Math.max(limit, 1), 500)),
      this.getUnconfiguredPrices(),
      this.repository.getInvoiceSummary(clinicId),
    ]);

    const channelTotals = this.buildChannelTotals(channels);
    const usageTotal = roundMoney(channelTotals.reduce((sum, channel) => sum + channel.amount, 0));
    const monthlyFee = toNumber(clinic.monthly_fee);

    // MED-BILL-014: "Total de facturat" trebuie sa fie ce iese pe factura
    // (abonament + depasiri peste cota + add-on-uri), nu abonament + consum integral.
    // Se foloseste exact aceeasi functie ca la emiterea facturii, ca cifrele sa coincida.
    const draft = await this.buildInvoiceDraft(clinicId, period.from, period.to);
    const sumLines = (kind: string): number =>
      roundMoney(
        draft.lines
          .filter((item) => item.line_kind === kind)
          .reduce((sum, item) => sum + item.net_amount, 0),
      );
    const overageTotal = sumLines("depasire");
    const addonTotal = sumLines("addon");
    const netBilling = roundMoney(monthlyFee + overageTotal + addonTotal);
    const vatRate = toNumber(process.env.INVOICE_VAT_RATE ?? "21");
    const vatAmount = roundMoney((netBilling * vatRate) / 100);
    const planRow = (await this.repository.listPlans()).find(
      (item) => Number(item.plan_id) === Number(clinic.plan_id),
    );

    return {
      clinic_id: clinicId,
      from: period.from,
      to: period.to,
      currency: clinic.currency,
      monthly_fee: monthlyFee,
      usage_total: usageTotal,
      total: roundMoney(usageTotal + monthlyFee),
      billing: {
        plan_name: draft.planName,
        subscription: monthlyFee,
        overage_total: overageTotal,
        addon_total: addonTotal,
        net_total: netBilling,
        vat_rate: vatRate,
        vat_amount: vatAmount,
        gross_total: roundMoney(netBilling + vatAmount),
        included: {
          voice_minutes: planRow === undefined ? 0 : Number(planRow.included_voice_minutes),
          sms_segments: planRow === undefined ? 0 : Number(planRow.included_sms_segments),
          email_messages: planRow === undefined ? 0 : Number(planRow.included_email_messages),
          whatsapp_messages: planRow === undefined ? 0 : Number(planRow.included_whatsapp_messages),
        },
        lines: draft.lines.map((item) => ({
          line_kind: item.line_kind,
          description: item.description,
          unit: item.unit,
          quantity: item.quantity,
          unit_price: item.unit_price,
          net_amount: item.net_amount,
          gross_amount: item.gross_amount,
        })),
      },
      counters,
      channels: channelTotals,
      daily: daily.map((row) => ({
        day: row.day,
        channel: row.channel,
        quantity: toNumber(row.quantity),
        amount: roundMoney(toNumber(row.amount)),
      })),
      events: events.map((event) => ({ ...event, quantity: toNumber(event.quantity), amount: toNumber(event.amount) })),
      unconfigured_prices: unconfigured,
      invoices: {
        outstanding: roundMoney(toNumber(invoiceSummary.outstanding)),
        paid_total: roundMoney(toNumber(invoiceSummary.paid_total)),
        outstanding_count: invoiceSummary.outstanding_count,
        overdue_count: invoiceSummary.overdue_count,
        invoices_total: invoiceSummary.invoices_total,
      },
    };
  }

  async createClinic(actor: AuthContext, input: CreateClinicInput): Promise<ClinicView> {
    const displayName = (input.display_name ?? "").trim();

    if (displayName.length < 2) {
      throw new ValidationException("Numele clinicii trebuie sa aiba minim 2 caractere.", "display_name");
    }

    if (input.admin_email !== undefined && input.admin_email.trim() !== "") {
      const password = input.admin_password ?? "";

      if (password.length < 8) {
        throw new ValidationException("Parola administratorului trebuie sa aiba minim 8 caractere.", "admin_password");
      }
    }

    const created = await this.repository.createClinic(displayName);

    // MED-ONB-001: la creare se pun si datele care fac clinica utilizabila imediat:
    // date legale (apar pe factura), locatia principala (programarile cer o locatie),
    // expeditorul SMS + baza linkurilor, sabloanele scurte si abonamentul cu data de start.
    const plans = await this.repository.listPlans();
    const planFromId =
      input.plan_id === undefined ? undefined : plans.find((item) => Number(item.plan_id) === Number(input.plan_id));
    const planFromName =
      input.plan_name === undefined || input.plan_name.trim() === ""
        ? undefined
        : plans.find((item) => item.plan_name.toLowerCase() === input.plan_name?.trim().toLowerCase());
    const plan = planFromId ?? planFromName;

    await this.repository.upsertBilling(created.clinic_id, {
      plan_name: plan?.plan_name ?? input.plan_name ?? "Standard",
      monthly_fee: input.monthly_fee ?? (plan === undefined ? 0 : toNumber(plan.monthly_fee)),
      currency: input.currency ?? "RON",
      billing_contact_email: input.billing_contact_email ?? (input.email ?? null),
      billing_notes: null,
      is_billing_active: true,
    });

    if (plan !== undefined) {
      await this.repository.assignPlan(created.clinic_id, Number(plan.plan_id));
    }

    const legalName = (input.legal_name ?? "").trim();
    const address = (input.address ?? "").trim();
    const phone = (input.phone ?? "").trim();
    const email = (input.email ?? input.billing_contact_email ?? "").trim();
    const registrationNumber = (input.registration_number ?? "").trim();
    const legalRepresentative = (input.legal_representative ?? "").trim();

    if (
      legalName !== "" ||
      address !== "" ||
      phone !== "" ||
      email !== "" ||
      registrationNumber !== "" ||
      legalRepresentative !== ""
    ) {
      await this.repository.updateClinicProfile(created.clinic_id, {
        legal_name: legalName === "" ? displayName : legalName,
        address,
        phone,
        email,
        registration_number: registrationNumber,
        legal_representative: legalRepresentative,
      });
    }

    const locationName = (input.location_name ?? "").trim() === "" ? displayName : (input.location_name ?? "").trim();
    const locationAddress = (input.location_address ?? address).trim();
    const locationCity = (input.location_city ?? "").trim();

    await this.repository.createClinicLocation(created.clinic_id, {
      name: locationName,
      address: locationAddress,
      city: locationCity,
      phone: phone === "" ? null as unknown as string : phone,
    });

    const publicBase = (process.env.PUBLIC_APP_URL ?? "https://med.agentok.ro").trim().replace(/\/+$/, "");

    await this.repository.applyClinicOnboardingDefaults(created.clinic_id, {
      sender_name: displayName.slice(0, 11),
      base_path: `${publicBase}/pacienti/sms`,
      template_confirmation:
        "{clinic_name}: Buna ziua {patient_name}, programare {appointment_date_short} ora {appointment_time} la dr. {doctor_name}. Confirmati: {confirmation_link}",
      // MED-SMS-CLINIC-001: memento-ul incepe cu numele clinicii (prenume + data scurta tin
      // textul intr-un singur SMS, 160 caractere).
      template_reminder:
        "{clinic_name}: Buna ziua {patient_first_name}, {relative_day} {appointment_date_short} ora {appointment_time} la dr. {doctor_name}. {location_address}, {location_city}. Confirmati: {confirmation_link}",
    });

    if (input.admin_email !== undefined && input.admin_email.trim() !== "") {
      await this.usersService.usersCreate(this.actorContext(actor, created.clinic_id), {
        email: input.admin_email.trim(),
        password: input.admin_password ?? "",
        user_role_label: "administrator",
        is_active: true,
      });
    }

    return this.getClinic(created.clinic_id);
  }

  async updateClinic(clinicId: number, input: UpdateClinicInput): Promise<ClinicView> {
    const existing = await this.repository.getClinic(clinicId, resolvePeriod().from, resolvePeriod().to);

    if (existing === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    const displayName = input.display_name === undefined ? null : input.display_name.trim();

    if (displayName !== null && displayName.length < 2) {
      throw new ValidationException("Numele clinicii trebuie sa aiba minim 2 caractere.", "display_name");
    }

    await this.repository.updateClinic(clinicId, displayName, input.is_active ?? null);

    // MED-REG-003: datele legale (CUI, sediu, reprezentant) se pot completa si dupa creare,
    // inclusiv prin import din registrul de firme.
    const legalFields = {
      legal_name: input.legal_name === undefined ? null : input.legal_name.trim(),
      address: input.address === undefined ? null : input.address.trim(),
      phone: input.phone === undefined ? null : input.phone.trim(),
      email: input.email === undefined ? null : input.email.trim(),
      registration_number:
        input.registration_number === undefined ? null : input.registration_number.replace(/\D/g, ""),
      legal_representative:
        input.legal_representative === undefined ? null : input.legal_representative.trim(),
    };

    if (Object.values(legalFields).some((value) => value !== null && value !== "")) {
      await this.repository.updateClinicLegalFields(clinicId, legalFields);
    }

    const shouldUpdateBilling =
      input.plan_name !== undefined ||
      input.monthly_fee !== undefined ||
      input.currency !== undefined ||
      input.billing_contact_email !== undefined ||
      input.billing_notes !== undefined ||
      input.is_billing_active !== undefined;

    if (shouldUpdateBilling) {
      const payload: BillingUpsertPayload = {
        plan_name: input.plan_name ?? existing.plan_name,
        monthly_fee: input.monthly_fee ?? toNumber(existing.monthly_fee),
        currency: input.currency ?? existing.currency,
        billing_contact_email:
          input.billing_contact_email !== undefined
            ? input.billing_contact_email.trim() === ""
              ? null
              : input.billing_contact_email.trim()
            : existing.billing_contact_email === ""
              ? null
              : existing.billing_contact_email,
        billing_notes: input.billing_notes ?? (existing.billing_notes === "" ? null : existing.billing_notes),
        is_billing_active: input.is_billing_active ?? existing.is_billing_active,
      };

      await this.repository.upsertBilling(clinicId, payload);
    }

    return this.getClinic(clinicId);
  }

  async listClinicUsers(clinicId: number): Promise<unknown> {
    const clinic = await this.repository.getClinic(clinicId, resolvePeriod().from, resolvePeriod().to);

    if (clinic === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    const users = await this.repository.listClinicUsers(clinicId);
    // MED-SAAS-010: lista medicilor clinicii, ca platforma să poată aloca un cont de medic.
    const doctors = await this.repository.listClinicDoctors(clinicId);

    return { clinic_id: clinicId, users, doctors };
  }

  /**
   * MED-ONB-001: checklist "gata de pacienti" pentru o clinica.
   * Totul este calculat din baza de date, nu bifat manual: daca lipseste ceva se vede imediat,
   * iar verificarea se poate rula la fel pentru toate clinicile.
   */
  async clinicReadiness(clinicId: number): Promise<ClinicReadinessView> {
    const row = await this.repository.clinicReadiness(clinicId);

    if (row === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    const item = (
      key: string,
      label: string,
      ok: boolean,
      required: boolean,
      detail: string,
      fixHint: string,
    ): ClinicReadinessItem => ({ key, label, ok, required, detail, fix_hint: fixHint });

    // MED-SMS-LINK-001: linkurile scurte se construiesc din PUBLIC_SHORT_BASE_URL sau PUBLIC_APP_URL,
    // deci verificarea este la nivel de platforma (nu un camp separat pe clinica).
    const publicLinkBase = ((process.env.PUBLIC_SHORT_BASE_URL ?? "").trim() !== ""
      ? (process.env.PUBLIC_SHORT_BASE_URL ?? "").trim()
      : (process.env.PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "").replace(/\/api$/, "")
    ).replace(/\/+$/, "");

    const items: ClinicReadinessItem[] = [
      item(
        "legal",
        "Date legale pentru factura",
        row.legal_name.trim() !== "" && row.address.trim() !== "" && row.registration_number.trim() !== "",
        true,
        row.registration_number.trim() === ""
          ? "lipseste numarul de inregistrare (CUI / Reg. Com.)"
          : row.address.trim() === ""
            ? "lipseste adresa"
            : row.legal_name.trim() === ""
              ? "lipseste denumirea legala"
              : "complete",
        "Fisa clinicii, tab General: denumire legala, adresa, CUI, telefon.",
      ),
      item(
        "plan",
        "Abonament si data de start facturare",
        Number(row.plan_id) > 0 && row.billing_start_date.trim() !== "",
        true,
        Number(row.plan_id) === 0
          ? "nu are abonament alocat"
          : row.billing_start_date.trim() === ""
            ? "abonament fara data de start (facturarea ar putea lua luni vechi)"
            : `${row.plan_name}, din ${row.billing_start_date}`,
        "Fisa clinicii, tab Facturare: alege abonamentul.",
      ),
      item(
        "location",
        "Locatie cu adresa si oras",
        row.locations_with_address > 0,
        true,
        row.locations === 0
          ? "nu are nicio locatie"
          : row.locations_with_address === 0
            ? `${row.locations} locatii, niciuna cu adresa si oras`
            : `${row.locations_with_address} locatii complete`,
        "Setari, tab Locatii: adauga adresa si orasul (apar si in SMS-ul de memento).",
      ),
      item(
        "team",
        "Echipa (administrator + receptie)",
        row.admins > 0 && row.users_count > 1,
        true,
        row.admins === 0
          ? "nu are administrator"
          : row.users_count <= 1
            ? "doar administratorul, fara receptie"
            : `${row.users_count} conturi active`,
        "Setari, tab Echipa: adauga contul de receptie.",
      ),
      item(
        "sms_gateway",
        "Gateway SMS configurat",
        row.sms_gateway > 0 || row.sms_gateway_platform > 0,
        true,
        row.sms_gateway > 0
          ? "cont propriu al clinicii"
          : row.sms_gateway_platform > 0
            ? "gateway-ul platformei (comun tuturor clinicilor)"
            : "furnizor sau credentiale lipsa (nici la clinica, nici pe platforma)",
        "Platforma > Setari platforma: furnizor, utilizator, parola, expeditor.",
      ),
      item(
        "sms_templates",
        "Sabloane SMS (confirmare si memento)",
        row.template_confirmation > 0 && row.template_reminder > 0,
        true,
        row.template_confirmation === 0
          ? "lipseste sablonul de confirmare"
          : row.template_reminder === 0
            ? "lipseste sablonul de memento"
            : "ambele definite",
        "Setari, tab SMS: Template-uri.",
      ),
      item(
        "sms_base_path",
        "Linkuri de confirmare in SMS",
        publicLinkBase !== "",
        true,
        publicLinkBase === ""
          ? "baza linkurilor nu este configurata pe server (PUBLIC_APP_URL / PUBLIC_SHORT_BASE_URL)"
          : `linkurile se genereaza ca ${publicLinkBase}/s/<cod>`,
        "Se seteaza o singura data pe server, in .env: PUBLIC_APP_URL=https://med.agentok.ro.",
      ),
      item(
        "doctors",
        "Medici cu program",
        row.doctors > 0 && row.schedules > 0,
        true,
        row.doctors === 0
          ? "niciun medic"
          : row.schedules === 0
            ? "medici fara program"
            : `${row.doctors} medici, ${row.schedules} intervale`,
        "Setari: Specializari, Medici, apoi Program pentru fiecare medic.",
      ),
      item(
        "services",
        "Servicii cu durata si pret",
        Number(row.services) > 0,
        true,
        Number(row.services) > 0 ? `${row.services} servicii` : "niciun serviciu pe locatie",
        "Setari, tab Servicii: adauga serviciile locatiei.",
      ),
      item(
        "voice_agent",
        "Agent vocal activ",
        Number(row.voice_agent) > 0,
        false,
        Number(row.voice_agent) > 0 ? "configurat" : "fara agent vocal (doar SMS si telefon uman)",
        "Fisa clinicii: leaga agentul ElevenLabs si numarul de telefon.",
      ),
    ];

    const required = items.filter((entry) => entry.required);

    return {
      clinic_id: clinicId,
      display_name: row.display_name,
      ready: required.every((entry) => entry.ok),
      required_done: required.filter((entry) => entry.ok).length,
      required_total: required.length,
      items,
    };
  }

  /** Superadmin creeaza conturi pentru o clinica (receptie / administrator). */
  async createClinicUser(
    actor: AuthContext,
    clinicId: number,
    input: { email: string; password: string; user_role_label?: string; is_active?: boolean },
  ): Promise<unknown> {
    const clinic = await this.repository.getClinic(clinicId, resolvePeriod().from, resolvePeriod().to);

    if (clinic === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    return this.usersService.usersCreate(this.actorContext(actor, clinicId), {
      email: (input.email ?? "").trim(),
      password: input.password ?? "",
      user_role_label: input.user_role_label ?? "administrator",
      is_active: input.is_active ?? true,
    });
  }

  async updateClinicUser(
    actor: AuthContext,
    clinicId: number,
    userId: number,
    input: {
      email: string;
      password?: string;
      user_role_label?: string;
      is_active?: boolean;
      /** MED-SAAS-010: contul de medic alocat (null = fără; lipsă = neschimbat). */
      doctor_id?: number | null;
    },
  ): Promise<unknown> {
    const clinic = await this.repository.getClinic(clinicId, resolvePeriod().from, resolvePeriod().to);

    if (clinic === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    return this.usersService.usersUpdate(this.actorContext(actor, clinicId), userId, {
      email: (input.email ?? "").trim(),
      password: input.password,
      user_role_label: input.user_role_label ?? "administrator",
      is_active: input.is_active ?? true,
      doctor_id: input.doctor_id,
    });
  }

  async listPricing(): Promise<unknown> {
    const [pricing, fxRate] = await Promise.all([
      this.repository.listPricing(),
      this.repository.latestFxRate().catch(() => null),
    ]);

    return {
      pricing: pricing.map((price) => ({
        ...price,
        unit_cost: toNumber(price.unit_cost),
        previous_unit_cost:
          price.previous_unit_cost === null || price.previous_unit_cost === undefined
            ? null
            : toNumber(price.previous_unit_cost),
        reference_usd:
          price.reference_usd === null || price.reference_usd === undefined
            ? null
            : toNumber(price.reference_usd),
      })),
      fx_rate: fxRate === null ? null : { ...fxRate, rate: toNumber(fxRate.rate) },
    };
  }

  /** Recalculare manuala din preturile furnizorilor (ruleaza si automat, o data pe zi). */
  async refreshPricing(): Promise<unknown> {
    const rezultat = await this.pricingRefreshService.refresh();

    this.usageService.invalidatePricingCache();

    return { ...((await this.listPricing()) as Record<string, unknown>), refresh: rezultat };
  }

  async pricingHistory(priceKey: string | null, limit: number): Promise<unknown> {
    const istoric = await this.repository.listPricingHistory(priceKey, limit);

    return {
      history: istoric.map((row) => ({ ...row, unit_cost: toNumber(row.unit_cost) })),
    };
  }

  /**
   * MED-SAAS-004: recalculeaza costul evenimentelor inregistrate inainte ca tarifele
   * sa fie completate (erau evaluate cu 0). Randurile deja evaluate nu se schimba.
   */
  async repriceUsage(from?: string, to?: string): Promise<unknown> {
    const updated = await this.usageService.repriceUnpricedEvents();
    const raport = (await this.usageReport(from, to)) as Record<string, unknown>;

    return { ...raport, repriced: updated };
  }

  async updatePricing(
    actor: AuthContext,
    prices: Array<{ price_key: string; unit_cost: number; is_active?: boolean }>,
  ): Promise<unknown> {
    if (!Array.isArray(prices) || prices.length === 0) {
      throw new ValidationException("Trimite cel putin un tarif.", "pricing");
    }

    for (const price of prices) {
      if (typeof price.price_key !== "string" || price.price_key.trim() === "") {
        throw new ValidationException("Cheia tarifului este obligatorie.", "price_key");
      }

      if (typeof price.unit_cost !== "number" || !Number.isFinite(price.unit_cost) || price.unit_cost < 0) {
        throw new ValidationException("Tariful trebuie sa fie un numar pozitiv.", "unit_cost");
      }
    }

    // MED-PRICING-002: preturile se tin in USD (reference_usd) si se convertesc zilnic in RON.
    // Daca valoarea se editeaza manual in RON, actualizam si referinta USD, altfel recalculul
    // zilnic ar readuce tariful la vechea valoare (modificarea ar disparea peste noapte).
    // MED-PRICING-003: tarifele facturate de furnizor in RON (Smsense) rămân fixe:
    // referinta USD se goleste, iar recalculul zilnic le sare.
    const curs = await this.repository.latestFxRate();
    const rata = curs === null ? 0 : toNumber(curs.rate);

    for (const price of prices) {
      const key = price.price_key.trim();
      const esteRonFix = RON_FIXED_PRICE_KEYS.has(key);
      const referenceUsd = esteRonFix || rata <= 0 ? null : Number((price.unit_cost / rata).toFixed(6));

      await this.repository.updatePricing(
        key,
        price.unit_cost,
        price.is_active ?? null,
        actor.user_id,
        referenceUsd,
        esteRonFix ? "pret fix in RON (furnizorul factureaza in lei)" : referenceUsd === null ? null : "manual (editat in platforma)",
      );
    }

    this.usageService.invalidatePricingCache();

    return this.listPricing();
  }

  async impersonate(actor: AuthContext, clinicId: number): Promise<unknown> {
    const clinic = await this.repository.getClinic(clinicId, resolvePeriod().from, resolvePeriod().to);

    if (clinic === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    // MED-SAAS-012: sesiunea de impersonare ține cît cea de platformă (365 de zile), ca să nu
    // deconecteze administratorul platformei în timp ce lucrează în clinica aleasă.
    const impersonareExpiraInSecunde = 60 * 60 * 24 * 365;
    const token = this.authSessionService.sign(
      {
        user_id: actor.user_id,
        clinic_id: clinicId,
        email: actor.email,
        user_role_label: "administrator",
        is_active: true,
        is_super_admin: true,
        impersonated_by: actor.user_id,
      },
      impersonareExpiraInSecunde,
    );

    return {
      access_token: token,
      token_type: "Bearer" as const,
      expires_in_seconds: impersonareExpiraInSecunde,
      user: {
        user_id: actor.user_id,
        clinic_id: clinicId,
        email: actor.email,
        user_role_label: "administrator",
        is_active: true,
        is_super_admin: true,
      },
      clinic: {
        clinic_id: clinic.clinic_id,
        display_name: clinic.display_name,
      },
      impersonated: true,
    };
  }

  /** Abonamentele platformei + alocarea serviciilor pe fiecare clinica (totul din baza). */
  async plansOverview(): Promise<unknown> {
    const [plans, clinics, assignments, monthUsage, pricing, addons, addonUsage] = await Promise.all([
      this.repository.listPlans(),
      this.repository.listClinicServices(),
      this.repository.listServiceAssignments(),
      this.repository.listClinicMonthUsage(),
      this.repository.listPricing(),
      this.repository.listPlanAddons(),
      this.repository.listClinicAddonUsage(resolvePeriod().from, resolvePeriod().to),
    ]);

    // MED-BILL-007: cand abonamentul nu are pret de depasire, se foloseste tariful platformei.
    const priceByKey = new Map(pricing.map((row) => [row.price_key, toNumber(row.unit_cost)]));
    const platformOverage = {
      sms_segment: priceByKey.get("sms_segment") ?? 0,
      voice_minute: (priceByKey.get("voice_elevenlabs_minute") ?? 0) + (priceByKey.get("voice_telnyx_inbound_minute") ?? 0),
      email_message: priceByKey.get("email_message") ?? 0,
      whatsapp_message: priceByKey.get("whatsapp_message") ?? 0,
    };

    const pretSauTarif = (value: string | number | null | undefined, fallback: number): number =>
      value === null || value === undefined ? roundMoney(fallback) : roundMoney(toNumber(value));

    // MED-BILL-008: add-on-urile (per programare) grupate pe abonament.
    const addonsByPlan = new Map<number, Array<Record<string, unknown>>>();

    for (const addon of addons) {
      const list = addonsByPlan.get(addon.plan_id) ?? [];

      list.push({
        addon_id: addon.addon_id,
        service_key: addon.service_key,
        unit_label: addon.unit_label,
        included_units: addon.included_units,
        unit_price: roundMoney(toNumber(addon.unit_price)),
        notes: addon.notes,
        is_active: addon.is_active,
        updated_at: addon.updated_at,
      });

      addonsByPlan.set(addon.plan_id, list);
    }

    const addonUsageMap = new Map(addonUsage.map((row) => [row.clinic_id, row]));

    const assignmentMap = new Map<number, Set<string>>();
    // MED-SAAS-008: valoarea explicita a fiecarui flag (inclusiv `false`), ca platforma sa poata
    // arata „oprit” pentru serviciile de outbound (la canale, lipsa randului = oprit).
    const rawAssignmentMap = new Map<number, Map<string, boolean>>();

    for (const row of assignments) {
      const set = assignmentMap.get(row.clinic_id) ?? new Set<string>();
      const raw = rawAssignmentMap.get(row.clinic_id) ?? new Map<string, boolean>();

      raw.set(row.service_key, row.is_enabled);

      if (row.is_enabled) {
        set.add(row.service_key);
      }

      assignmentMap.set(row.clinic_id, set);
      rawAssignmentMap.set(row.clinic_id, raw);
    }

    const usageMap = new Map(monthUsage.map((row) => [row.clinic_id, row]));

    return {
      services: PLATFORM_SERVICES.map((service) => ({ ...service })),
      addon_services: PLAN_ADDONS.map((addon) => ({ ...addon })),
      plans: plans.map((plan) => ({
        plan_id: plan.plan_id,
        plan_name: plan.plan_name,
        monthly_fee: roundMoney(toNumber(plan.monthly_fee)),
        currency: plan.currency,
        included_sms_segments: plan.included_sms_segments,
        included_whatsapp_messages: plan.included_whatsapp_messages,
        included_voice_minutes: Number(plan.included_voice_minutes),
        included_email_messages: plan.included_email_messages,
        overage_sms_segment_price:
          plan.overage_sms_segment_price === null ? null : roundMoney(toNumber(plan.overage_sms_segment_price)),
        overage_voice_minute_price:
          plan.overage_voice_minute_price === null ? null : roundMoney(toNumber(plan.overage_voice_minute_price)),
        overage_email_price:
          plan.overage_email_price === null ? null : roundMoney(toNumber(plan.overage_email_price)),
        overage_whatsapp_price:
          plan.overage_whatsapp_price === null ? null : roundMoney(toNumber(plan.overage_whatsapp_price)),
        overage_effective: {
          sms_segment: pretSauTarif(plan.overage_sms_segment_price, platformOverage.sms_segment),
          voice_minute: pretSauTarif(plan.overage_voice_minute_price, platformOverage.voice_minute),
          email_message: pretSauTarif(plan.overage_email_price, platformOverage.email_message),
          whatsapp_message: pretSauTarif(plan.overage_whatsapp_price, platformOverage.whatsapp_message),
        },
        includes_voice_agent: plan.includes_voice_agent,
        description: plan.description,
        is_active: plan.is_active,
        updated_at: plan.updated_at,
        addons: addonsByPlan.get(plan.plan_id) ?? [],
      })),
      clinics: clinics.map((clinic) => {
        const enabled = assignmentMap.get(clinic.clinic_id) ?? new Set<string>();
        const rawAssignments = rawAssignmentMap.get(clinic.clinic_id) ?? new Map<string, boolean>();
        const usage = usageMap.get(clinic.clinic_id);

        return {
          clinic_id: clinic.clinic_id,
          display_name: clinic.display_name,
          is_active: clinic.is_active,
          plan_id: clinic.plan_id === 0 ? null : clinic.plan_id,
          plan_name: clinic.plan_name,
          monthly_fee: roundMoney(toNumber(clinic.monthly_fee)),
          currency: clinic.currency,
          services: Object.fromEntries(PLATFORM_SERVICES.map((service) => [service.key, enabled.has(service.key)])),
          // MED-SAAS-008: starea explicita a serviciilor de outbound. `null` = nu s-a setat nimic
          // pentru clinica, deci serviciul este activ (vine din abonament) - exact ce face si gate-ul.
          addon_switches: Object.fromEntries(
            OUTBOUND_ADDON_KEYS.map((key) => {
              const assignment = rawAssignments.get(key);

              return [key, assignment === undefined ? null : assignment];
            }),
          ),
          usage: {
            sms: toNumber(usage?.sms_used),
            whatsapp: toNumber(usage?.whatsapp_used),
            voice_minutes: toNumber(usage?.voice_minutes_used),
            email: toNumber(usage?.email_used),
          },
          addon_usage: {
            reminder_sms: toNumber(addonUsageMap.get(clinic.clinic_id)?.reminder_sms_units),
            reminder_voice: toNumber(addonUsageMap.get(clinic.clinic_id)?.reminder_voice_units),
          },
        };
      }),
    };
  }

  /** MED-BILL-008: salveaza cota inclusa si pretul pe unitate pentru un add-on. */
  async savePlanAddon(planId: number, serviceKey: string, input: PlanAddonInput): Promise<unknown> {
    const key = (serviceKey ?? "").trim();
    const numericPlanId = Number(planId);

    if (key === "" || !PLAN_ADDONS.some((addon) => addon.key === key)) {
      throw new ValidationException("Add-on necunoscut.", "service_key");
    }

    const included = Math.trunc(input.included_units ?? 0);
    const price = input.unit_price;

    if (!Number.isInteger(numericPlanId) || numericPlanId <= 0) {
      throw new ResourceNotFoundException("Abonamentul nu exista.");
    }

    if (!Number.isFinite(included) || included < 0) {
      throw new ValidationException("Numarul de unitati incluse trebuie sa fie pozitiv.", "included_units");
    }

    if (price === undefined || !Number.isFinite(price) || price < 0) {
      throw new ValidationException("Pretul pe unitate trebuie sa fie un numar pozitiv.", "unit_price");
    }

    const plan = (await this.repository.listPlans()).find((item) => Number(item.plan_id) === numericPlanId);

    if (plan === undefined) {
      throw new ResourceNotFoundException("Abonamentul nu exista.");
    }

    await this.repository.upsertPlanAddon({
      plan_id: numericPlanId,
      service_key: key,
      unit_label: (input.unit_label ?? "programare").trim() || "programare",
      included_units: included,
      unit_price: Number(price.toFixed(4)),
      notes: input.notes === undefined || input.notes.trim() === "" ? null : input.notes.trim(),
      is_active: input.is_active !== false,
    });

    return this.plansOverview();
  }

  async savePlan(planId: number | null, input: PlanInput): Promise<unknown> {
    const planName = (input.plan_name ?? "").trim();

    if (planName.length < 2) {
      throw new ValidationException("Numele abonamentului trebuie sa aiba minim 2 caractere.", "plan_name");
    }

    const numericValues = [
      input.monthly_fee ?? 0,
      input.included_sms_segments ?? 0,
      input.included_whatsapp_messages ?? 0,
      input.included_voice_minutes ?? 0,
      input.included_email_messages ?? 0,
    ];

    if (numericValues.some((value) => !Number.isFinite(value) || value < 0)) {
      throw new ValidationException("Valorile abonamentului trebuie sa fie numere pozitive.", "monthly_fee");
    }

    // MED-BILL-007: pretul de depasire poate lipsi (null = tariful platformei), dar daca
    // este completat trebuie sa fie un numar pozitiv.
    const overageValues = [
      input.overage_sms_segment_price,
      input.overage_voice_minute_price,
      input.overage_email_price,
      input.overage_whatsapp_price,
    ];

    if (overageValues.some((value) => value !== null && value !== undefined && (!Number.isFinite(value) || value < 0))) {
      throw new ValidationException(
        "Preturile de depasire trebuie sa fie numere pozitive (sau goale pentru tariful platformei).",
        "overage_voice_minute_price",
      );
    }

    const pretDepasire = (value: number | null | undefined): number | null =>
      value === null || value === undefined || !Number.isFinite(value) ? null : Number(value.toFixed(4));

    const payload = {
      plan_name: planName,
      monthly_fee: input.monthly_fee ?? 0,
      currency: (input.currency ?? "RON").trim() === "" ? "RON" : (input.currency ?? "RON").trim(),
      included_sms_segments: Math.trunc(input.included_sms_segments ?? 0),
      included_whatsapp_messages: Math.trunc(input.included_whatsapp_messages ?? 0),
      included_voice_minutes: input.included_voice_minutes ?? 0,
      included_email_messages: Math.trunc(input.included_email_messages ?? 0),
      overage_sms_segment_price: pretDepasire(input.overage_sms_segment_price),
      overage_voice_minute_price: pretDepasire(input.overage_voice_minute_price),
      overage_email_price: pretDepasire(input.overage_email_price),
      overage_whatsapp_price: pretDepasire(input.overage_whatsapp_price),
      includes_voice_agent: input.includes_voice_agent === true,
      description: input.description === undefined || input.description.trim() === "" ? null : input.description.trim(),
      is_active: input.is_active !== false,
    };

    try {
      if (planId === null) {
        await this.repository.insertPlan(payload);
      } else {
        const updated = await this.repository.updatePlan(planId, payload);

        if (updated === null) {
          throw new ResourceNotFoundException("Abonamentul nu exista.");
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (message.includes("platform_plans_plan_name_key") || message.includes("duplicate key")) {
        throw new ValidationException("Exista deja un abonament cu acest nume.", "plan_name");
      }

      throw error;
    }

    return this.plansOverview();
  }

  /** Aloca unui client planul si serviciile (bifele) din platforma. */
  async assignClinicServices(
    clinicId: number,
    input: { plan_id?: number | null; services?: Record<string, boolean> },
  ): Promise<unknown> {
    const clinic = await this.repository.getClinic(clinicId, resolvePeriod().from, resolvePeriod().to);

    if (clinic === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    if (input.plan_id !== undefined && input.plan_id !== null) {
      const plan = (await this.repository.listPlans()).find((item) => Number(item.plan_id) === Number(input.plan_id));

      if (plan === undefined) {
        throw new ResourceNotFoundException("Abonamentul nu exista.");
      }

      // un abonament dezactivat nu poate fi alocat pe o clinica
      if (!plan.is_active) {
        throw new ValidationException("Abonamentul este dezactivat si nu poate fi alocat.", "plan_id");
      }

      await this.repository.assignPlan(clinicId, Number(input.plan_id));
    }

    // MED-SAAS-008: pe langa canale, se pot opri per clinica si serviciile de outbound
    // (add-on-uri facturate pe unitate), cu efect real la trimitere.
    const validKeys = new Set<string>([
      ...PLATFORM_SERVICES.map((service) => service.key),
      ...OUTBOUND_ADDON_KEYS,
    ]);

    for (const [key, enabled] of Object.entries(input.services ?? {})) {
      if (validKeys.has(key)) {
        await this.repository.upsertServiceAssignment(clinicId, key, enabled === true);
      }
    }

    return this.plansOverview();
  }

  async syncVoiceUsage(days = 7): Promise<unknown> {    const result = await this.voiceUsageService.syncRecentConversations(days);

    return result;
  }

  /** Lista facturilor unei clinici + sumarul calculat in SQL. */
  async listInvoices(clinicId: number): Promise<unknown> {
    const clinic = await this.repository.getClinic(clinicId, resolvePeriod().from, resolvePeriod().to);

    if (clinic === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    const [invoices, summary] = await Promise.all([
      this.repository.listInvoices(clinicId),
      this.repository.getInvoiceSummary(clinicId),
    ]);

    return {
      clinic_id: clinicId,
      currency: clinic.currency,
      invoices: invoices.map((invoice) => this.toInvoiceView(invoice)),
      summary: {
        outstanding: roundMoney(toNumber(summary.outstanding)),
        paid_total: roundMoney(toNumber(summary.paid_total)),
        outstanding_count: summary.outstanding_count,
        overdue_count: summary.overdue_count,
        invoices_total: summary.invoices_total,
      },
    };
  }

  /**
   * Emite o factura pentru perioada ceruta. Sumele se calculeaza EXCLUSIV din baza de date:
   * consumul inregistrat in clinic_usage_events + abonamentul clinicii, la momentul emiterii.
   */
  async createInvoice(
    clinicId: number,
    input: { period_from?: string; period_to?: string; due_date?: string; notes?: string },
  ): Promise<unknown> {
    const period = resolvePeriod(input.period_from, input.period_to);
    const draft = await this.buildInvoiceDraft(clinicId, period.from, period.to);

    if (draft.net <= 0) {
      throw new ValidationException(
        "Nu exista consum sau abonament de facturat in perioada aleasa.",
        "period_from",
      );
    }

    await this.persistInvoice(clinicId, period.from, period.to, draft, {
      due_date: input.due_date !== undefined && DATE_PATTERN.test(input.due_date) ? input.due_date : null,
      notes: input.notes === undefined || input.notes.trim() === "" ? null : input.notes.trim(),
      generated_by: "manual",
    });

    return this.listInvoices(clinicId);
  }

  /** MED-BILL-010: scrie factura + liniile ei, cu serie/numer secvential si snapshoturi. */
  private async persistInvoice(
    clinicId: number,
    from: string,
    to: string,
    draft: Awaited<ReturnType<SuperadminService["buildInvoiceDraft"]>>,
    options: { due_date: string | null; notes: string | null; generated_by: string },
  ): Promise<number> {
    const vatRate = toNumber(process.env.INVOICE_VAT_RATE ?? "21");
    const issueDate = todayInRomania();
    const paymentTermsDays = Math.trunc(toNumber(process.env.INVOICE_PAYMENT_TERMS_DAYS ?? "15"));
    const net = roundMoney(draft.net);
    const vatAmount = roundMoney((net * vatRate) / 100);
    const gross = roundMoney(net + vatAmount);
    const dueDate =
      options.due_date ??
      (() => {
        const date = new Date(`${issueDate}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() + paymentTermsDays);
        return date.toISOString().slice(0, 10);
      })();

    let invoiceId: number;

    try {
      invoiceId = await this.repository.insertInvoice({
        clinic_id: clinicId,
        period_from: from,
        period_to: to,
        issue_date: issueDate,
        due_date: dueDate,
        usage_total: draft.usageTotal,
        monthly_fee: draft.monthlyFee,
        net_total: net,
        vat_rate: vatRate,
        vat_amount: vatAmount,
        gross_total: gross,
        total: net,
        currency: draft.currency,
        notes: options.notes,
        payment_terms_days: paymentTermsDays,
        seller_snapshot: this.buildSellerSnapshot(),
        buyer_snapshot: draft.buyer,
        generated_by: options.generated_by,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (message.includes("clinic_invoices_period_unique") || message.includes("duplicate key")) {
        throw new ValidationException("Exista deja o factura pentru aceasta perioada.", "period_from");
      }

      throw error;
    }

    await this.repository.insertInvoiceLines(invoiceId, draft.lines);

    return invoiceId;
  }

  /**
   * MED-BILL-011: emiterea automata a facturilor pe luna anterioara (ruleaza zilnic, idempotent).
   * O clinica primeste factura doar daca are abonament sau consum in perioada si nu are deja
   * o factura emisa pe acea perioada.
   *
   * MED-BILL-020: cu `clinicId` completat se emite DOAR pentru clinica respectiva (fisa clinicii),
   * fara sa atinga restul clinicilor. Schedulerul automat cheama fara `clinicId` (toate clinicile).
   */
  async generateMonthlyInvoices(referenceDate?: string, clinicId?: number | null): Promise<{
    period: { from: string; to: string };
    created: Array<{ clinic_id: number; clinic_name: string; invoice_number: string; gross_total: number }>;
    skipped: Array<{ clinic_id: number; clinic_name: string; reason: string }>;
  }> {
    const reference = referenceDate !== undefined && DATE_PATTERN.test(referenceDate) ? referenceDate : todayInRomania();
    const [year, month] = reference.split("-").map((value) => Number(value));
    const periodFrom = new Date(Date.UTC(year, month - 2, 1));
    const periodTo = new Date(Date.UTC(year, month - 1, 0));
    const from = periodFrom.toISOString().slice(0, 10);
    const to = periodTo.toISOString().slice(0, 10);
    const onlyClinicId =
      clinicId === undefined || clinicId === null || Number.isNaN(Number(clinicId)) || Number(clinicId) <= 0
        ? null
        : Number(clinicId);

    if (onlyClinicId !== null) {
      const clinic = await this.repository.getClinic(onlyClinicId, from, to);

      if (clinic === null) {
        throw new ResourceNotFoundException("Clinica nu exista.");
      }
    }

    const coverage = await this.repository.getInvoiceCoverage(from, to, onlyClinicId);
    const created: Array<{ clinic_id: number; clinic_name: string; invoice_number: string; gross_total: number }> = [];
    const skipped: Array<{ clinic_id: number; clinic_name: string; reason: string }> = [];

    for (const row of coverage) {
      if (row.invoices > 0) {
        skipped.push({ clinic_id: row.clinic_id, clinic_name: row.display_name, reason: "factura deja emisa" });
        continue;
      }

      // nu facturam luni in care clinica nu exista inca in platforma
      const createdAt = String(row.created_at ?? "").slice(0, 10);

      if (createdAt !== "" && createdAt > to) {
        skipped.push({ clinic_id: row.clinic_id, clinic_name: row.display_name, reason: "clinica nu exista in perioada" });
        continue;
      }

      // abonamentul se factureaza doar din luna in care a fost alocat (nu retroactiv)
      const billingStart = String(row.billing_start_date ?? "").slice(0, 10);

      if (billingStart !== "" && billingStart > to) {
        skipped.push({ clinic_id: row.clinic_id, clinic_name: row.display_name, reason: "abonamentul incepe dupa perioada" });
        continue;
      }

      if (!row.is_billing_active) {
        skipped.push({ clinic_id: row.clinic_id, clinic_name: row.display_name, reason: "abonament nefacturabil" });
        continue;
      }

      // fara abonament alocat si fara consum nu exista ce factura
      if (Number(row.plan_id) === 0 && Number(row.usage_events) === 0) {
        skipped.push({ clinic_id: row.clinic_id, clinic_name: row.display_name, reason: "fara abonament si fara consum" });
        continue;
      }

      const draft = await this.buildInvoiceDraft(row.clinic_id, from, to);

      if (draft.net <= 0) {
        skipped.push({ clinic_id: row.clinic_id, clinic_name: row.display_name, reason: "fara consum facturabil" });
        continue;
      }

      const invoiceId = await this.persistInvoice(row.clinic_id, from, to, draft, {
        due_date: null,
        notes: "Factura emisa automat pentru luna anterioara",
        generated_by: "auto",
      });
      const invoices = await this.repository.listInvoices(row.clinic_id);
      const invoice = invoices.find((item) => Number(item.invoice_id) === invoiceId);

      created.push({
        clinic_id: row.clinic_id,
        clinic_name: row.display_name,
        invoice_number: invoice === undefined ? "" : String(invoice.invoice_number),
        gross_total: roundMoney(((draft.net * (100 + toNumber(process.env.INVOICE_VAT_RATE ?? "21"))) / 100)),
      });
    }

    return { period: { from, to }, created, skipped };
  }

  /** Liniile unei facturi emise (pentru afisare in platforma). */
  async invoiceLines(
    clinicId: number,
    invoiceId: number,
  ): Promise<{ clinic_id: number; invoice_id: number; lines: Array<Record<string, unknown>> }> {
    const lines = await this.repository.listInvoiceLines(invoiceId);

    return {
      clinic_id: clinicId,
      invoice_id: invoiceId,
      lines: lines.map((line) => ({
        line_no: line.line_no,
        line_kind: line.line_kind,
        description: line.description,
        unit: line.unit,
        quantity: toNumber(line.quantity),
        unit_price: toNumber(line.unit_price),
        net_amount: roundMoney(toNumber(line.net_amount)),
        vat_rate: toNumber(line.vat_rate),
        vat_amount: roundMoney(toNumber(line.vat_amount)),
        gross_amount: roundMoney(toNumber(line.gross_amount)),
      })),
    };
  }

  /** MED-BILL-019: documentul facturii (HTML pentru tiparire / salvare ca PDF). */
  async invoiceDocument(
    clinicId: number,
    invoiceId: number,
  ): Promise<{ clinic_id: number; invoice_id: number; invoice_number: string; html: string }> {
    const document = await this.repository.invoiceDocument(clinicId, invoiceId);

    if (document === null) {
      throw new ResourceNotFoundException("Factura nu exista.");
    }

    return { clinic_id: clinicId, invoice_id: invoiceId, invoice_number: document.invoice_number, html: document.html };
  }

  /**
   * MED-BILL-024: trimiterea facturii pe email, LA CERERE (buton), nu automat.
   * Se trimite doar pe o adresa valida; fiecare incercare (reusita sau nu) se jurnalizeaza
   * in clinic_invoice_deliveries, ca sa se stie cand si cui a plecat factura.
   */
  async sendInvoiceEmail(
    clinicId: number,
    invoiceId: number,
    options: { createdBy?: number | null; to?: string } = {},
  ): Promise<{
    delivery: { error: string | null; provider: string; sent: boolean };
    invoice_number: string;
    subject: string;
    to: string;
  }> {
    const context = await this.repository.invoiceSendContext(clinicId, invoiceId);

    if (context === null) {
      throw new ResourceNotFoundException("Factura nu exista.");
    }

    if (context.status === "cancelled") {
      throw new ValidationException("Factura este anulata si nu se trimite clientului.");
    }

    const document = await this.repository.invoiceDocument(clinicId, invoiceId);

    if (document === null) {
      throw new ResourceNotFoundException("Factura nu exista.");
    }

    const requested = (options.to ?? "").trim();
    const recipient = requested !== "" ? requested : context.buyer_email !== "" ? context.buyer_email : context.clinic_email;

    if (!EMAIL_PATTERN.test(recipient)) {
      throw new ValidationException(
        "Nu exista o adresa de email valida pentru acest client. Completeaza adresa inainte de trimitere.",
      );
    }

    const total = roundMoney(toNumber(context.gross_total));
    const subject = `Factura ${context.invoice_number} - ${context.buyer_name} - ${total.toFixed(2)} ${context.currency}`;
    const html = buildInvoiceEmailHtml(document.html, {
      buyerName: context.buyer_name,
      invoiceNumber: context.invoice_number,
      sellerName: this.buildSellerSnapshot()["name"] as string,
      total,
      currency: context.currency,
    });

    const result = await sendTransactionalEmail({
      html,
      subject,
      text: `Buna ziua,\n\nAtasat gasiti factura ${context.invoice_number} in valoare de ${total.toFixed(
        2,
      )} ${context.currency}, pentru perioada facturata.\n\nVa multumim,\n${
        this.buildSellerSnapshot()["name"] as string
      }`,
      to: recipient,
    });

    try {
      await this.repository.recordInvoiceDelivery({
        channel: "email",
        clinicId,
        createdBy: options.createdBy ?? null,
        error: result.error,
        invoiceId,
        provider: result.provider,
        recipient,
        status: result.sent ? "sent" : "failed",
        subject,
      });
    } catch {
      // jurnalul de livrare nu trebuie sa blocheze raspunsul daca tabela lipseste
    }

    return { delivery: result, invoice_number: context.invoice_number, subject, to: recipient };
  }

  /** MED-BILL-024: istoricul trimiterilor unei facturi. */
  async invoiceDeliveries(
    clinicId: number,
    invoiceId: number,
  ): Promise<{ deliveries: Awaited<ReturnType<SuperadminRepository["listInvoiceDeliveries"]>>; invoice_id: number }> {
    const deliveries = await this.repository.listInvoiceDeliveries(clinicId, invoiceId);

    return { deliveries, invoice_id: invoiceId };
  }

  /** MED-BILL-011: ce s-a facturat vs ce consum exista pe perioada (nimic nu ramane pe dinafara). */
  async invoiceCoverage(from?: string, to?: string, clinicId?: number | null): Promise<{
    from: string;
    to: string;
    rows: Array<{
      clinic_id: number;
      clinic_name: string;
      plan_name: string;
      is_billing_active: boolean;
      usage_amount: number;
      usage_events: number;
      invoiced_net: number;
      invoices: number;
      missing: boolean;
    }>;
    unbilled_clinics: number;
  }> {
    const period = resolvePeriod(from, to);
    // MED-BILL-020: fisa clinicii cere doar randul ei; pagina de platforma cere toate clinicile.
    const onlyClinicId =
      clinicId === undefined || clinicId === null || Number.isNaN(Number(clinicId)) || Number(clinicId) <= 0
        ? null
        : Number(clinicId);
    const rows = await this.repository.getInvoiceCoverage(period.from, period.to, onlyClinicId);

    const mapped = rows.map((row) => {
      const usageAmount = roundMoney(toNumber(row.usage_amount));
      const invoiced = roundMoney(toNumber(row.invoiced_net));

      return {
        clinic_id: row.clinic_id,
        clinic_name: row.display_name,
        plan_name: row.plan_name,
        is_billing_active: row.is_billing_active,
        usage_amount: usageAmount,
        usage_events: row.usage_events,
        invoiced_net: invoiced,
        invoices: row.invoices,
        missing: row.invoices === 0 && (usageAmount > 0 || toNumber(row.monthly_fee) > 0) && row.is_billing_active,
      };
    });

    return {
      from: period.from,
      to: period.to,
      rows: mapped,
      unbilled_clinics: mapped.filter((row) => row.missing).length,
    };
  }

  /**
   * MED-BILL-020: facturile emise pe toate clinicile (pagina „Facturi” din platforma).
   * Filtre: clinica (sau toate), status, cautare libera (nume clinica sau numar de factura).
   * Sumarul se calculeaza din exact randurile returnate, ca tabelul si cifrele sa fie mereu
   * consecvente (in fisa clinicii ramane sumarul clinicii respective).
   */
  async platformInvoices(input: {
    clinic_id?: string | number | null;
    status?: string | null;
    search?: string | null;
  }): Promise<{
    invoices: Array<Record<string, unknown>>;
    summary: {
      outstanding: number;
      paid_total: number;
      outstanding_count: number;
      overdue_count: number;
      invoices_total: number;
    };
    filters: { clinic_id: number | null; status: string | null; search: string | null };
  }> {
    const rawClinicId = input.clinic_id ?? null;
    const clinicId =
      rawClinicId === null || rawClinicId === undefined || String(rawClinicId).trim() === ""
        ? null
        : Number(rawClinicId);

    if (clinicId !== null && (!Number.isInteger(clinicId) || clinicId <= 0)) {
      throw new ValidationException("Clinica selectata este invalida.", "clinic_id");
    }

    const allowedStatuses = ["draft", "issued", "paid", "cancelled"];
    const statusRaw = String(input.status ?? "").trim().toLowerCase();

    if (statusRaw !== "" && !allowedStatuses.includes(statusRaw)) {
      throw new ValidationException("Status de factura invalid.", "status");
    }

    const status = statusRaw === "" ? null : statusRaw;
    const searchRaw = String(input.search ?? "").trim();
    const search = searchRaw === "" ? null : searchRaw.slice(0, 60);
    const rows = await this.repository.listPlatformInvoices({ clinicId, status, search });
    const invoices: Array<Record<string, unknown>> = rows.map((row) => ({
      ...this.toInvoiceView(row),
      clinic_name: String(row.clinic_name ?? ""),
    }));
    const today = todayInRomania();

    const summary = { outstanding: 0, paid_total: 0, outstanding_count: 0, overdue_count: 0, invoices_total: 0 };

    for (const invoice of invoices) {
      const total = toNumber(invoice.total as string | number);
      const invoiceStatus = String(invoice.status ?? "");
      const isIssued = invoiceStatus === "issued";
      const dueDate = invoice.due_date === null || invoice.due_date === undefined ? null : String(invoice.due_date);

      summary.invoices_total += 1;
      summary.outstanding += isIssued ? total : 0;
      summary.paid_total += invoiceStatus === "paid" ? total : 0;
      summary.outstanding_count += isIssued ? 1 : 0;
      summary.overdue_count += isIssued && dueDate !== null && dueDate < today ? 1 : 0;
    }

    return {
      invoices,
      summary: {
        outstanding: roundMoney(summary.outstanding),
        paid_total: roundMoney(summary.paid_total),
        outstanding_count: summary.outstanding_count,
        overdue_count: summary.overdue_count,
        invoices_total: summary.invoices_total,
      },
      filters: { clinic_id: clinicId, status, search },
    };
  }

  async updateInvoiceStatus(clinicId: number, invoiceId: number, status: string): Promise<unknown> {
    if (!["draft", "issued", "paid", "cancelled"].includes(status)) {
      throw new ValidationException("Status de factura invalid.", "status");
    }

    const updated = await this.repository.updateInvoiceStatus(invoiceId, clinicId, status);

    if (updated === null) {
      throw new ResourceNotFoundException("Factura nu exista.");
    }

    return this.listInvoices(clinicId);
  }

  private toInvoiceView(record: Record<string, unknown>): Record<string, unknown> {
    return {
      invoice_id: Number(record.invoice_id),
      clinic_id: Number(record.clinic_id),
      invoice_series: record.invoice_series === undefined ? "FA" : String(record.invoice_series),
      invoice_number: String(record.invoice_number),
      period_from: String(record.period_from),
      period_to: String(record.period_to),
      issue_date: String(record.issue_date),
      due_date: record.due_date === null || record.due_date === undefined ? null : String(record.due_date),
      usage_total: roundMoney(toNumber(record.usage_total as string | number)),
      monthly_fee: roundMoney(toNumber(record.monthly_fee as string | number)),
      net_total: roundMoney(toNumber((record.net_total ?? record.total) as string | number)),
      vat_rate: toNumber((record.vat_rate ?? 0) as string | number),
      vat_amount: roundMoney(toNumber((record.vat_amount ?? 0) as string | number)),
      gross_total: roundMoney(toNumber((record.gross_total ?? record.total) as string | number)),
      total: roundMoney(toNumber(record.total as string | number)),
      currency: String(record.currency),
      status: String(record.status),
      e_factura_status: record.e_factura_status === undefined ? "netrimis" : String(record.e_factura_status),
      generated_by: record.generated_by === undefined ? "manual" : String(record.generated_by),
      paid_at: record.paid_at === null || record.paid_at === undefined ? null : String(record.paid_at),
      notes: record.notes === null || record.notes === undefined ? null : String(record.notes),
      created_at: String(record.created_at),
    };
  }

  /**
   * MED-BILL-010: componentele facturii pentru o clinica si o perioada.
   *
   * Factura = abonamentul lunar + ce trece peste cotele incluse (la pretul de depasire al
   * abonamentului) + add-on-urile pe volum (per programare / per apel). TVA se aplica pe total.
   */
  private async buildInvoiceDraft(clinicId: number, from: string, to: string): Promise<{
    lines: Array<{
      line_kind: string;
      description: string;
      unit: string;
      quantity: number;
      unit_price: number;
      net_amount: number;
      vat_rate: number;
      vat_amount: number;
      gross_amount: number;
      metadata: Record<string, unknown>;
    }>;
    net: number;
    monthlyFee: number;
    usageTotal: number;
    currency: string;
    planName: string;
    buyer: Record<string, unknown>;
  }> {
    const vatRate = toNumber(process.env.INVOICE_VAT_RATE ?? "21");
    const clinic = await this.repository.getClinic(clinicId, from, to);

    if (clinic === null) {
      throw new ResourceNotFoundException("Clinica nu exista.");
    }

    const [channelRows, plans, addons, addonUsage, buyerRow] = await Promise.all([
      this.repository.getChannelSummary(clinicId, from, to),
      this.repository.listPlans(),
      this.repository.listPlanAddons(),
      this.repository.listClinicAddonUsage(from, to),
      this.repository.getClinicBuyer(clinicId),
    ]);

    const plan =
      clinic.plan_id === 0 || clinic.plan_id === undefined
        ? undefined
        : plans.find((item) => Number(item.plan_id) === Number(clinic.plan_id));
    const platformChannels = this.buildChannelTotals(channelRows);

    const line = (
      kind: string,
      description: string,
      unit: string,
      quantity: number,
      unitPrice: number,
      metadata: Record<string, unknown> = {},
    ): {
      line_kind: string;
      description: string;
      unit: string;
      quantity: number;
      unit_price: number;
      net_amount: number;
      vat_rate: number;
      vat_amount: number;
      gross_amount: number;
      metadata: Record<string, unknown>;
    } => {
      const net = roundMoney(quantity * unitPrice);
      const vat = roundMoney((net * vatRate) / 100);

      return {
        line_kind: kind,
        description,
        unit,
        quantity: Number(quantity.toFixed(2)),
        unit_price: Number(unitPrice.toFixed(4)),
        net_amount: net,
        vat_rate: vatRate,
        vat_amount: vat,
        gross_amount: roundMoney(net + vat),
        metadata,
      };
    };

    const lines: Array<ReturnType<typeof line>> = [];
    const monthlyFee = roundMoney(toNumber(clinic.monthly_fee));
    const planName = plan?.plan_name ?? clinic.plan_name ?? "Standard";
    const periodLabel = `${from} - ${to}`;

    if (monthlyFee > 0) {
      lines.push(
        line("abonament", `Abonament ${planName}, perioada ${periodLabel}`, "luna", 1, monthlyFee, { plan: planName }),
      );
    }

    const consumCanal = (channel: string): { quantity: number; amount: number } => {
      const rows = platformChannels.filter((item) => item.channel === channel);

      return {
        quantity: rows.reduce((sum, item) => sum + item.quantity, 0),
        amount: roundMoney(rows.reduce((sum, item) => sum + item.amount, 0)),
      };
    };

    /** MED-BILL-015: consum cumulat pe mai multe canale (voce primita + facuta = o singura cota). */
    const consumCanale = (channels: string[]): { quantity: number; amount: number; detaliu: string } => {
      const parti = channels.map((channel) => ({ channel, ...consumCanal(channel) }));

      return {
        quantity: Number(parti.reduce((sum, item) => sum + item.quantity, 0).toFixed(2)),
        amount: roundMoney(parti.reduce((sum, item) => sum + item.amount, 0)),
        detaliu: parti.map((item) => `${item.channel}: ${item.quantity}`).join(", "),
      };
    };

    // MED-BILL-016: add-on-ul de apel vocal se vinde cu un pret care acopera 2 minute de
    // convorbire per apel. Minutele in iesire ale acelor apeluri se scad din linia de minute,
    // altfel acelasi apel ar fi facturat o data ca minute si o data ca add-on.
    const MINUTE_PER_APEL_ADDON = 2;
    const addonUsageRow = addonUsage.find((row) => Number(row.clinic_id) === clinicId);
    const minuteVoceAcoperiteDeAddon = Number(
      Math.min(
        consumCanal("voice_outbound").quantity,
        Number(addonUsageRow?.reminder_voice_units ?? 0) * MINUTE_PER_APEL_ADDON,
      ).toFixed(2),
    );

    const canale: Array<{
      channels: string[];
      label: string;
      unit: string;
      included: number;
      price: number;
      /** Unitati deja acoperite de un add-on (nu se factureaza a doua oara). */
      acoperit?: number;
      notaAcoperire?: string;
    }> = [
      {
        // MED-BILL-016 (modelul comercial al clinicii): abonamentul include minutele PRIMITE
        // (apelurile preluate de agent). Apelurile de reconfirmare (in iesire) NU fac parte din
        // abonament - ele se vand prin add-on-ul "apel vocal de reconfirmare". De aceea minutele
        // in iesire acoperite de add-on se scad aici, ca sa nu fie facturate de doua ori.
        channels: ["voice_inbound"],
        label: "Depasire minute voce (apeluri primite)",
        unit: "minut",
        included: plan === undefined ? 0 : Number(plan.included_voice_minutes),
        price: plan === undefined ? 0 : Number(plan.overage_voice_minute_price ?? 0),
      },
      {
        channels: ["voice_outbound"],
        label: "Depasire minute voce (apeluri in iesire)",
        unit: "minut",
        included: 0,
        price: plan === undefined ? 0 : Number(plan.overage_voice_minute_price ?? 0),
        acoperit: minuteVoceAcoperiteDeAddon,
        notaAcoperire:
          minuteVoceAcoperiteDeAddon > 0
            ? `${minuteVoceAcoperiteDeAddon.toFixed(2)} min acoperite de add-on-ul de apel`
            : undefined,
      },
      {
        channels: ["sms"],
        label: "Depasire SMS (segmente peste cota)",
        unit: "segment",
        included: plan === undefined ? 0 : Number(plan.included_sms_segments),
        price: plan === undefined ? 0 : Number(plan.overage_sms_segment_price ?? 0),
      },
      {
        channels: ["email"],
        label: "Depasire emailuri (peste cota)",
        unit: "mesaj",
        included: plan === undefined ? 0 : Number(plan.included_email_messages),
        price: plan === undefined ? 0 : Number(plan.overage_email_price ?? 0),
      },
      {
        channels: ["whatsapp"],
        label: "Depasire mesaje WhatsApp (peste cota)",
        unit: "mesaj",
        included: plan === undefined ? 0 : Number(plan.included_whatsapp_messages),
        price: plan === undefined ? 0 : Number(plan.overage_whatsapp_price ?? 0),
      },
    ];

    let usageTotal = 0;

    for (const canal of canale) {
      const consum = consumCanale(canal.channels);
      const acoperit = Math.min(Number(canal.acoperit ?? 0), consum.quantity);
      const facturabil = Math.max(0, Number((consum.quantity - acoperit).toFixed(2)));
      const depasire = Math.max(0, Number((facturabil - canal.included).toFixed(2)));

      if (depasire <= 0) {
        continue;
      }

      // fara pret de depasire in abonament se foloseste tariful mediu din consum
      const pret =
        canal.price > 0 ? canal.price : Number((consum.amount / Math.max(consum.quantity, 0.01)).toFixed(4));

      if (pret <= 0) {
        continue;
      }

      lines.push(
        line(
          "depasire",
          `${canal.label} (cota inclusa ${canal.included}${canal.notaAcoperire === undefined ? "" : `, ${canal.notaAcoperire}`})`,
          canal.unit,
          depasire,
          pret,
          {
            channels: canal.channels,
            consum: consum.quantity,
            cota: canal.included,
            acoperit_de_addon: acoperit,
            detaliu: consum.detaliu,
          },
        ),
      );
      usageTotal += roundMoney(depasire * pret);
    }

    for (const addon of addons.filter((item) => Number(item.plan_id) === Number(plan?.plan_id) && item.is_active)) {
      const unitati =
        addon.service_key === "reminder_voice"
          ? addonUsageRow?.reminder_voice_units ?? 0
          : addonUsageRow?.reminder_sms_units ?? 0;
      const facturabile = Math.max(0, Number(unitati) - addon.included_units);

      if (facturabile <= 0) {
        continue;
      }

      const pret = toNumber(addon.unit_price);

      lines.push(
        line(
          "addon",
          `${PLAN_ADDONS.find((item) => item.key === addon.service_key)?.label ?? addon.service_key} (cota inclusa ${addon.included_units})`,
          addon.unit_label,
          facturabile,
          pret,
          { service_key: addon.service_key, unitati: Number(unitati), cota: addon.included_units },
        ),
      );
      usageTotal += roundMoney(facturabile * pret);
    }

    return {
      lines,
      net: roundMoney(lines.reduce((sum, item) => sum + item.net_amount, 0)),
      monthlyFee,
      usageTotal: roundMoney(usageTotal),
      currency: clinic.currency,
      planName,
      buyer: {
        name: buyerRow?.legal_name ?? buyerRow?.display_name ?? clinic.display_name,
        cui: buyerRow?.registration_number ?? null,
        reg_com: buyerRow?.registration_number ?? null,
        address: buyerRow?.address ?? null,
        email: buyerRow?.email ?? clinic.billing_contact_email ?? null,
        phone: buyerRow?.phone ?? null,
        is_vat_payer: buyerRow?.is_vat_payer === true,
      },
    };
  }

  /** Datele noastre de facturare (furnizor) - configurabile din .env. */
  private buildSellerSnapshot(): Record<string, unknown> {
    const env = (key: string, fallback: string): string =>
      (process.env[key] ?? "").trim() === "" ? fallback : (process.env[key] as string).trim();

    return {
      name: env("INVOICE_SELLER_NAME", "CARPULSE SRL"),
      cui: env("INVOICE_SELLER_CUI", "38260300"),
      reg_com: env("INVOICE_SELLER_REG_COM", "J16/2548/2017"),
      address: env("INVOICE_SELLER_ADDRESS", "Str. Arh. Constantin Iotzu nr. 1, bl. 153B, sc. 1, ap. 7, Craiova, Dolj"),
      iban: env("INVOICE_SELLER_IBAN", ""),
      bank: env("INVOICE_SELLER_BANK", ""),
      email: env("INVOICE_SELLER_EMAIL", "contact@agentok.ro"),
      phone: env("INVOICE_SELLER_PHONE", "0765 336 227"),
      capital: env("INVOICE_SELLER_CAPITAL", ""),
      vat_payer: env("INVOICE_VAT_RATE", "21") !== "0",
    };
  }

  async exportCsv(clinicId: number, from?: string, to?: string): Promise<string> {    const period = resolvePeriod(from, to);
    const events = await this.repository.getRecentEvents(clinicId, period.from, period.to, 500);

    const escape = (value: unknown): string => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const header = [
      "data",
      "canal",
      "furnizor",
      "cantitate",
      "unitate",
      "tarif_unitar",
      "valoare",
      "moneda",
      "status",
      "referinta",
    ].join(",");
    const lines = events.map((event) =>
      [
        escape(new Date(event.occurred_at).toISOString()),
        escape(event.channel),
        escape(event.provider),
        escape(event.quantity),
        escape(event.unit),
        escape(event.unit_cost),
        escape(event.amount),
        escape(event.currency),
        escape(event.status),
        escape(event.reference_id ?? ""),
      ].join(","),
    );

    return [header, ...lines].join("\n");
  }
}
