ALTER TABLE clinic_settings
ADD COLUMN IF NOT EXISTS sms_template_confirmation TEXT,
ADD COLUMN IF NOT EXISTS sms_template_reminder TEXT,
ADD COLUMN IF NOT EXISTS sms_template_reschedule TEXT,
ADD COLUMN IF NOT EXISTS sms_template_cancel TEXT,
ADD COLUMN IF NOT EXISTS sms_template_follow_up TEXT;