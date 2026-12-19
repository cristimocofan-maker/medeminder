/** Tipurile zonei de platforma (superadmin): clinici, abonamente, consum, tarife. */

export interface ClinicListItemRecord {
  clinic_id: number;
  display_name: string;
  is_active: boolean;
  created_at: string;
  plan_name: string;
  monthly_fee: string | number;
  currency: string;
  is_billing_active: boolean;
  billing_contact_email: string;
  doctors_count: number;
  specializations_count: number;
  users_count: number;
  patients_count: number;
  appointments_total: number;
  appointments_period: number;
  appointments_next_30_days: number;
  usage_amount_period: string | number;
  usage_amount_month: string | number;
  usage_amount_total: string | number;
  last_usage_at: string | null;
  voice_agent_id: string;
  voice_agent_name: string;
  voice_phone_number: string;
  voice_phone_number_id: string;
  voice_agent_active: boolean;
  voice_enabled: boolean;
}

export interface ClinicDetailsRecord extends ClinicListItemRecord {
  billing_notes: string;
  plan_id: string | number;
  legal_name: string;
  registration_number: string;
  legal_representative: string;
  address: string;
  phone: string;
  email: string;
}

export interface ClinicCountersRecord {
  doctors_total: number;
  specializations_total: number;
  users_total: number;
  patients_total: number;
  /** Programari inregistrate in perioada (data crearii). */
  appointments_created_period: number;
  /** Programari cu data programata in perioada. */
  appointments_period: number;
  appointments_cancelled_period: number;
  appointments_next_30_days: number;
  /** SMS-uri inregistrate in perioada (toate statusurile). */
  sms_period: number;
  /** SMS-uri trimise cu succes in perioada (cele facturabile). */
  sms_sent_period: number;
  /** Apeluri (convorbiri distincte) in perioada. */
  calls_period: number;
  calls_billed_period: number;
  voice_requests_period: number;
  calls_logged_period: number;
  /** Minute de convorbire facturate in perioada. */
  voice_minutes_period: number;
  messages_period: number;
  messages_sent_period: number;
  sms_gateway_configured: number;
}

export interface UsageChannelSummaryRecord {
  channel: string;
  provider: string;
  quantity: string | number;
  amount: string | number;
  events: number;
  billable_events: number;
  currency: string;
}

export interface UsageDailySummaryRecord {
  day: string;
  channel: string;
  quantity: string | number;
  amount: string | number;
}

export interface UsageEventRecord {
  usage_id: number;
  channel: string;
  provider: string;
  quantity: string | number;
  unit: string;
  unit_cost: string | number;
  amount: string | number;
  currency: string;
  status: string;
  reference_type: string | null;
  reference_id: string | null;
  occurred_at: string;
  metadata: Record<string, unknown>;
}

export interface PlatformPricingRecord {
  price_key: string;
  label: string;
  channel: string;
  unit: string;
  unit_cost: string | number;
  currency: string;
  notes: string | null;
  is_active: boolean;
  updated_at: string;
  reference_usd?: string | number | null;
  reference_source?: string | null;
  previous_unit_cost?: string | number | null;
  previous_recorded_at?: string | null;
  last_change_at?: string | null;
}

export interface PlatformPricingHistoryRecord {
  price_key: string;
  unit_cost: string | number;
  currency: string;
  source: string;
  recorded_at: string;
}

export interface PlatformFxRateRecord {
  currency: string;
  rate: string | number;
  source: string;
  recorded_at: string;
}

export interface PlatformOverviewTotalsRecord {
  clinics_total: number;
  clinics_active: number;
  patients_total: number;
  doctors_total: number;
  users_total: number;
  appointments_period: number;
  sms_period: number;
  calls_period: number;
  usage_period: string | number;
  usage_month: string | number;
  monthly_recurring_revenue: string | number;
}

export interface ClinicUserRecord {
  user_id: number;
  clinic_id: number;
  email: string;
  user_role_label: string;
  is_active: boolean;
  doctor_id: number | null;
  doctor_display_name: string | null;
  created_at: string;
  updated_at: string;
}

/** MED-SAAS-010: medicii clinicii, pentru selectul „cont de medic alocat”. */
export interface ClinicDoctorOptionRecord {
  doctor_id: number;
  display_name: string;
  is_active: boolean;
}

/** Sumarul facturilor (sume calculate in SQL din clinic_invoices). */
export interface InvoiceSummaryRecord {
  outstanding: string | number;
  paid_total: string | number;
  outstanding_count: number;
  overdue_count: number;
  invoices_total: number;
}

export interface InvoiceView {
  invoice_id: number;
  clinic_id: number;
  invoice_number: string;
  period_from: string;
  period_to: string;
  issue_date: string;
  due_date: string | null;
  usage_total: number;
  monthly_fee: number;
  total: number;
  currency: string;
  status: string;
  paid_at: string | null;
  notes: string | null;
  created_at: string;
}

/** Abonament (plan) cu serviciile/cotele incluse. */
export interface PlatformPlanRecord {
  plan_id: number;
  plan_name: string;
  monthly_fee: string | number;
  currency: string;
  included_sms_segments: number;
  included_whatsapp_messages: number;
  included_voice_minutes: string | number;
  included_email_messages: number;
  /** Pret RON pe unitate pentru depasirea cotei; null = tariful platformei. */
  overage_sms_segment_price: string | number | null;
  overage_voice_minute_price: string | number | null;
  overage_email_price: string | number | null;
  overage_whatsapp_price: string | number | null;
  includes_voice_agent: boolean;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ClinicServicesRow {
  clinic_id: number;
  display_name: string;
  is_active: boolean;
  plan_id: number;
  plan_name: string;
  monthly_fee: string | number;
  currency: string;
}

export interface ServiceAssignmentRow {
  clinic_id: number;
  service_key: string;
  is_enabled: boolean;
}

export interface ClinicMonthUsageRow {
  clinic_id: number;
  sms_used: string | number;
  whatsapp_used: string | number;
  voice_minutes_used: string | number;
  email_used: string | number;
}

/** Datele legale ale clinicii (cumparatorul) pentru factura. */
export interface ClinicBuyerRow {
  clinic_id: number;
  display_name: string;
  legal_name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  registration_number: string | null;
  is_vat_payer: boolean;
  vat_rate: string | number | null;
}

/** MED-BILL-010: o linie de factura (abonament, depasire pe canal, add-on). */
export interface ClinicInvoiceLineRecord {
  line_id: string | number;
  invoice_id: string | number;
  line_no: number;
  line_kind: string;
  description: string;
  unit: string;
  quantity: string | number;
  unit_price: string | number;
  net_amount: string | number;
  vat_rate: string | number;
  vat_amount: string | number;
  gross_amount: string | number;
  metadata: Record<string, unknown> | null;
}

/** Acoperirea facturarii: consum in perioada vs ce s-a facturat pe acea perioada. */
export interface InvoiceCoverageRow {
  clinic_id: number;
  display_name: string;
  created_at: string;
  billing_start_date: string | null;
  plan_id: number | string;
  plan_name: string;
  monthly_fee: string | number;
  is_billing_active: boolean;
  usage_amount: string | number;
  usage_events: number;
  invoiced_net: string | number;
  invoices: number;
}

/** MED-BILL-008: add-on vandut pe unitate (ex. per programare reconfirmata). */
export interface PlatformAddonRecord {
  addon_id: number;
  plan_id: number;
  service_key: string;
  unit_label: string;
  included_units: number;
  unit_price: string | number;
  notes: string | null;
  is_active: boolean;
  updated_at: string;
}

/** Unitatile de add-on consumate in luna curenta de o clinica. */
export interface ClinicAddonUsageRow {
  clinic_id: number;
  reminder_sms_units: number;
  reminder_voice_units: number;
}

/** MED-ONB-001: datele brute din baza folosite pentru checklist-ul de pregatire. */
export interface ClinicReadinessRecord {
  clinic_id: number;
  display_name: string;
  legal_name: string;
  address: string;
  phone: string;
  email: string;
  registration_number: string;
  legal_representative: string;
  plan_id: number;
  plan_name: string;
  billing_start_date: string;
  locations: number;
  locations_with_address: number;
  doctors: number;
  schedules: number;
  services: number;
  users_count: number;
  admins: number;
  sms_gateway: number;
  /** MED-SAAS-006: gateway-ul global al platformei (setarea din platform_settings). */
  sms_gateway_platform: number;
  template_confirmation: number;
  template_reminder: number;
  sms_base_path: number;
  voice_agent: number;
}

/** MED-ONB-001: un punct din checklist-ul "gata de pacienti". */
export interface ClinicReadinessItem {
  key: string;
  label: string;
  ok: boolean;
  /** Obligatoriu pentru a primi pacienti (altfel e recomandare). */
  required: boolean;
  detail: string;
  fix_hint: string;
}

export interface ClinicReadinessView {
  clinic_id: number;
  display_name: string;
  ready: boolean;
  required_done: number;
  required_total: number;
  items: ClinicReadinessItem[];
}

export interface ClinicView {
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
  voice_agent_id: string;
  voice_agent_name: string;
  voice_phone_number: string;
  voice_phone_number_id: string;
  voice_agent_active: boolean;
  voice_enabled: boolean;
}

export interface UsageChannelTotal {
  channel: string;
  channel_label: string;
  quantity: number;
  amount: number;
  events: number;
  /** Numarul real de unitati consumate: convorbiri la voce, mesaje la SMS/email. */
  count: number;
  /** Evenimente inregistrate dar nefacturabile (ex. SMS cu eroare). */
  failed_events: number;
  /** Numarul de convorbiri (minutele se inregistreaza o data per furnizor, nu de doua ori). */
  conversations?: number;
  providers: Array<{ provider: string; quantity: number; amount: number; events: number; count: number }>;
}

/**
 * MED-BILL-014: ce se factureaza efectiv (abonament + depasiri peste cota + add-on-uri),
 * calculat cu aceeasi logica folosita la emiterea facturii, nu cu consumul integral.
 */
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

export interface FinancialReportView {
  clinic_id: number;
  from: string;
  to: string;
  currency: string;
  monthly_fee: number;
  usage_total: number;
  total: number;
  /** Ce urmeaza sa se factureze (abonament + depasiri + add-on-uri, net/TVA/brut). */
  billing: FinancialBillingPreview;
  counters: ClinicCountersRecord;
  channels: UsageChannelTotal[];
  daily: Array<{ day: string; channel: string; quantity: number; amount: number }>;
  events: UsageEventRecord[];
  unconfigured_prices: string[];
  invoices: {
    outstanding: number;
    paid_total: number;
    outstanding_count: number;
    overdue_count: number;
    invoices_total: number;
  };
}

export interface PlatformOverviewView {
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
  clinics: ClinicView[];
  unconfigured_prices: string[];
}

/** MED-SAAS-003: gateway-ul SMS al clinicii (credentiale criptate in baza de date). */
export interface ClinicSmsGatewayRecord {
  clinic_id: number;
  sms_provider_name: string | null;
  sms_sender_name: string | null;
  sms_username: string | null;
  sms_password: string | null;
  sms_token: string | null;
  sms_test_number: string | null;
  sms_test_message: string | null;
  sms_is_primary_gateway: boolean;
  sms_patient_action_base_path: string | null;
  sms_last_checked_at: string | null;
  updated_at: string;
}

/** MED-SAAS-003: un SMS trimis din platforma, inregistrat in istoricul clinicii. */
export interface SmsHistoryRecord {
  id: string | number;
  clinic_id: number;
  phone_number: string;
  message: string;
  template_key: string | null;
  status: string;
  provider_response: string | null;
  created_at: string;
}

/**
 * MED-SAAS-009: setarile tehnice ale clinicii (fus orar, canal implicit, memento, revenire).
 * Se editeaza doar din platforma, pe clinica respectiva; in aplicatia clinicii nu se afiseaza.
 */
export interface ClinicTechnicalSettingsRecord {
  clinic_id: number;
  timezone: string;
  default_channel_type: string;
  appointment_reminder_hours_before: number;
  follow_up_delay_days: number;
  updated_at: string | null;
}
