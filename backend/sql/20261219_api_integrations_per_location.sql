-- MED-INTEG-005: conexiunile API trec de pe clinica pe LOCATIE.
-- Sursa: cererea utilizatorului din 19.12.2026 — „ar trebui ca fiecare locatie sa aiba datele de
-- conectare api (in administrare nu trebuie sa vada clientul) si cand vom sti ce soft folosesc
-- celelalte locatii sa le conectam”.
--
-- Backfill: singurul rand existent (clinic_id = 2, provider = 'medsoft') merge la locatia cu
-- orasul Craiova (clinic_locations.location_id = 2 „Proctohelp”), singura locatie pentru care
-- exista punct MedSoft (GET clinicLocations -> 1=Craiova, 2=Poiana Mare; last_test_message:
-- „Conexiune OK. 2 punct(e) de lucru: Craiova (#1), Poiana Mare (#2).”).
-- Daca vreun rand rămâne fara location_id, migrarea se opreste (nu se ghiceste locatia).

BEGIN;

ALTER TABLE clinic_api_integrations
  ADD COLUMN IF NOT EXISTS location_id bigint;

UPDATE clinic_api_integrations i
   SET location_id = l.location_id
  FROM clinic_locations l
 WHERE i.location_id IS NULL
   AND l.clinic_id = i.clinic_id
   AND lower(trim(l.city)) = 'craiova';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM clinic_api_integrations WHERE location_id IS NULL) THEN
    RAISE EXCEPTION 'clinic_api_integrations: exista randuri fara location_id (de atribuit manual inainte de migrare)';
  END IF;
END $$;

ALTER TABLE clinic_api_integrations
  ALTER COLUMN location_id SET NOT NULL,
  ADD CONSTRAINT clinic_api_integrations_location_fkey
    FOREIGN KEY (location_id) REFERENCES clinic_locations(location_id) ON DELETE CASCADE;

ALTER TABLE clinic_api_integrations DROP CONSTRAINT IF EXISTS clinic_api_integrations_clinic_provider_key;
ALTER TABLE clinic_api_integrations
  ADD CONSTRAINT clinic_api_integrations_clinic_location_provider_key UNIQUE (clinic_id, location_id, provider);

CREATE INDEX IF NOT EXISTS clinic_api_integrations_location_idx ON clinic_api_integrations (location_id);

COMMIT;
