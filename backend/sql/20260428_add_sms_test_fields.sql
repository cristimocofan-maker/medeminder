-- Add SMS test number and message fields to clinic_settings
ALTER TABLE clinic_settings
  ADD COLUMN IF NOT EXISTS sms_test_number VARCHAR(32),
  ADD COLUMN IF NOT EXISTS sms_test_message TEXT;
