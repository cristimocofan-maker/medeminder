ALTER TABLE sms_history
ADD COLUMN IF NOT EXISTS appointment_id INTEGER;

CREATE INDEX IF NOT EXISTS sms_history_clinic_patient_created_idx
ON sms_history (clinic_id, patient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS sms_history_appointment_id_idx
ON sms_history (appointment_id);