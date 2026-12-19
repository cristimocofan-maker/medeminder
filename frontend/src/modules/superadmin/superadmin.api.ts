import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../../shared/types/api";
import type { AuthSession } from "../../shared/types/auth";
import type {
  CallSummaryPayload,
  ClinicFinancialReport,
  ClinicInvoiceLine,
  ClinicInvoicesPayload,
  PlatformInvoicesPayload,
  ClinicReadiness,
  ClinicSmsGateway,
  ClinicSmsGatewayInput,
  ClinicSmsTestResult,
  ClinicTechnicalSettings,
  ClinicTechnicalSettingsInput,
  ClinicUser,
  ClinicDoctorOption,
  ClinicVoiceAgentInput,
  PlatformSmsMessaging,
  PlatformSmsMessagingInput,
  InvoiceCoverage,
  PlatformPricing,
  PricingOverview,
  PlatformUsageReport,
  PlansOverview,
  SuperadminClinic,
  SuperadminOverview,
  VoiceSyncResult,
} from "./superadmin.types";
import type {
  ClinicIntegrationPreview,
  ClinicIntegrationSavePayload,
  ClinicIntegrationTestResult,
  ClinicIntegrationView,
  ClinicLocationOption,
} from "./clinic-integrations.types";

/** Clientul API al zonei de platforma (toate rutele sunt sub /superadmin). */

const unwrap = <T>(response: { data: ApiSuccessResponse<T> }): T => response.data.data;

/**
 * MED-INTEG-005: locatiile clinicii — fiecare locatie are propriile date de conectare API.
 * Ecranul este doar al platformei (clientul nu vede datele de conectare).
 */
export const getClinicLocationsForIntegrations = async (clinicId: number): Promise<ClinicLocationOption[]> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicLocationOption[]>>(
    `/superadmin/clinics/${clinicId}/locations`,
  );

  return unwrap(response);
};

/**
 * MED-INTEG-005: conexiunile API ale unei LOCATII (MedSoft - programari online).
 * Cheia API nu vine niciodata intreaga: serverul trimite doar un hint mascat.
 */
export const getClinicIntegrations = async (
  clinicId: number,
  locationId: number,
): Promise<ClinicIntegrationView[]> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicIntegrationView[]>>(
    `/superadmin/clinics/${clinicId}/locations/${locationId}/integrations`,
  );

  return unwrap(response);
};

export const saveClinicIntegration = async (
  clinicId: number,
  locationId: number,
  provider: string,
  payload: ClinicIntegrationSavePayload,
): Promise<ClinicIntegrationView> => {
  const response = await apiClient.put<ApiSuccessResponse<ClinicIntegrationView>>(
    `/superadmin/clinics/${clinicId}/locations/${locationId}/integrations/${provider}`,
    payload,
  );

  return unwrap(response);
};

export const testClinicIntegration = async (
  clinicId: number,
  locationId: number,
  provider: string,
): Promise<ClinicIntegrationTestResult> => {
  const response = await apiClient.post<ApiSuccessResponse<ClinicIntegrationTestResult>>(
    `/superadmin/clinics/${clinicId}/locations/${locationId}/integrations/${provider}/test`,
  );

  return unwrap(response);
};

/** MED-INTEG-003: previzualizare doar-citire — nu modifica nimic in sistemul clinicii. */
export const previewClinicIntegration = async (
  clinicId: number,
  locationId: number,
  provider: string,
): Promise<ClinicIntegrationPreview> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicIntegrationPreview>>(
    `/superadmin/clinics/${clinicId}/locations/${locationId}/integrations/${provider}/preview`,
  );

  return unwrap(response);
};

export const deleteClinicIntegration = async (
  clinicId: number,
  locationId: number,
  provider: string,
): Promise<{ removed: boolean }> => {
  const response = await apiClient.delete<ApiSuccessResponse<{ removed: boolean }>>(
    `/superadmin/clinics/${clinicId}/locations/${locationId}/integrations/${provider}`,
  );

  return unwrap(response);
};

export const getPlatformOverview = async (from: string, to: string): Promise<SuperadminOverview> => {
  const response = await apiClient.get<ApiSuccessResponse<SuperadminOverview>>("/superadmin/overview", {
    params: { from, to },
  });

  return unwrap(response);
};

/**
 * MED-CALLS-001: sumarul apelurilor vocale (agent, apelant, rezultat, motivul erorii).
 * Datele vin din ElevenLabs, prin backendul platformei.
 */
export const getCallsSummary = async (
  from: string,
  to: string,
  page = 1,
  pageSize = 25,
): Promise<CallSummaryPayload> => {
  const response = await apiClient.get<ApiSuccessResponse<CallSummaryPayload>>("/superadmin/calls", {
    params: { from, to, page, page_size: pageSize },
  });

  return unwrap(response);
};

export const listClinics = async (
  from: string,
  to: string,
): Promise<{ from: string; to: string; clinics: SuperadminClinic[] }> => {
  const response = await apiClient.get<ApiSuccessResponse<{ from: string; to: string; clinics: SuperadminClinic[] }>>(
    "/superadmin/clinics",
    { params: { from, to } },
  );

  return unwrap(response);
};

/** Raportul de consum al intregii platforme (canale, zile, clinici). */
export const getPlatformUsageReport = async (from: string, to: string): Promise<PlatformUsageReport> => {
  const response = await apiClient.get<ApiSuccessResponse<PlatformUsageReport>>("/superadmin/usage/report", {
    params: { from, to },
  });

  return unwrap(response);
};

export const getClinic = async (clinicId: number, from: string, to: string): Promise<SuperadminClinic> => {
  const response = await apiClient.get<ApiSuccessResponse<SuperadminClinic>>(`/superadmin/clinics/${clinicId}`, {
    params: { from, to },
  });

  return unwrap(response);
};

export interface CreateClinicPayload {
  display_name: string;
  admin_email?: string;
  admin_password?: string;
  plan_name?: string;
  plan_id?: number;
  monthly_fee?: number;
  currency?: string;
  billing_contact_email?: string;
  // MED-ONB-001: date pentru factura, SMS si prima locatie
  legal_name?: string;
  address?: string;
  phone?: string;
  email?: string;
  registration_number?: string;
  location_name?: string;
  location_address?: string;
  location_city?: string;
  legal_representative?: string;
}

export const createClinic = async (payload: CreateClinicPayload): Promise<SuperadminClinic> => {
  const response = await apiClient.post<ApiSuccessResponse<SuperadminClinic>>("/superadmin/clinics", payload);

  return unwrap(response);
};

export interface UpdateClinicPayload {
  display_name?: string;
  is_active?: boolean;
  plan_name?: string;
  monthly_fee?: number;
  currency?: string;
  billing_contact_email?: string;
  billing_notes?: string;
  is_billing_active?: boolean;
  // MED-REG-003: date legale (editabile si prin import din registru)
  legal_name?: string;
  registration_number?: string;
  legal_representative?: string;
  address?: string;
  phone?: string;
  email?: string;
}

export const updateClinic = async (clinicId: number, payload: UpdateClinicPayload): Promise<SuperadminClinic> => {
  const response = await apiClient.patch<ApiSuccessResponse<SuperadminClinic>>(
    `/superadmin/clinics/${clinicId}`,
    payload,
  );

  return unwrap(response);
};

/** MED-VOICE-PICK-001: agentii vocali existenti in contul ElevenLabs. */
export interface VoiceAgentOption {
  agent_id: string;
  name: string;
}

export interface VoiceAgentList {
  agents: VoiceAgentOption[];
  live: boolean;
  message: string | null;
}

export const listVoiceAgents = async (refresh = false): Promise<VoiceAgentList> => {
  const response = await apiClient.get<ApiSuccessResponse<VoiceAgentList>>("/superadmin/voice-agents", {
    params: refresh ? { refresh: 1 } : undefined,
  });

  return unwrap(response);
};

/** MED-VOICE-ASSIGN-001: salveaza agentul vocal (ElevenLabs) + numarul alocat clinicii. */
export const updateClinicVoiceAgent = async (
  clinicId: number,
  payload: ClinicVoiceAgentInput,
): Promise<SuperadminClinic> => {
  const response = await apiClient.put<ApiSuccessResponse<SuperadminClinic>>(
    `/superadmin/clinics/${clinicId}/voice-agent`,
    payload,
  );

  return unwrap(response);
};

/**
 * MED-SAAS-009: setarile tehnice ale clinicii (fus orar, canal implicit, memento, revenire).
 * Se citesc si se salveaza exclusiv din platforma, pe clinica respectiva.
 */
export const getClinicTechnicalSettings = async (clinicId: number): Promise<ClinicTechnicalSettings> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicTechnicalSettings>>(
    `/superadmin/clinics/${clinicId}/settings`,
  );

  return unwrap(response);
};

export const updateClinicTechnicalSettings = async (
  clinicId: number,
  payload: ClinicTechnicalSettingsInput,
): Promise<ClinicTechnicalSettings> => {
  const response = await apiClient.patch<ApiSuccessResponse<ClinicTechnicalSettings>>(
    `/superadmin/clinics/${clinicId}/settings`,
    payload,
  );

  return unwrap(response);
};

/**
 * MED-SAAS-003: gateway-ul SMS al clinicii.
 *
 * Credentialele (user, parola, token) se citesc si se scriu doar din platforma;
 * aplicatia clinicii primeste aceste campuri goale (vezi stripSmsConfigForClinic).
 */
export const getClinicSmsGateway = async (clinicId: number): Promise<ClinicSmsGateway> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicSmsGateway>>(
    `/superadmin/clinics/${clinicId}/sms-gateway`,
  );

  return unwrap(response);
};

export const updateClinicSmsGateway = async (
  clinicId: number,
  payload: ClinicSmsGatewayInput,
): Promise<ClinicSmsGateway> => {
  const response = await apiClient.patch<ApiSuccessResponse<ClinicSmsGateway>>(
    `/superadmin/clinics/${clinicId}/sms-gateway`,
    payload,
  );

  return unwrap(response);
};

/** MED-SAAS-004: trimite un SMS de test pentru clinica aleasa (intra in istoricul clinicii). */
export const sendClinicSmsTest = async (
  clinicId: number,
  payload: { phone_number: string; message: string },
): Promise<ClinicSmsTestResult> => {
  const response = await apiClient.post<ApiSuccessResponse<ClinicSmsTestResult>>(
    `/superadmin/clinics/${clinicId}/sms-gateway/test`,
    payload,
  );

  return unwrap(response);
};

/**
 * MED-SAAS-004: gateway-ul SMS al platformei (un singur cont pentru toate clinicile).
 * Secretele nu ies niciodata din server: primim doar `password_set` / `token_set`.
 */
export const getPlatformSmsMessaging = async (): Promise<PlatformSmsMessaging> => {
  const response = await apiClient.get<ApiSuccessResponse<PlatformSmsMessaging>>("/superadmin/messaging/sms");

  return unwrap(response);
};

export const updatePlatformSmsMessaging = async (payload: PlatformSmsMessagingInput): Promise<PlatformSmsMessaging> => {
  const response = await apiClient.patch<ApiSuccessResponse<PlatformSmsMessaging>>(
    "/superadmin/messaging/sms",
    payload,
  );

  return unwrap(response);
};

/** MED-SAAS-004: SMS de test cu gateway-ul global (nu intra in istoricul vreunei clinici). */
export const sendPlatformTestSms = async (payload: {
  phone_number: string;
  message: string;
}): Promise<ClinicSmsTestResult> => {
  const response = await apiClient.post<ApiSuccessResponse<ClinicSmsTestResult>>(
    "/superadmin/messaging/sms/test",
    payload,
  );

  return unwrap(response);
};

export const getClinicFinancial = async (
  clinicId: number,
  from: string,
  to: string,
  limit = 100,
): Promise<ClinicFinancialReport> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicFinancialReport>>(
    `/superadmin/clinics/${clinicId}/financial`,
    { params: { from, to, limit } },
  );

  return unwrap(response);
};

/** MED-ONB-001: checklist-ul "gata de pacienti", calculat din baza de date. */
export const getClinicReadiness = async (clinicId: number): Promise<ClinicReadiness> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicReadiness>>(
    `/superadmin/clinics/${clinicId}/readiness`,
  );

  return unwrap(response);
};

export const listClinicUsers = async (
  clinicId: number,
): Promise<{ clinic_id: number; users: ClinicUser[]; doctors: ClinicDoctorOption[] }> => {
  const response = await apiClient.get<
    ApiSuccessResponse<{ clinic_id: number; users: ClinicUser[]; doctors: ClinicDoctorOption[] }>
  >(`/superadmin/clinics/${clinicId}/users`);

  return unwrap(response);
};

export const createClinicUser = async (
  clinicId: number,
  payload: { email: string; password: string; user_role_label?: string; is_active?: boolean },
): Promise<ClinicUser> => {
  const response = await apiClient.post<ApiSuccessResponse<ClinicUser>>(
    `/superadmin/clinics/${clinicId}/users`,
    payload,
  );

  return unwrap(response);
};

export const updateClinicUser = async (
  clinicId: number,
  userId: number,
  payload: {
    email: string;
    password?: string;
    user_role_label?: string;
    is_active?: boolean;
    /** MED-SAAS-010: contul de medic alocat (null = fără; lipsă = neschimbat). */
    doctor_id?: number | null;
  },
): Promise<ClinicUser> => {
  const response = await apiClient.patch<ApiSuccessResponse<ClinicUser>>(
    `/superadmin/clinics/${clinicId}/users/${userId}`,
    payload,
  );

  return unwrap(response);
};

export const impersonateClinic = async (clinicId: number): Promise<AuthSession> => {
  const response = await apiClient.post<ApiSuccessResponse<AuthSession>>(`/superadmin/clinics/${clinicId}/impersonate`);

  return unwrap(response);
};

export const listPricing = async (): Promise<PricingOverview> => {
  const response = await apiClient.get<ApiSuccessResponse<PricingOverview>>("/superadmin/pricing");

  return unwrap(response);
};

/** Recalculeaza tarifele din preturile furnizorilor (in mod normal ruleaza automat, o data pe zi). */
export const refreshPricing = async (): Promise<PricingOverview> => {
  const response = await apiClient.post<ApiSuccessResponse<PricingOverview>>("/superadmin/pricing/refresh");

  return unwrap(response);
};

export const updatePricing = async (
  pricing: Array<{ price_key: string; unit_cost: number; is_active?: boolean }>,
): Promise<PlatformPricing[]> => {
  const response = await apiClient.put<ApiSuccessResponse<{ pricing: PlatformPricing[] }>>("/superadmin/pricing", {
    pricing,
  });

  return unwrap(response).pricing;
};

/** Recalculeaza costurile evenimentelor ramase nepretuite (inainte de completarea tarifelor). */
export const repriceUsage = async (from?: string, to?: string): Promise<PlatformUsageReport & { repriced: number }> => {
  const response = await apiClient.post<ApiSuccessResponse<PlatformUsageReport & { repriced: number }>>(
    "/superadmin/usage/reprice",
    null,
    { params: { from, to } },
  );

  return unwrap(response);
};

export const syncVoiceUsage = async (days = 7): Promise<VoiceSyncResult> => {
  const response = await apiClient.post<ApiSuccessResponse<VoiceSyncResult>>("/superadmin/usage/sync", null, {
    params: { days },
  });

  return unwrap(response);
};

/** Abonamente + alocarea serviciilor pe clinici. */
export const getPlansOverview = async (): Promise<PlansOverview> => {
  const response = await apiClient.get<ApiSuccessResponse<PlansOverview>>("/superadmin/plans");

  return unwrap(response);
};

export interface PlanPayload {
  plan_name: string;
  monthly_fee: number;
  currency: string;
  included_sms_segments: number;
  included_whatsapp_messages: number;
  included_voice_minutes: number;
  included_email_messages: number;
  /** Pret RON pe unitate peste cota inclusa; null/absent = tariful platformei. */
  overage_sms_segment_price?: number | null;
  overage_voice_minute_price?: number | null;
  overage_email_price?: number | null;
  overage_whatsapp_price?: number | null;
  includes_voice_agent: boolean;
  description?: string;
  is_active: boolean;
}

export const createPlan = async (payload: PlanPayload): Promise<PlansOverview> => {
  const response = await apiClient.post<ApiSuccessResponse<PlansOverview>>("/superadmin/plans", payload);

  return unwrap(response);
};

export const updatePlan = async (planId: number, payload: PlanPayload): Promise<PlansOverview> => {
  const response = await apiClient.patch<ApiSuccessResponse<PlansOverview>>(`/superadmin/plans/${planId}`, payload);

  return unwrap(response);
};

/** MED-BILL-008: cota inclusa + pretul pe unitate pentru un add-on al abonamentului. */
export const updatePlanAddon = async (
  planId: number,
  serviceKey: string,
  payload: { included_units: number; unit_price: number; unit_label?: string; is_active?: boolean },
): Promise<PlansOverview> => {
  const response = await apiClient.put<ApiSuccessResponse<PlansOverview>>(
    `/superadmin/plans/${planId}/addons/${serviceKey}`,
    payload,
  );

  return unwrap(response);
};

export const assignClinicServices = async (
  clinicId: number,
  payload: { plan_id?: number | null; services?: Record<string, boolean> },
): Promise<PlansOverview> => {
  const response = await apiClient.put<ApiSuccessResponse<PlansOverview>>(
    `/superadmin/clinics/${clinicId}/services`,
    payload,
  );

  return unwrap(response);
};

export const listInvoices = async (clinicId: number): Promise<ClinicInvoicesPayload> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicInvoicesPayload>>(
    `/superadmin/clinics/${clinicId}/invoices`,
  );

  return unwrap(response);
};

/** Liniile unei facturi (abonament, depasiri pe canal, add-on-uri). */
/** MED-BILL-019: documentul facturii (HTML) pentru tiparire sau salvare ca PDF. */
export const getInvoiceDocument = async (
  clinicId: number,
  invoiceId: number,
): Promise<{ clinic_id: number; invoice_id: number; invoice_number: string; html: string }> => {
  const response = await apiClient.get<
    ApiSuccessResponse<{ clinic_id: number; invoice_id: number; invoice_number: string; html: string }>
  >(`/superadmin/clinics/${clinicId}/invoices/${invoiceId}/document`);

  return unwrap(response);
};

export const getInvoiceLines = async (
  clinicId: number,
  invoiceId: number,
): Promise<{ clinic_id: number; invoice_id: number; lines: ClinicInvoiceLine[] }> => {
  const response = await apiClient.get<
    ApiSuccessResponse<{ clinic_id: number; invoice_id: number; lines: ClinicInvoiceLine[] }>
  >(`/superadmin/clinics/${clinicId}/invoices/${invoiceId}/lines`);

  return unwrap(response);
};

/** MED-BILL-011: emiterea automata a facturilor pe luna anterioara. */
export const generateMonthlyInvoices = async (
  referenceDate?: string,
  clinicId?: number,
): Promise<{
  period: { from: string; to: string };
  created: Array<{ clinic_id: number; clinic_name: string; invoice_number: string; gross_total: number }>;
  skipped: Array<{ clinic_id: number; clinic_name: string; reason: string }>;
}> => {
  const response = await apiClient.post<
    ApiSuccessResponse<{
      period: { from: string; to: string };
      created: Array<{ clinic_id: number; clinic_name: string; invoice_number: string; gross_total: number }>;
      skipped: Array<{ clinic_id: number; clinic_name: string; reason: string }>;
    }>
  >("/superadmin/invoices/monthly", {
    ...(referenceDate === undefined ? {} : { reference_date: referenceDate }),
    // MED-BILL-020: cu clinic_id se emite doar pentru clinica respectiva (fisa clinicii).
    ...(clinicId === undefined ? {} : { clinic_id: clinicId }),
  });

  return unwrap(response);
};

/** MED-BILL-011: consum vs facturat pe o perioada (nimic nu ramane nefacturat). */
export const getInvoiceCoverage = async (from: string, to: string, clinicId?: number): Promise<InvoiceCoverage> => {
  const response = await apiClient.get<ApiSuccessResponse<InvoiceCoverage>>("/superadmin/invoices/coverage", {
    params: clinicId === undefined ? { from, to } : { from, to, clinic_id: clinicId },
  });

  return unwrap(response);
};

/** MED-BILL-020: facturile emise pe toate clinicile (pagina de platforma „Facturi”). */
export const listPlatformInvoices = async (params: {
  clinic_id?: number;
  status?: string;
  search?: string;
}): Promise<PlatformInvoicesPayload> => {
  const response = await apiClient.get<ApiSuccessResponse<PlatformInvoicesPayload>>("/superadmin/invoices", {
    params,
  });

  return unwrap(response);
};

export const createInvoice = async (
  clinicId: number,
  payload: { period_from: string; period_to: string; due_date?: string; notes?: string },
): Promise<ClinicInvoicesPayload> => {
  const response = await apiClient.post<ApiSuccessResponse<ClinicInvoicesPayload>>(
    `/superadmin/clinics/${clinicId}/invoices`,
    payload,
  );

  return unwrap(response);
};

export const updateInvoiceStatus = async (
  clinicId: number,
  invoiceId: number,
  status: "draft" | "issued" | "paid" | "cancelled",
): Promise<ClinicInvoicesPayload> => {
  const response = await apiClient.patch<ApiSuccessResponse<ClinicInvoicesPayload>>(
    `/superadmin/clinics/${clinicId}/invoices/${invoiceId}`,
    { status },
  );

  return unwrap(response);
};

/** MED-BILL-024: trimite factura pe email la cerere (nu automat). */
export const sendInvoiceEmail = async (
  clinicId: number,
  invoiceId: number,
  to?: string,
): Promise<{
  delivery: { error: string | null; provider: string; sent: boolean };
  invoice_number: string;
  subject: string;
  to: string;
}> => {
  const response = await apiClient.post<
    ApiSuccessResponse<{
      delivery: { error: string | null; provider: string; sent: boolean };
      invoice_number: string;
      subject: string;
      to: string;
    }>
  >(`/superadmin/clinics/${clinicId}/invoices/${invoiceId}/send-email`, to === undefined || to === "" ? {} : { to });

  return unwrap(response);
};

/** Descarca raportul de consum ca fisier CSV (trimite tokenul in header). */
export const downloadUsageCsv = async (clinicId: number, from: string, to: string): Promise<void> => {
  const response = await apiClient.get(`/superadmin/clinics/${clinicId}/usage.csv`, {
    params: { from, to },
    responseType: "blob",
  });
  const blob = new Blob([response.data as BlobPart], { type: "text/csv;charset=utf-8" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = `consum-clinica-${clinicId}-${from}_${to}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};
