-- MED-SCHED-REC-001: program recurent cu interval (din N in N saptamani) sau lunar
--   + MED-SCHED-NWD-001: zile nelucratoare (sarbatori legale + zile inchise de clinica).
--
-- Sursa cererilor (utilizator, 19.12.2026):
--   „la dr tr severin, are program luni pe 21 din 2 in 2 saptamani. cum putem afisa asta la
--    program, ca este posibil sa apara aceasta situatie si la alte locatii sau alti medici”
--   „la poiana mare 1 zi / luna”
--   „trebuie sa mai tinem cont cumva si de zilele lucratoare, atat aplicatia cat si agentul”
--
-- Recurenta (doctor_schedules):
--   recurrence_weeks       = 1 (implicit) => in fiecare saptamana; 2..12 => din N in N saptamani
--   recurrence_anchor_date = data primei aparitii (obligatorie cand recurrence_weeks > 1);
--                            trebuie sa cada in aceeasi zi a saptamanii ca `weekday`
--                            (EXTRACT(ISODOW) = 1 luni .. 7 duminica, ca `weekday`)
--   recurrence_month_week  = NULL => nu e regula lunara; 1..4 => a N-a `weekday` din luna;
--                            5 => ultima `weekday` din luna. Nu se combina cu recurrence_weeks > 1.

BEGIN;

ALTER TABLE doctor_schedules
  ADD COLUMN IF NOT EXISTS recurrence_weeks SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS recurrence_anchor_date DATE NULL,
  ADD COLUMN IF NOT EXISTS recurrence_month_week SMALLINT NULL;

ALTER TABLE doctor_schedules DROP CONSTRAINT IF EXISTS doctor_schedules_recurrence_weeks_check;
ALTER TABLE doctor_schedules
  ADD CONSTRAINT doctor_schedules_recurrence_weeks_check
  CHECK (recurrence_weeks BETWEEN 1 AND 12);

ALTER TABLE doctor_schedules DROP CONSTRAINT IF EXISTS doctor_schedules_recurrence_month_week_check;
ALTER TABLE doctor_schedules
  ADD CONSTRAINT doctor_schedules_recurrence_month_week_check
  CHECK (recurrence_month_week IS NULL OR recurrence_month_week BETWEEN 1 AND 5);

-- „din N in N saptamani” are nevoie de data de la care se numara
ALTER TABLE doctor_schedules DROP CONSTRAINT IF EXISTS doctor_schedules_recurrence_anchor_check;
ALTER TABLE doctor_schedules
  ADD CONSTRAINT doctor_schedules_recurrence_anchor_check
  CHECK (recurrence_weeks = 1 OR recurrence_anchor_date IS NOT NULL);

-- regula lunara si cea pe saptamani nu se amesteca
ALTER TABLE doctor_schedules DROP CONSTRAINT IF EXISTS doctor_schedules_recurrence_month_exclusive_check;
ALTER TABLE doctor_schedules
  ADD CONSTRAINT doctor_schedules_recurrence_month_exclusive_check
  CHECK (recurrence_month_week IS NULL OR recurrence_weeks = 1);

-- data de ancorare trebuie sa fie chiar ziua aia a saptamanii
ALTER TABLE doctor_schedules DROP CONSTRAINT IF EXISTS doctor_schedules_recurrence_anchor_weekday_check;
ALTER TABLE doctor_schedules
  ADD CONSTRAINT doctor_schedules_recurrence_anchor_weekday_check
  CHECK (recurrence_anchor_date IS NULL OR EXTRACT(ISODOW FROM recurrence_anchor_date)::int = weekday);

-- Zile nelucratoare:
--   * sarbatorile legale (Codul Muncii art. 139) se calculeaza in cod (nu se copiaza in baza);
--   * clinica poate adauga zile inchise (concediu, inventar) pe toata clinica (location_id NULL)
--     sau pe o locatie;
--   * is_working_day = TRUE este o exceptie: clinica/locatia LUCRĂ în ziua aceea
--     (ex. deschide de 1 Mai sau lucreaza pe 6 ianuarie).

CREATE TABLE IF NOT EXISTS clinic_non_working_days (
  non_working_day_id BIGSERIAL PRIMARY KEY,
  clinic_id BIGINT NOT NULL REFERENCES clinics(clinic_id) ON DELETE CASCADE,
  location_id BIGINT NULL REFERENCES clinic_locations(location_id) ON DELETE CASCADE,
  day_date DATE NOT NULL,
  name VARCHAR(160) NOT NULL,
  is_working_day BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT clinic_non_working_days_name_check CHECK (btrim(name) <> '')
);

-- o singura inregistrare pe zi pentru clinica (fara locatie) si pe zi pentru fiecare locatie
CREATE UNIQUE INDEX IF NOT EXISTS clinic_non_working_days_clinic_date_idx
  ON clinic_non_working_days (clinic_id, day_date)
  WHERE location_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS clinic_non_working_days_location_date_idx
  ON clinic_non_working_days (clinic_id, location_id, day_date)
  WHERE location_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS clinic_non_working_days_clinic_range_idx
  ON clinic_non_working_days (clinic_id, day_date);

-- MED-SCHED-OFF-001: zilele libere / de concediu alese de medic (nu se fac programari).
--   Sursa (utilizator, 19.12.2026): „medicul trebuie sa selecteze zilele libere, sau de concediu
--   cand nu se fac programari”.
--   O singura inregistrare pe medic si zi; se aplica tuturor locatiilor si agentului vocal.

CREATE TABLE IF NOT EXISTS doctor_days_off (
  doctor_day_off_id BIGSERIAL PRIMARY KEY,
  clinic_id BIGINT NOT NULL REFERENCES clinics(clinic_id) ON DELETE CASCADE,
  doctor_id BIGINT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
  day_date DATE NOT NULL,
  name VARCHAR(160) NOT NULL DEFAULT 'Concediu',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT doctor_days_off_name_check CHECK (btrim(name) <> '')
);

CREATE UNIQUE INDEX IF NOT EXISTS doctor_days_off_doctor_date_idx
  ON doctor_days_off (clinic_id, doctor_id, day_date);

CREATE INDEX IF NOT EXISTS doctor_days_off_clinic_range_idx
  ON doctor_days_off (clinic_id, day_date);

COMMIT;
