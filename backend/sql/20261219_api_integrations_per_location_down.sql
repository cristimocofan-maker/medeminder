-- MED-INTEG-005 (down): revenire la un rand per (clinic_id, provider).
-- Atentie: daca exista mai multe locatii configurate cu acelasi provider, se pastreaza doar
-- randul cu integration_id minim (datele celorlalte locatii se pierd - backup inainte).

BEGIN;

ALTER TABLE clinic_api_integrations DROP CONSTRAINT IF EXISTS clinic_api_integrations_clinic_location_provider_key;
DROP INDEX IF EXISTS clinic_api_integrations_location_idx;
ALTER TABLE clinic_api_integrations DROP CONSTRAINT IF EXISTS clinic_api_integrations_location_fkey;

DELETE FROM clinic_api_integrations a
      USING clinic_api_integrations b
      WHERE a.clinic_id = b.clinic_id
        AND a.provider = b.provider
        AND a.integration_id > b.integration_id;

ALTER TABLE clinic_api_integrations DROP COLUMN IF EXISTS location_id;
ALTER TABLE clinic_api_integrations
  ADD CONSTRAINT clinic_api_integrations_clinic_provider_key UNIQUE (clinic_id, provider);

COMMIT;
