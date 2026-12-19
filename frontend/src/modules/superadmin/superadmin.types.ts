/** Tipurile zonei de platforma (superadmin), identice cu raspunsurile API. */

export interface SuperadminClinic {
  clinic_id: number;
  display_name: string;
  is_active: boolean;
  created_at: string;
  legal_name: string;
  registration_number: string;
  legal_representative: string;
  address: string;
  phone: string;
  email: string;
  plan_name: string;
  monthly_fee: number;
  currency: string;
  is_billing_active: boolean;
  billing_contact_email: string;
  billing_notes: string;
  doctors_count: number;
  specializations_count: number;
  users_count: number;
  patients_count: number;
  appointments_total: number;
  appointments_period: number;
  appointments_next_30_days: number;
  usage_amount_period: number;
  usage_amount_month: number;
  usage_amount_total: number;
  last_usage_at: string | null;
  /** MED-VOICE-ASSIGN-001: agentul vocal si numarul de telefon al clinicii. */
  voice_agent_id: string;
  voice_agent_name: string;
  voice_phone_number: string;
  voice_phone_number_id: string;
  voice_agent_active: boolean;
  voice_enabled: boolean;
}

export interface ClinicVoiceAgentInput {
  agent_id?: string;
  agent_name?: string;
  phone_number?: string;
  phone_number_id?: string;
  is_active?: boolean;
  notes?: string;
}

/**
 * MED-SAAS-004: gateway-ul SMS este o setare de PLATFORMA (un singur cont pentru toate
 * clinicile). Aici se vad doar starea credentialelor, niciodata secretele.
 */
export interface PlatformSmsMessaging {
  provider_name: string;
  sender_name: string;
  username: string;
  username_set: boolean;
  password_set: boolean;
  token_set: boolean;
  is_configured: boolean;
  updated_at: string | null;
}

export interface PlatformSmsMessagingInput {
  provider_name?: string;
  sender_name?: string;
  username?: string;
  /** Gol = pastreaza parola existenta. */
  password?: string | null;
  /** Gol = pastreaza tokenul existent. */
  token?: string | null;
}

/** MED-SAAS-004: cum trimite SMS-urile o clinica (override peste gateway-ul platformei). */
export interface ClinicSmsGateway {
  clinic_id: number;
  source: "clinic" | "platform" | "environment" | "none";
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

export interface ClinicSmsGatewayInput {
  sender_name?: string;
  patient_action_base_path?: string | null;
  /** MED-TPL-001: sabloanele SMS ale clinicii (absente = pastreaza, gol = revine la implicit). */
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

/** MED-SAAS-004: rezultatul unui SMS de test trimis din platforma. */
export interface ClinicSmsTestResult {
  history_id: string | null;
  phone_number: string;
  message: string;
  status: string;
  sent_at: string;
  provider_response: string | null;
}

export interface UsageChannelTotal {
  channel: string;
  channel_label: string;
  quantity: number;
  amount: number;
  events: number;
  /** Unitati consumate real: convorbiri la voce, mesaje la SMS/email. */
  count: number;
  /** Evenimente inregistrate dar nefacturabile (ex. SMS cu eroare). */
  failed_events: number;
  /** La voce: numarul de convorbiri (minutele se numara o data, nu per furnizor). */
  conversations?: number;
  providers: Array<{ provider: string; quantity: number; amount: number; events: number; count: number }>;
}

export interface SuperadminOverview {
  from: string;
  to: string;
  currency: string;
  totals: {
    clinics_total: number;
    clinics_active: number;
    patients_total: number;
    doctors_total: number;
    users_total: number;
    appointments_period: number;
    sms_period: number;
    calls_period: number;
    usage_period: number;
    usage_month: number;
    monthly_recurring_revenue: number;
    invoices_outstanding: number;
    invoices_paid_total: number;
    invoices_outstanding_count: number;
    invoices_overdue_count: number;
  };
  channels: UsageChannelTotal[];
  clinics: SuperadminClinic[];
  unconfigured_prices: string[];
}

export interface ClinicCounters {
  doctors_total: number;
  specializations_total: number;
  users_total: number;
  patients_total: number;
  appointments_created_period: number;
  appointments_period: number;
  appointments_cancelled_period: number;
  appointments_next_30_days: number;
  sms_period: number;
  sms_sent_period: number;
  calls_period: number;
  calls_billed_period: number;
  voice_requests_period: number;
  calls_logged_period: number;
  voice_minutes_period: number;
  messages_period: number;
  messages_sent_period: number;
  sms_gateway_configured: number;
}

export interface UsageEvent {
  usage_id: number;
  channel: string;
  provider: string;
  quantity: number;
  unit: string;
  unit_cost: number;
  amount: number;
  currency: string;
  status: string;
  reference_type: string | null;
  reference_id: string | null;
  occurred_at: string;
  metadata: Record<string, unknown>;
}

/** MED-ONB-001: un punct din checklist-ul "gata de pacienti". */
export interface ClinicReadinessItem {
  key: string;
  label: string;
  ok: boolean;
  required: boolean;
  detail: string;
  fix_hint: string;
}

export interface ClinicReadiness {
  clinic_id: number;
  display_name: string;
  ready: boolean;
  required_done: number;
  required_total: number;
  items: ClinicReadinessItem[];
}

export interface FinancialBillingPreview {
  plan_name: string;
  subscription: number;
  overage_total: number;
  addon_total: number;
  net_total: number;
  vat_rate: number;
  vat_amount: number;
  gross_total: number;
  included: { voice_minutes: number; sms_segments: number; email_messages: number; whatsapp_messages: number };
  lines: Array<{
    line_kind: string;
    description: string;
    unit: string;
    quantity: number;
    unit_price: number;
    net_amount: number;
    gross_amount: number;
  }>;
}

export interface ClinicFinancialReport {
  clinic_id: number;
  from: string;
  to: string;
  currency: string;
  monthly_fee: number;
  usage_total: number;
  total: number;
  /** Ce se factureaza efectiv: abonament + depasiri peste cota + add-on-uri, cu TVA. */
  billing: FinancialBillingPreview;
  counters: ClinicCounters;
  channels: UsageChannelTotal[];
  daily: Array<{ day: string; channel: string; quantity: number; amount: number }>;
  events: UsageEvent[];
  unconfigured_prices: string[];
  invoices: InvoiceSummary;
}

export interface InvoiceSummary {
  outstanding: number;
  paid_total: number;
  outstanding_count: number;
  overdue_count: number;
  invoices_total: number;
}

export interface ClinicInvoice {
  invoice_id: number;
  clinic_id: number;
  invoice_series: string;
  invoice_number: string;
  period_from: string;
  period_to: string;
  issue_date: string;
  due_date: string | null;
  usage_total: number;
  monthly_fee: number;
  net_total: number;
  vat_rate: number;
  vat_amount: number;
  gross_total: number;
  total: number;
  currency: string;
  status: "draft" | "issued" | "paid" | "cancelled";
  e_factura_status: string;
  generated_by: string;
  paid_at: string | null;
  notes: string | null;
  created_at: string;
  /** MED-BILL-024: ultima trimitere pe email (daca exista). */
  last_sent_to?: string | null;
  last_sent_at?: string | null;
}

/** MED-BILL-010: o linie de factura. */
export interface ClinicInvoiceLine {
  line_no: number;
  line_kind: string;
  description: string;
  unit: string;
  quantity: number;
  unit_price: number;
  net_amount: number;
  vat_rate: number;
  vat_amount: number;
  gross_amount: number;
}

/** MED-BILL-011: acoperirea facturarii pe o perioada. */
export interface InvoiceCoverageRow {
  clinic_id: number;
  clinic_name: string;
  plan_name: string;
  is_billing_active: boolean;
  usage_amount: number;
  usage_events: number;
  invoiced_net: number;
  invoices: number;
  missing: boolean;
}

export interface InvoiceCoverage {
  from: string;
  to: string;
  rows: InvoiceCoverageRow[];
  unbilled_clinics: number;
}

/** MED-BILL-020: o factura emisa, asa cum apare in lista de platforma (include si clinica). */
export interface PlatformInvoice extends ClinicInvoice {
  clinic_name: string;
}

/**
 * MED-BILL-020: lista facturilor pe toate clinicile + sumarul filtrului curent
 * (tabelul si cifrele sunt mereu consecvente).
 */
export interface PlatformInvoicesPayload {
  invoices: PlatformInvoice[];
  summary: InvoiceSummary;
  filters: { clinic_id: number | null; status: string | null; search: string | null };
}

export interface ClinicInvoicesPayload {
  clinic_id: number;
  currency: string;
  invoices: ClinicInvoice[];
  summary: InvoiceSummary;
}

export interface PlatformPricing {
  price_key: string;
  label: string;
  channel: string;
  unit: string;
  unit_cost: number;
  currency: string;
  notes: string | null;
  is_active: boolean;
  updated_at: string;
  reference_usd: number | null;
  reference_source: string | null;
  previous_unit_cost: number | null;
  previous_recorded_at: string | null;
  last_change_at: string | null;
}

export interface PlatformFxRate {
  currency: string;
  rate: number;
  source: string;
  recorded_at: string;
}

export interface PricingOverview {
  pricing: PlatformPricing[];
  fx_rate: PlatformFxRate | null;
}

export interface ClinicUser {
  user_id: number;
  clinic_id: number;
  email: string;
  user_role_label: string;
  is_active: boolean;
  /** MED-SAAS-010: contul de medic alocat (users.doctor_id). */
  doctor_id: number | null;
  doctor_display_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClinicDoctorOption {
  doctor_id: number;
  display_name: string;
  is_active: boolean;
}

export interface VoiceSyncResult {
  configured: boolean;
  scanned: number;
  recorded: number;
  skipped: number;
  /** Convorbiri existente reincadrate corect (iesire <-> primire). */
  reclassified: number;
  errors: string[];
}

export interface PlatformUsageReport {
  from: string;
  to: string;
  currency: string;
  usage_total: number;
  channels: UsageChannelTotal[];
  daily: Array<{ day: string; channel: string; quantity: number; amount: number; events: number }>;
  clinics: SuperadminClinic[];
  unconfigured_prices: string[];
}

export interface PlatformService {
  key: "sms" | "whatsapp" | "voice_agent" | "email";
  label: string;
}

export interface PlatformPlan {
  plan_id: number;
  plan_name: string;
  monthly_fee: number;
  currency: string;
  included_sms_segments: number;
  included_whatsapp_messages: number;
  included_voice_minutes: number;
  included_email_messages: number;
  /** Pret RON pe unitate peste cota inclusa; null = se foloseste tariful platformei. */
  overage_sms_segment_price: number | null;
  overage_voice_minute_price: number | null;
  overage_email_price: number | null;
  overage_whatsapp_price: number | null;
  /** Pretul aplicat efectiv (al abonamentului sau, daca lipseste, tariful platformei). */
  overage_effective: {
    sms_segment: number;
    voice_minute: number;
    email_message: number;
    whatsapp_message: number;
  };
  /** Add-on-uri vandute pe unitate (per programare / per apel). */
  addons: PlatformAddon[];
  includes_voice_agent: boolean;
  description: string | null;
  is_active: boolean;
  updated_at: string;
}

/** MED-BILL-008: add-on facturat pe unitate (per programare / per apel). */
export interface PlatformAddon {
  addon_id: number;
  service_key: string;
  unit_label: string;
  included_units: number;
  unit_price: number;
  notes: string | null;
  is_active: boolean;
  updated_at: string;
}

export interface PlatformAddonService {
  key: string;
  label: string;
  unit_label: string;
  /**
   * MED-REMINDERS-003: add-on care trebuie pornit EXPLICIT pe clinica (implicit oprit).
   * Ex. apelul automat de reconfirmare: `null` in `addon_switches` inseamna oprit, nu „activ implicit”.
   */
  is_opt_in?: boolean;
}

export interface PlanClinic {
  clinic_id: number;
  display_name: string;
  is_active: boolean;
  plan_id: number | null;
  plan_name: string;
  monthly_fee: number;
  currency: string;
  services: Record<string, boolean>;
  /**
   * MED-SAAS-008: starea explicita a serviciilor de outbound (add-on-uri facturate pe unitate).
   * `null` = nu s-a setat per clinica, deci serviciul este activ (vine din abonament).
   */
  addon_switches: Record<string, boolean | null>;
  usage: { sms: number; whatsapp: number; voice_minutes: number; email: number };
  addon_usage: { reminder_sms: number; reminder_voice: number };
}

export interface PlansOverview {
  services: PlatformService[];
  addon_services: PlatformAddonService[];
  plans: PlatformPlan[];
  clinics: PlanClinic[];
}

/**
 * MED-CALLS-001: sumarul apelurilor vocale (agent, apelant, rezultat).
 * `outcome` este eticheta de raport dedusa din transcript, nu o garantie.
 */
export type CallOutcome =
  | "programat"
  | "hold_neconfirmat"
  | "eroare_calendar"
  | "eroare_telefon"
  | "eroare_sistem"
  | "informational"
  | "fara_programare";

export interface CallSummaryItem {
  conversation_id: string;
  started_at: string;
  duration_secs: number;
  direction: string | null;
  agent_id: string;
  agent_name: string;
  caller_number: string | null;
  outcome: CallOutcome;
  outcome_label: string;
  error_code: string | null;
  error_text: string | null;
  tools: string[];
  /** MED-CALLS-002: programarea creata in apel (null daca nu s-a programat). */
  appointment_id: number | null;
  /** MED-CALLS-002: ce s-a intamplat dupa apel (SMS, reminder, callback). */
  tracking: CallTracking;
}

/** MED-CALLS-002: starile posibile ale unui pas de urmarire. */
export type CallTrackingState = "sent" | "failed" | "pending" | null;

export interface CallTracking {
  appointment: boolean;
  sms: CallTrackingState;
  reminder: CallTrackingState;
  callback: boolean;
  callback_promised_only: boolean;
}

export interface CallSummaryPayload {
  from: string;
  to: string;
  page: number;
  page_size: number;
  total: number;
  scanned: number;
  items: CallSummaryItem[];
  summary: {
    total: number;
    converted: number;
    failed: number;
    informational: number;
    conversion_rate: number;
  };
  message: string | null;
}

/**
 * MED-SAAS-009: setarile tehnice ale clinicii (fus orar, canal implicit, memento, revenire).
 * Se vad si se schimba doar din platforma, pe clinica respectiva (cererea utilizatorului,
 * 19.12.2026: „orice setare tehnica se face din Platforma pe clinica respectiva”).
 */
export interface ClinicTechnicalSettings {
  clinic_id: number;
  timezone: string;
  default_channel_type: string;
  appointment_reminder_hours_before: number;
  follow_up_delay_days: number;
  updated_at: string | null;
}

export interface ClinicTechnicalSettingsInput {
  timezone: string;
  default_channel_type: string;
  appointment_reminder_hours_before: number;
  follow_up_delay_days: number;
}
