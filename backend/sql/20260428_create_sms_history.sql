-- Create sms_history table to log SMS sends
CREATE TABLE IF NOT EXISTS sms_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id INTEGER NOT NULL,
  patient_id INTEGER,
  phone_number VARCHAR(32) NOT NULL,
  message TEXT NOT NULL,
  template_key VARCHAR(64) NULL,
  status VARCHAR(16) NOT NULL,
  provider_response TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
