import type { ChannelType } from "../../../../backend/src/shared/enums/channel-type.enum";

export interface ClinicSettingsDetails {
  timezone: string;
  default_channel_type: ChannelType;
  appointment_reminder_hours_before: number;
  follow_up_delay_days: number;
  sms_template_confirmation?: string | null;
  sms_template_reminder?: string | null;
  sms_template_reschedule?: string | null;
  sms_template_cancel?: string | null;
  sms_template_follow_up?: string | null;
  sms_provider_name?: string | null;
  sms_sender_name?: string | null;
  sms_username?: string | null;
  sms_password?: string | null;
  sms_token?: string | null;
  sms_is_primary_gateway?: boolean;
  sms_patient_action_base_path?: string | null;
  sms_test_number?: string | null;
  sms_test_message?: string | null;
  created_at?: string;
  updated_at: string;
}

export interface ClinicSettingsUpdatePayload {
  timezone: string;
  default_channel_type: ChannelType;
  appointment_reminder_hours_before: number;
  follow_up_delay_days: number;
  sms_template_confirmation?: string | null;
  sms_template_reminder?: string | null;
  sms_template_reschedule?: string | null;
  sms_template_cancel?: string | null;
  sms_template_follow_up?: string | null;
  sms_provider_name?: string | null;
  sms_sender_name?: string | null;
  sms_username?: string | null;
  sms_password?: string | null;
  sms_token?: string | null;
  sms_is_primary_gateway?: boolean;
  sms_patient_action_base_path?: string | null;
  sms_test_number?: string | null;
  sms_test_message?: string | null;
}
