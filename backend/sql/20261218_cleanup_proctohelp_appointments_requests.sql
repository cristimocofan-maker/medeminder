-- MED-CLEANUP-001: curatare programari si cereri pentru Proctohelp (clinic_id = 2).
--
-- Cererea utilizatorului (18.12.2026): "Vreau sa cureti toate programarile si cererile facute
-- pentru proctohelp".
-- Sursa clinic_id: SELECT clinic_id, display_name FROM clinics
--   -> 2 | Clinica Proctohelp (singura clinica cu "Proctohelp" in nume).
--
-- Ce se sterge (toate cu WHERE pe clinic_id):
--   1. patient_short_links legate de programarile clinicii - FK NO ACTION le blocheaza altfel;
--   2. appointments (copiii CASCADE: appointment_reminders, appointment_services,
--      appointment_results, appointment_payments, appointment_google_sync, follow_ups,
--      messages, patient_consents);
--   3. voice_requests (cererile din apeluri).
-- Nu se ating: pacientii, sms_history (jurnal SMS, fara FK), appointment_holds
-- (rezervari temporare, fara legatura cu appointments), alte clinici.
--
-- Backup inainte de rulare (18.12.2026):
--   /root/backups/medreminder-<ts>-pre-cleanup-proctohelp.dump (baza completa)
--   /root/backups/proctohelp-cleanup-<ts>/*.csv (randurile atinse, per tabel)

BEGIN;

SELECT 'inainte: appointments' AS pas, count(*) AS n FROM appointments WHERE clinic_id = 2;
SELECT 'inainte: voice_requests' AS pas, count(*) AS n FROM voice_requests WHERE clinic_id = 2;
SELECT 'inainte: short_links pe programari' AS pas, count(*) AS n
FROM patient_short_links
WHERE clinic_id = 2
  AND appointment_id IN (SELECT appointment_id FROM appointments WHERE clinic_id = 2);

DELETE FROM patient_short_links
WHERE clinic_id = 2
  AND appointment_id IN (SELECT appointment_id FROM appointments WHERE clinic_id = 2);

DELETE FROM appointments WHERE clinic_id = 2;

DELETE FROM voice_requests WHERE clinic_id = 2;

COMMIT;

SELECT 'dupa: appointments (clinic 2)' AS pas, count(*) AS n FROM appointments WHERE clinic_id = 2;
SELECT 'dupa: voice_requests (clinic 2)' AS pas, count(*) AS n FROM voice_requests WHERE clinic_id = 2;
SELECT 'dupa: short_links (clinic 2)' AS pas, count(*) AS n FROM patient_short_links WHERE clinic_id = 2;
SELECT 'dupa: alte clinici, appointments' AS pas, clinic_id, count(*) AS n
FROM appointments WHERE clinic_id <> 2 GROUP BY clinic_id ORDER BY clinic_id;
SELECT 'dupa: alte clinici, voice_requests' AS pas, clinic_id, count(*) AS n
FROM voice_requests WHERE clinic_id <> 2 GROUP BY clinic_id ORDER BY clinic_id;
