-- Intoarcere MED-SCHED-REC-001 + MED-SCHED-NWD-001 la starea de dinainte.
-- Atentie: se pierd valorile de recurenta si zilele nelucratoare adaugate manual.

BEGIN;

DROP TABLE IF EXISTS doctor_days_off;
DROP TABLE IF EXISTS clinic_non_working_days;

ALTER TABLE doctor_schedules DROP CONSTRAINT IF EXISTS doctor_schedules_recurrence_anchor_weekday_check;
ALTER TABLE doctor_schedules DROP CONSTRAINT IF EXISTS doctor_schedules_recurrence_month_exclusive_check;
ALTER TABLE doctor_schedules DROP CONSTRAINT IF EXISTS doctor_schedules_recurrence_anchor_check;
ALTER TABLE doctor_schedules DROP CONSTRAINT IF EXISTS doctor_schedules_recurrence_month_week_check;
ALTER TABLE doctor_schedules DROP CONSTRAINT IF EXISTS doctor_schedules_recurrence_weeks_check;

ALTER TABLE doctor_schedules
  DROP COLUMN IF EXISTS recurrence_month_week,
  DROP COLUMN IF EXISTS recurrence_anchor_date,
  DROP COLUMN IF EXISTS recurrence_weeks;

COMMIT;
