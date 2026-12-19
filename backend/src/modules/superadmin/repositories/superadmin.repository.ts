import type { DatabaseClient } from "../../../shared/types/database.types";
import { callReminderStatusQuery, callSmsStatusQuery } from "./call-tracking.queries";
import {
  superadminClinicLegalUpdateQuery,
  superadminClinicLocationInsertQuery,
  superadminClinicOnboardingSettingsQuery,
  superadminClinicProfileUpdateQuery,
  superadminClinicReadinessQuery,
} from "./superadmin.onboarding.queries";
import { buildInvoiceHtml } from "../services/invoice-document.service";
import {
  superadminAssignPlanQuery,
  superadminClinicByIdQuery,
  superadminClinicChannelSummaryQuery,
  superadminClinicCountersQuery,
  superadminClinicDailySummaryQuery,
  superadminClinicExistsQuery,
  superadminClinicInvoiceSummaryQuery,
  superadminClinicInvoicesQuery,
  superadminClinicMonthUsageQuery,
  superadminClinicRecentEventsQuery,
  superadminClinicServicesListQuery,
  superadminClinicDoctorsListQuery,
  superadminClinicUsersListQuery,
  superadminClinicsListQuery,
  superadminClinicSmsCredentialsClearQuery,
  superadminClinicSmsOverrideUpdateQuery,
  superadminClinicSmsTemplatesQuery,
  superadminClinicSmsHistoryInsertQuery,
  superadminClinicTechnicalSettingsQuery,
  superadminClinicTechnicalSettingsUpdateQuery,
  superadminClinicVoiceAgentUpsertQuery,
  superadminCreateClinicBillingQuery,
  superadminCreateClinicQuery,
  superadminCreateClinicSettingsQuery,
  superadminInsertInvoiceQuery,
  superadminInvoiceNextNumberQuery,
  superadminInvoiceLinesInsertQuery,
  superadminInvoiceLinesQuery,
  superadminInvoiceCoverageQuery,
  superadminPlatformInvoicesQuery,
  superadminClinicBuyerQuery,
  superadminOverviewTotalsQuery,
  superadminPlanInsertQuery,
  superadminPlanUpdateQuery,
  superadminPlansListQuery,
  superadminPlanAddonsListQuery,
  superadminPlanAddonUpsertQuery,
  superadminClinicAddonUsageQuery,
  superadminPlatformChannelSummaryQuery,
  superadminPlatformDailyQuery,
  superadminPlatformInvoiceSummaryQuery,
  superadminPricingHistoryInsertQuery,
  superadminPricingHistoryListQuery,
  superadminPricingListQuery,
  superadminFxRateLatestQuery,
  superadminServiceAssignmentsQuery,
  superadminSetInvoiceNumberQuery,
  superadminUpdateClinicQuery,
  superadminUpdateInvoiceStatusQuery,
  superadminUpdatePricingQuery,
  superadminUpsertBillingQuery,
  superadminUpsertServiceAssignmentQuery,
} from "./superadmin.queries";
import type {
  ClinicAddonUsageRow,
  ClinicBuyerRow,
  ClinicCountersRecord,
  ClinicDetailsRecord,
  ClinicInvoiceLineRecord,
  ClinicListItemRecord,
  ClinicMonthUsageRow,
  ClinicReadinessRecord,
  ClinicServicesRow,
  ClinicTechnicalSettingsRecord,
  ClinicUserRecord,
  ClinicDoctorOptionRecord,
  SmsHistoryRecord,
  InvoiceCoverageRow,
  InvoiceSummaryRecord,
  PlatformAddonRecord,
  PlatformOverviewTotalsRecord,
  PlatformPlanRecord,
  PlatformPricingHistoryRecord,
  PlatformPricingRecord,
  PlatformFxRateRecord,
  ServiceAssignmentRow,
  UsageChannelSummaryRecord,
  UsageDailySummaryRecord,
  UsageEventRecord,
} from "../types/superadmin.types";

export interface BillingUpsertPayload {
  plan_name: string;
  monthly_fee: number;
  currency: string;
  billing_contact_email: string | null;
  billing_notes: string | null;
  is_billing_active: boolean;
}

export interface ClinicVoiceAgentUpsertPayload {
  provider: string;
  agent_id: string | null;
  agent_name: string | null;
  phone_number: string | null;
  phone_number_id: string | null;
  is_active: boolean;
  notes: string | null;
}

/** MED-SAAS-003: credentialele gateway-ului SMS, deja criptate de serviciu. */
export interface ClinicSmsGatewayUpsertPayload {
  provider_name: string | null;
  sender_name: string | null;
  username: string | null;
  password_encrypted: string | null;
  token_encrypted: string | null;
  test_number: string | null;
  test_message: string | null;
  is_primary_gateway: boolean;
  patient_action_base_path: string | null;
  mark_checked: boolean;
}

/** MED-SAAS-004 + MED-TPL-001: override-ul unei clinici peste gateway-ul SMS al platformei. */
export interface ClinicSmsOverridePayload {
  sender_name: string | null;
  patient_action_base_path: string | null;
  template_confirmation: string | null;
  template_reminder: string | null;
  template_reschedule: string | null;
  template_cancel: string | null;
  template_follow_up: string | null;
}

export interface PlanPayload {
  plan_name: string;
  monthly_fee: number;
  currency: string;
  included_sms_segments: number;
  included_whatsapp_messages: number;
  included_voice_minutes: number;
  included_email_messages: number;
  /** Pret RON pe unitate pentru depasirea cotei; null = tariful platformei. */
  overage_sms_segment_price: number | null;
  overage_voice_minute_price: number | null;
  overage_email_price: number | null;
  overage_whatsapp_price: number | null;
  includes_voice_agent: boolean;
  description: string | null;
  is_active: boolean;
}

/** MED-BILL-008: un add-on al unui abonament, facturat pe unitate. */
export interface PlanAddonPayload {
  plan_id: number;
  service_key: string;
  unit_label: string;
  included_units: number;
  unit_price: number;
  notes: string | null;
  is_active: boolean;
}

/** Accesul la date pentru zona de platforma (fara filtrare pe clinic_id din token). */
export class SuperadminRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  /**
   * MED-CALLS-002: starea SMS-ului de confirmare si a reminder-ului pentru programarile
   * aparute in apelurile vocale (cheie: appointment_id).
   */
  async listCallTracking(appointmentIds: number[]): Promise<Array<{
    appointment_id: number;
    sms_status: string | null;
    reminder_status: string | null;
    reminder_total: number;
    reminder_is_future: boolean;
    reminder_sms_enabled: boolean;
  }>> {
    if (appointmentIds.length === 0) {
      return [];
    }

    const [sms, reminders] = await Promise.all([
      this.databaseClient.query<{ appointment_id: number; status: string | null }>(
        callSmsStatusQuery,
        [appointmentIds],
      ),
      this.databaseClient.query<{
        appointment_id: number;
        is_future: boolean;
        reminder_sms_enabled: boolean;
        statuses: string | null;
        total: number;
      }>(callReminderStatusQuery, [appointmentIds]),
    ]);

    const peProgramare = new Map<number, {
      appointment_id: number;
      sms_status: string | null;
      reminder_status: string | null;
      reminder_total: number;
      reminder_is_future: boolean;
      reminder_sms_enabled: boolean;
    }>();

    for (const id of appointmentIds) {
      peProgramare.set(Number(id), {
        appointment_id: Number(id),
        sms_status: null,
        reminder_status: null,
        reminder_total: 0,
        reminder_is_future: false,
        reminder_sms_enabled: true,
      });
    }

    for (const row of sms.rows) {
      const intrare = peProgramare.get(Number(row.appointment_id));

      if (intrare !== undefined) {
        intrare.sms_status = row.status;
      }
    }

    for (const row of reminders.rows) {
      const intrare = peProgramare.get(Number(row.appointment_id));

      if (intrare !== undefined) {
        intrare.reminder_status = row.statuses;
        intrare.reminder_total = Number(row.total ?? 0);
        intrare.reminder_is_future = row.is_future === true;
        intrare.reminder_sms_enabled = row.reminder_sms_enabled !== false;
      }
    }

    return [...peProgramare.values()];
  }

  async listClinics(from: string, to: string): Promise<ClinicListItemRecord[]> {
    const result = await this.databaseClient.query<ClinicListItemRecord>(superadminClinicsListQuery, [from, to]);

    return result.rows;
  }

  async getClinic(clinicId: number, from: string, to: string): Promise<ClinicDetailsRecord | null> {
    const result = await this.databaseClient.query<ClinicDetailsRecord>(superadminClinicByIdQuery, [
      clinicId,
      from,
      to,
    ]);

    return result.rows[0] ?? null;
  }

  async getClinicCounters(clinicId: number, from: string, to: string): Promise<ClinicCountersRecord> {
    const result = await this.databaseClient.query<ClinicCountersRecord>(superadminClinicCountersQuery, [
      clinicId,
      from,
      to,
    ]);

    return (
      result.rows[0] ?? {
        doctors_total: 0,
        specializations_total: 0,
        users_total: 0,
        patients_total: 0,
        appointments_created_period: 0,
        appointments_period: 0,
        appointments_cancelled_period: 0,
        appointments_next_30_days: 0,
        sms_period: 0,
        sms_sent_period: 0,
        calls_period: 0,
        calls_billed_period: 0,
        voice_requests_period: 0,
        calls_logged_period: 0,
        voice_minutes_period: 0,
        messages_period: 0,
        messages_sent_period: 0,
        sms_gateway_configured: 0,
    sms_gateway: 0,
    sms_gateway_platform: 0,
      }
    );
  }

  async getChannelSummary(clinicId: number, from: string, to: string): Promise<UsageChannelSummaryRecord[]> {
    const result = await this.databaseClient.query<UsageChannelSummaryRecord>(superadminClinicChannelSummaryQuery, [
      clinicId,
      from,
      to,
    ]);

    return result.rows;
  }

  async getDailySummary(clinicId: number, from: string, to: string): Promise<UsageDailySummaryRecord[]> {
    const result = await this.databaseClient.query<UsageDailySummaryRecord>(superadminClinicDailySummaryQuery, [
      clinicId,
      from,
      to,
    ]);

    return result.rows;
  }

  async getRecentEvents(clinicId: number, from: string, to: string, limit: number): Promise<UsageEventRecord[]> {
    const result = await this.databaseClient.query<UsageEventRecord>(superadminClinicRecentEventsQuery, [
      clinicId,
      from,
      to,
      limit,
    ]);

    return result.rows;
  }

  async listClinicUsers(clinicId: number): Promise<ClinicUserRecord[]> {
    const result = await this.databaseClient.query<ClinicUserRecord>(superadminClinicUsersListQuery, [clinicId]);

    return result.rows.map((row) => ({
      ...row,
      doctor_id: row.doctor_id === null || row.doctor_id === undefined ? null : Number(row.doctor_id),
      doctor_display_name: row.doctor_display_name ?? null,
    }));
  }

  /** MED-SAAS-010: medicii clinicii (id + nume), pentru selectul de alocare. */
  async listClinicDoctors(clinicId: number): Promise<ClinicDoctorOptionRecord[]> {
    const result = await this.databaseClient.query<ClinicDoctorOptionRecord>(superadminClinicDoctorsListQuery, [
      clinicId,
    ]);

    return result.rows.map((row) => ({
      doctor_id: Number(row.doctor_id),
      display_name: row.display_name,
      is_active: Boolean(row.is_active),
    }));
  }

  async createClinic(displayName: string): Promise<{ clinic_id: number; display_name: string }> {
    const result = await this.databaseClient.query<{ clinic_id: number; display_name: string }>(
      superadminCreateClinicQuery,
      [displayName],
    );
    const created = result.rows[0];

    await this.databaseClient.query(superadminCreateClinicSettingsQuery, [created.clinic_id]);

    return created;
  }

  async updateClinic(
    clinicId: number,
    displayName: string | null,
    isActive: boolean | null,
  ): Promise<{ clinic_id: number; display_name: string; is_active: boolean; created_at: string } | null> {
    const result = await this.databaseClient.query<{
      clinic_id: number;
      display_name: string;
      is_active: boolean;
      created_at: string;
    }>(superadminUpdateClinicQuery, [clinicId, displayName, isActive]);

    return result.rows[0] ?? null;
  }

  async upsertBilling(clinicId: number, payload: BillingUpsertPayload): Promise<void> {
    await this.databaseClient.query(superadminCreateClinicBillingQuery, [
      clinicId,
      payload.plan_name,
      payload.monthly_fee,
      payload.currency,
      payload.billing_contact_email,
    ]);

    await this.databaseClient.query(superadminUpsertBillingQuery, [
      clinicId,
      payload.plan_name,
      payload.monthly_fee,
      payload.currency,
      payload.billing_contact_email,
      payload.billing_notes,
      payload.is_billing_active,
    ]);
  }

  async upsertClinicVoiceAgent(
    clinicId: number,
    payload: ClinicVoiceAgentUpsertPayload,
    updatedByUserId: number | null,
  ): Promise<void> {
    await this.databaseClient.query(superadminClinicVoiceAgentUpsertQuery, [
      clinicId,
      payload.provider,
      payload.agent_id,
      payload.agent_name,
      payload.phone_number,
      payload.phone_number_id,
      payload.is_active,
      payload.notes,
      updatedByUserId,
    ]);
  }

  /** MED-SAAS-003: verificare ieftina ca clinica exista (fara raportul complet). */
  async clinicExists(clinicId: number): Promise<boolean> {
    const result = await this.databaseClient.query(superadminClinicExistsQuery, [clinicId]);

    return result.rowCount !== 0;
  }

  /** MED-SAAS-003: creeaza randul de setari al clinicii daca lipseste (ex. clinici vechi). */
  async ensureClinicSettings(clinicId: number): Promise<void> {
    await this.databaseClient.query(superadminCreateClinicSettingsQuery, [clinicId]);
  }

  /** MED-SAAS-009: setarile tehnice ale clinicii (null daca nu are inca rand in clinic_settings). */
  async getClinicTechnicalSettings(clinicId: number): Promise<ClinicTechnicalSettingsRecord | null> {
    const result = await this.databaseClient.query<ClinicTechnicalSettingsRecord>(
      superadminClinicTechnicalSettingsQuery,
      [clinicId],
    );

    return result.rowCount === 0 ? null : result.rows[0];
  }

  /** MED-SAAS-009: salveaza setarile tehnice ale clinicii (creeaza randul daca lipseste). */
  async updateClinicTechnicalSettings(
    clinicId: number,
    payload: {
      timezone: string;
      default_channel_type: string;
      appointment_reminder_hours_before: number;
      follow_up_delay_days: number;
    },
  ): Promise<ClinicTechnicalSettingsRecord> {
    const result = await this.databaseClient.query<ClinicTechnicalSettingsRecord>(
      superadminClinicTechnicalSettingsUpdateQuery,
      [
        clinicId,
        payload.timezone,
        payload.default_channel_type,
        payload.appointment_reminder_hours_before,
        payload.follow_up_delay_days,
      ],
    );

    return result.rows[0];
  }

  /** MED-SAAS-004 + MED-TPL-001: expeditorul, calea linkurilor si sabloanele SMS ale clinicii. */
  async updateClinicSmsOverride(clinicId: number, payload: ClinicSmsOverridePayload): Promise<number> {
    const result = await this.databaseClient.query(superadminClinicSmsOverrideUpdateQuery, [
      clinicId,
      payload.sender_name,
      payload.patient_action_base_path,
      payload.template_confirmation,
      payload.template_reminder,
      payload.template_reschedule,
      payload.template_cancel,
      payload.template_follow_up,
    ]);

    return result.rowCount ?? 0;
  }

  /** MED-TPL-001: sabloanele SMS ale clinicii (sursa unica pentru SMS-urile reale). */
  async getClinicSmsTemplates(clinicId: number): Promise<{
    template_confirmation: string | null;
    template_reminder: string | null;
    template_reschedule: string | null;
    template_cancel: string | null;
    template_follow_up: string | null;
  } | null> {
    const result = await this.databaseClient.query<{
      sms_template_confirmation: string | null;
      sms_template_reminder: string | null;
      sms_template_reschedule: string | null;
      sms_template_cancel: string | null;
      sms_template_follow_up: string | null;
    }>(superadminClinicSmsTemplatesQuery, [clinicId]);

    if (result.rowCount === 0) {
      return null;
    }

    const row = result.rows[0];

    return {
      template_confirmation: row.sms_template_confirmation,
      template_reminder: row.sms_template_reminder,
      template_reschedule: row.sms_template_reschedule,
      template_cancel: row.sms_template_cancel,
      template_follow_up: row.sms_template_follow_up,
    };
  }

  /** MED-SAAS-004: sterge credentialele proprii ale clinicii (revine la gateway-ul platformei). */
  async clearClinicSmsCredentials(clinicId: number): Promise<number> {
    const result = await this.databaseClient.query(superadminClinicSmsCredentialsClearQuery, [clinicId]);

    return result.rowCount ?? 0;
  }

  /** MED-SAAS-003: SMS-ul de test trimis din platforma intra in istoricul clinicii. */
  async insertSmsHistory(input: {
    clinic_id: number;
    phone_number: string;
    message: string;
    template_key: string | null;
    status: string;
    provider_response: string | null;
  }): Promise<SmsHistoryRecord> {
    const result = await this.databaseClient.query<SmsHistoryRecord>(superadminClinicSmsHistoryInsertQuery, [
      input.clinic_id,
      input.phone_number,
      input.message,
      input.template_key,
      input.status,
      input.provider_response,
    ]);

    return result.rows[0];
  }

  async listPricing(): Promise<PlatformPricingRecord[]> {
    const result = await this.databaseClient.query<PlatformPricingRecord>(superadminPricingListQuery);

    return result.rows;
  }

  async updatePricing(
    priceKey: string,
    unitCost: number,
    isActive: boolean | null,
    updatedBy: number,
    referenceUsd: number | null = null,
    referenceSource: string | null = null,
  ): Promise<PlatformPricingRecord | null> {
    const result = await this.databaseClient.query<PlatformPricingRecord>(superadminUpdatePricingQuery, [
      priceKey,
      unitCost,
      isActive,
      updatedBy,
      referenceUsd,
      referenceSource,
    ]);

    // pastram vechea valoare in istoric doar daca tariful s-a schimbat efectiv
    await this.databaseClient.query(superadminPricingHistoryInsertQuery, [priceKey, "manual"]);

    return result.rows[0] ?? null;
  }

  async listPricingHistory(priceKey: string | null, limit: number): Promise<PlatformPricingHistoryRecord[]> {
    const result = await this.databaseClient.query<PlatformPricingHistoryRecord>(superadminPricingHistoryListQuery, [
      priceKey,
      limit,
    ]);

    return result.rows;
  }

  async latestFxRate(): Promise<PlatformFxRateRecord | null> {
    const result = await this.databaseClient.query<PlatformFxRateRecord>(superadminFxRateLatestQuery);

    return result.rows[0] ?? null;
  }

  async getOverviewTotals(from: string, to: string): Promise<PlatformOverviewTotalsRecord> {
    const result = await this.databaseClient.query<PlatformOverviewTotalsRecord>(superadminOverviewTotalsQuery, [
      from,
      to,
    ]);

    return (
      result.rows[0] ?? {
        clinics_total: 0,
        clinics_active: 0,
        patients_total: 0,
        doctors_total: 0,
        users_total: 0,
        appointments_period: 0,
        sms_period: 0,
        calls_period: 0,
        usage_period: 0,
        usage_month: 0,
        monthly_recurring_revenue: 0,
      }
    );
  }

  async getPlatformChannelSummary(from: string, to: string): Promise<UsageChannelSummaryRecord[]> {
    const result = await this.databaseClient.query<UsageChannelSummaryRecord>(
      superadminPlatformChannelSummaryQuery,
      [from, to],
    );

    return result.rows;
  }

  async getPlatformDailySummary(from: string, to: string): Promise<Array<UsageDailySummaryRecord & { events: number }>> {
    const result = await this.databaseClient.query<UsageDailySummaryRecord & { events: number }>(
      superadminPlatformDailyQuery,
      [from, to],
    );

    return result.rows;
  }

  async listInvoices(clinicId: number): Promise<Array<Record<string, unknown>>> {
    const result = await this.databaseClient.query<Record<string, unknown>>(superadminClinicInvoicesQuery, [clinicId]);

    return result.rows;
  }

  /** MED-BILL-020: facturile emise pe toate clinicile, cu filtre optionale (clinica, status, cautare). */
  async listPlatformInvoices(input: {
    clinicId: number | null;
    status: string | null;
    search: string | null;
  }): Promise<Array<Record<string, unknown>>> {
    const result = await this.databaseClient.query<Record<string, unknown>>(superadminPlatformInvoicesQuery, [
      input.clinicId,
      input.status,
      input.search,
    ]);

    return result.rows;
  }

  async getInvoiceSummary(clinicId: number): Promise<InvoiceSummaryRecord> {
    const result = await this.databaseClient.query<InvoiceSummaryRecord>(superadminClinicInvoiceSummaryQuery, [clinicId]);

    return (
      result.rows[0] ?? { outstanding: 0, paid_total: 0, outstanding_count: 0, overdue_count: 0, invoices_total: 0 }
    );
  }

  async getPlatformInvoiceSummary(): Promise<Omit<InvoiceSummaryRecord, "invoices_total">> {
    const result = await this.databaseClient.query<Omit<InvoiceSummaryRecord, "invoices_total">>(
      superadminPlatformInvoiceSummaryQuery,
    );

    return result.rows[0] ?? { outstanding: 0, paid_total: 0, outstanding_count: 0, overdue_count: 0 };
  }

  async listPlans(): Promise<PlatformPlanRecord[]> {
    const result = await this.databaseClient.query<PlatformPlanRecord>(superadminPlansListQuery);

    return result.rows;
  }

  async insertPlan(payload: PlanPayload): Promise<number> {
    const result = await this.databaseClient.query<{ plan_id: number }>(superadminPlanInsertQuery, [
      payload.plan_name,
      payload.monthly_fee,
      payload.currency,
      payload.included_sms_segments,
      payload.included_whatsapp_messages,
      payload.included_voice_minutes,
      payload.included_email_messages,
      payload.includes_voice_agent,
      payload.description,
      payload.is_active,
      payload.overage_sms_segment_price,
      payload.overage_voice_minute_price,
      payload.overage_email_price,
      payload.overage_whatsapp_price,
    ]);

    return Number(result.rows[0].plan_id);
  }

  async updatePlan(planId: number, payload: PlanPayload): Promise<number | null> {
    const result = await this.databaseClient.query<{ plan_id: number }>(superadminPlanUpdateQuery, [
      planId,
      payload.plan_name,
      payload.monthly_fee,
      payload.currency,
      payload.included_sms_segments,
      payload.included_whatsapp_messages,
      payload.included_voice_minutes,
      payload.included_email_messages,
      payload.includes_voice_agent,
      payload.description,
      payload.is_active,
      payload.overage_sms_segment_price,
      payload.overage_voice_minute_price,
      payload.overage_email_price,
      payload.overage_whatsapp_price,
    ]);

    return result.rows[0] === undefined ? null : Number(result.rows[0].plan_id);
  }

  async listClinicServices(): Promise<ClinicServicesRow[]> {
    const result = await this.databaseClient.query<ClinicServicesRow>(superadminClinicServicesListQuery);

    return result.rows;
  }

  async listServiceAssignments(): Promise<ServiceAssignmentRow[]> {
    const result = await this.databaseClient.query<ServiceAssignmentRow>(superadminServiceAssignmentsQuery);

    return result.rows;
  }

  async upsertServiceAssignment(clinicId: number, serviceKey: string, isEnabled: boolean): Promise<void> {
    await this.databaseClient.query(superadminUpsertServiceAssignmentQuery, [clinicId, serviceKey, isEnabled]);
  }

  async assignPlan(clinicId: number, planId: number): Promise<unknown | null> {
    const result = await this.databaseClient.query<Record<string, unknown>>(superadminAssignPlanQuery, [
      clinicId,
      planId,
    ]);

    return result.rows[0] ?? null;
  }

  /** MED-ONB-001: starea de pregatire a unei clinici, calculata din baza (nu bifata manual). */
  async clinicReadiness(clinicId: number): Promise<ClinicReadinessRecord | null> {
    const result = await this.databaseClient.query<ClinicReadinessRecord>(superadminClinicReadinessQuery, [clinicId]);

    return result.rows[0] ?? null;
  }

  /** MED-ONB-001: datele legale ale clinicii (folosite si pe factura). */
  async updateClinicProfile(
    clinicId: number,
    profile: {
      legal_name: string;
      address: string;
      phone: string;
      email: string;
      registration_number: string;
      legal_representative?: string;
    },
  ): Promise<void> {
    await this.databaseClient.query(superadminClinicProfileUpdateQuery, [
      clinicId,
      profile.legal_name,
      profile.address,
      profile.phone,
      profile.email,
      profile.registration_number,
      profile.legal_representative ?? "",
    ]);
  }

  /** MED-REG-003: actualizare partiala a datelor legale (doar campurile trimise). */
  async updateClinicLegalFields(
    clinicId: number,
    fields: {
      legal_name?: string | null;
      address?: string | null;
      phone?: string | null;
      email?: string | null;
      registration_number?: string | null;
      legal_representative?: string | null;
    },
  ): Promise<void> {
    await this.databaseClient.query(superadminClinicLegalUpdateQuery, [
      clinicId,
      fields.legal_name ?? null,
      fields.address ?? null,
      fields.phone ?? null,
      fields.email ?? null,
      fields.registration_number ?? null,
      fields.legal_representative ?? null,
    ]);
  }

  /** MED-ONB-001: locatia principala, creata la onboarding. */
  async createClinicLocation(
    clinicId: number,
    location: { name: string; address: string; city: string; phone: string },
  ): Promise<{ location_id: number; name: string } | null> {
    const result = await this.databaseClient.query<{ location_id: number; name: string }>(
      superadminClinicLocationInsertQuery,
      [clinicId, location.name, location.address, location.city, location.phone],
    );

    return result.rows[0] ?? null;
  }

  /** MED-ONB-001: valori implicite de SMS (expeditor, baza linkurilor, sabloane scurte). */
  async applyClinicOnboardingDefaults(
    clinicId: number,
    defaults: { sender_name: string; base_path: string; template_confirmation: string; template_reminder: string },
  ): Promise<void> {
    await this.databaseClient.query(superadminClinicOnboardingSettingsQuery, [
      clinicId,
      defaults.sender_name,
      defaults.base_path,
      defaults.template_confirmation,
      defaults.template_reminder,
    ]);
  }

  async listClinicMonthUsage(): Promise<ClinicMonthUsageRow[]> {
    const result = await this.databaseClient.query<ClinicMonthUsageRow>(superadminClinicMonthUsageQuery);

    return result.rows;
  }

  /** MED-BILL-008: unitatile de add-on consumate in perioada, per clinica. */
  async listClinicAddonUsage(from: string, to: string): Promise<ClinicAddonUsageRow[]> {
    const result = await this.databaseClient.query<ClinicAddonUsageRow>(superadminClinicAddonUsageQuery, [from, to]);

    return result.rows;
  }

  async listPlanAddons(): Promise<PlatformAddonRecord[]> {
    const result = await this.databaseClient.query<PlatformAddonRecord>(superadminPlanAddonsListQuery);

    return result.rows;
  }

  async upsertPlanAddon(payload: PlanAddonPayload): Promise<number> {
    const result = await this.databaseClient.query<{ addon_id: number }>(superadminPlanAddonUpsertQuery, [
      payload.plan_id,
      payload.service_key,
      payload.unit_label,
      payload.included_units,
      payload.unit_price,
      payload.notes,
      payload.is_active,
    ]);

    return Number(result.rows[0].addon_id);
  }

  async insertInvoice(payload: {
    clinic_id: number;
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
    notes: string | null;
    payment_terms_days: number;
    seller_snapshot: Record<string, unknown>;
    buyer_snapshot: Record<string, unknown>;
    generated_by: string;
  }): Promise<number> {
    // MED-BILL-018: seria facturii se poate seta din mediu (contabilul poate cere alta serie).
    // Formatul numarului: <serie>-<an>-<5 cifre>, ex. FA-2026-00001.
    const series = (process.env.INVOICE_SERIES ?? "FA").trim().toUpperCase() || "FA";
    const year = payload.issue_date.slice(0, 4);
    const nextRes = await this.databaseClient.query<{ next_number: number }>(
      superadminInvoiceNextNumberQuery,
      [series, `${series}-${year}-%`],
    );
    const nextNumber = Number(nextRes.rows[0]?.next_number ?? 1);
    const invoiceNumber = `${series}-${year}-${String(nextNumber).padStart(5, "0")}`;

    const result = await this.databaseClient.query<{ invoice_id: number }>(superadminInsertInvoiceQuery, [
      payload.clinic_id,
      series,
      invoiceNumber,
      payload.period_from,
      payload.period_to,
      payload.issue_date,
      payload.due_date,
      payload.usage_total,
      payload.monthly_fee,
      payload.net_total,
      payload.vat_rate,
      payload.vat_amount,
      payload.gross_total,
      payload.total,
      payload.currency,
      payload.notes,
      payload.payment_terms_days,
      JSON.stringify(payload.seller_snapshot),
      JSON.stringify(payload.buyer_snapshot),
      payload.generated_by,
    ]);

    return Number(result.rows[0].invoice_id);
  }

  async insertInvoiceLines(
    invoiceId: number,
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
    }>,
  ): Promise<void> {
    let lineNo = 0;

    for (const line of lines) {
      lineNo += 1;
      await this.databaseClient.query(superadminInvoiceLinesInsertQuery, [
        invoiceId,
        lineNo,
        line.line_kind,
        line.description,
        line.unit,
        line.quantity,
        line.unit_price,
        line.net_amount,
        line.vat_rate,
        line.vat_amount,
        line.gross_amount,
        JSON.stringify(line.metadata),
      ]);
    }
  }

  async listInvoiceLines(invoiceId: number): Promise<ClinicInvoiceLineRecord[]> {
    const result = await this.databaseClient.query<ClinicInvoiceLineRecord>(superadminInvoiceLinesQuery, [invoiceId]);

    return result.rows;
  }

  /**
   * MED-BILL-020: acoperirea facturarii. `clinicId` = null => toate clinicile (pagina de platforma),
   * altfel doar clinica ceruta (fisa clinicii nu mai arata facturarea celorlalte clinici).
   */
  async getInvoiceCoverage(from: string, to: string, clinicId: number | null = null): Promise<InvoiceCoverageRow[]> {
    const result = await this.databaseClient.query<InvoiceCoverageRow>(superadminInvoiceCoverageQuery, [
      from,
      to,
      clinicId,
    ]);

    return result.rows;
  }

  /** MED-BILL-019: documentul facturii (HTML pentru tiparire / PDF), din datele inghetate. */
  async invoiceDocument(clinicId: number, invoiceId: number): Promise<{ html: string; invoice_number: string } | null> {
    return buildInvoiceHtml(this.databaseClient, clinicId, invoiceId);
  }

  /** MED-BILL-024: datele necesare trimiterii facturii (numar, client, total, e-mail). */
  async invoiceSendContext(
    clinicId: number,
    invoiceId: number,
  ): Promise<{
    buyer_email: string;
    buyer_name: string;
    clinic_name: string;
    clinic_email: string;
    currency: string;
    gross_total: number | string | null;
    invoice_number: string;
    status: string;
  } | null> {
    const result = await this.databaseClient.query<{
      buyer_email: string;
      buyer_name: string;
      clinic_name: string;
      clinic_email: string;
      currency: string;
      gross_total: number | string | null;
      invoice_number: string;
      status: string;
    }>(
      `SELECT COALESCE(NULLIF(TRIM(ci.buyer_snapshot->>'email'), ''), '') AS buyer_email,
              COALESCE(NULLIF(TRIM(ci.buyer_snapshot->>'name'), ''), c.display_name) AS buyer_name,
              c.display_name AS clinic_name,
              COALESCE(NULLIF(TRIM(c.email), ''), '') AS clinic_email,
              ci.currency, ci.gross_total, ci.invoice_number, ci.status
         FROM clinic_invoices ci
         INNER JOIN clinics c ON c.clinic_id = ci.clinic_id
        WHERE ci.invoice_id = $1 AND ci.clinic_id = $2
        LIMIT 1`,
      [invoiceId, clinicId],
    );

    return result.rows[0] ?? null;
  }

  /** MED-BILL-024: jurnalul livrarilor (email) pentru o factura. */
  async recordInvoiceDelivery(payload: {
    channel: string;
    clinicId: number;
    createdBy: number | null;
    error: string | null;
    invoiceId: number;
    provider: string | null;
    recipient: string;
    status: string;
    subject: string;
  }): Promise<void> {
    await this.databaseClient.query(
      `INSERT INTO clinic_invoice_deliveries
          (invoice_id, clinic_id, channel, recipient, subject, status, provider, error, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        payload.invoiceId,
        payload.clinicId,
        payload.channel,
        payload.recipient,
        payload.subject.slice(0, 200),
        payload.status,
        payload.provider,
        payload.error === null ? null : payload.error.slice(0, 300),
        payload.createdBy,
      ],
    );
  }

  /** MED-BILL-024: istoricul livrarilor unei facturi (cele mai recente primele). */
  async listInvoiceDeliveries(
    clinicId: number,
    invoiceId: number,
  ): Promise<Array<{ channel: string; created_at: string; error: string | null; provider: string | null; recipient: string; status: string }>> {
    const result = await this.databaseClient.query<{
      channel: string;
      created_at: string;
      error: string | null;
      provider: string | null;
      recipient: string;
      status: string;
    }>(
      `SELECT channel, recipient, status, provider, error, created_at::text AS created_at
         FROM clinic_invoice_deliveries
        WHERE invoice_id = $1 AND clinic_id = $2
        ORDER BY created_at DESC
        LIMIT 20`,
      [invoiceId, clinicId],
    );

    return result.rows;
  }

  async getClinicBuyer(clinicId: number): Promise<ClinicBuyerRow | null> {
    const result = await this.databaseClient.query<ClinicBuyerRow>(superadminClinicBuyerQuery, [clinicId]);

    return result.rows[0] ?? null;
  }

  async updateInvoiceStatus(invoiceId: number, clinicId: number, status: string): Promise<unknown | null> {
    const result = await this.databaseClient.query<Record<string, unknown>>(superadminUpdateInvoiceStatusQuery, [
      invoiceId,
      clinicId,
      status,
    ]);

    return result.rows[0] ?? null;
  }
}
