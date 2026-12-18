export type SmsTemplateKey = "confirmation" | "reminder" | "reschedule" | "cancel" | "follow-up";

export type SmsAutomationKey =
  | "appointment-created"
  | "reminder-24h"
  | "reminder-2h"
  | "reschedule"
  | "cancel"
  | "follow-up";

export type SmsDeliveryStatus = "sent" | "failed" | "pending";

export interface SmsHistoryItem {
  id: string;
  patient_id: number;
  appointment_id?: number | null;
  type: SmsTemplateKey;
  doctor_name?: string | null;
  specialization_name?: string | null;
  phone_number: string;
  message: string;
  sent_at: string;
  status: SmsDeliveryStatus;
  provider_response?: string | null;
}

export interface SmsTemplateDefinition {
  key: SmsTemplateKey;
  label: string;
  description: string;
}

export interface SmsAutomationRule {
  key: SmsAutomationKey;
  label: string;
  description: string;
  enabled: boolean;
  template_key: SmsTemplateKey;
  use_primary_gateway: boolean;
}

export interface SmsGatewayConnectionConfig {
  provider_name: string;
  sender_name: string;
  token?: string;
  username?: string | null;
  password?: string | null;
  sms_test_number?: string | null;
  sms_test_message?: string | null;
  is_primary_gateway: boolean;
  patient_action_base_path: string;
  last_checked_at: string | null;
}

export interface SmsGatewayTestResult {
  phone_number: string;
  template_key: SmsTemplateKey;
  message: string;
  status: SmsDeliveryStatus;
  timestamp: string;
  provider_response: string;
}

export interface SmsGatewayState {
  connection: SmsGatewayConnectionConfig;
  templates: Record<SmsTemplateKey, string>;
  automations: Record<SmsAutomationKey, SmsAutomationRule>;
  history: SmsHistoryItem[];
  last_test_result: SmsGatewayTestResult | null;
}

export interface SmsTemplateVariableDefinition {
  token: string;
  label: string;
}

export interface SmsMessageContext {
  patient_name?: string | null;
  patient_display_name?: string | null;
  patient_first_name?: string | null;
  doctor_name?: string | null;
  doctor_display_name?: string | null;
  specialization?: string | null;
  specialization_display_name?: string | null;
  appointment_date?: string | null;
  appointment_date_short?: string | null;
  appointment_time?: string | null;
  appointment_date_time?: string | null;
  clinic_name?: string | null;
  location_name?: string | null;
  location_address?: string | null;
  location_city?: string | null;
  relative_day?: string | null;
  confirmation_link?: string | null;
  confirm_link?: string | null;
  reschedule_link?: string | null;
  cancel_link?: string | null;
}
