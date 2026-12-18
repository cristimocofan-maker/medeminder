ALTER TABLE sms_history
ADD COLUMN IF NOT EXISTS doctor_display_name VARCHAR(255),
ADD COLUMN IF NOT EXISTS specialization_display_name VARCHAR(255);

UPDATE sms_history sh
SET
  doctor_display_name = d.display_name,
  specialization_display_name = s.display_name
FROM appointments a
LEFT JOIN doctors d ON d.doctor_id = a.doctor_id AND d.clinic_id = a.clinic_id
LEFT JOIN specializations s ON s.specialization_id = d.specialization_id
WHERE sh.appointment_id = a.appointment_id
  AND sh.clinic_id = a.clinic_id
  AND (sh.doctor_display_name IS NULL OR sh.specialization_display_name IS NULL);