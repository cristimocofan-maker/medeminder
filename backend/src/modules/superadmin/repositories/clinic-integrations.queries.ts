/**
 * MED-INTEG-001: interogarile pentru conexiunile API ale clinicii.
 *
 * Upsert-ul pastreaza cheia API existenta cand payload-ul nu trimite una noua
 * (ecranul de platforma nu re-afiseaza cheia, deci nu o poate retrimite) si o
 * sterge cand primeste string gol.
 */
export const clinicIntegrationsListQuery = `
  SELECT
    integration_id,
    clinic_id,
    location_id,
    provider,
    base_url,
    client_path,
    api_key_encrypted,
    is_active,
    config,
    last_test_at,
    last_test_status,
    last_test_message,
    updated_at
  FROM clinic_api_integrations
  WHERE clinic_id = $1 AND location_id = $2
  ORDER BY provider
`;

export const clinicIntegrationUpsertQuery = `
  INSERT INTO clinic_api_integrations (
    clinic_id,
    location_id,
    provider,
    base_url,
    client_path,
    api_key_encrypted,
    is_active,
    config
  )
  VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::jsonb, '{}'::jsonb))
  ON CONFLICT (clinic_id, location_id, provider) DO UPDATE SET
    base_url = EXCLUDED.base_url,
    client_path = EXCLUDED.client_path,
    api_key_encrypted = CASE
      WHEN $9::boolean THEN NULL
      ELSE COALESCE(EXCLUDED.api_key_encrypted, clinic_api_integrations.api_key_encrypted)
    END,
    is_active = EXCLUDED.is_active,
    config = COALESCE(EXCLUDED.config, clinic_api_integrations.config),
    updated_at = now()
  RETURNING
    integration_id,
    clinic_id,
    location_id,
    provider,
    base_url,
    client_path,
    api_key_encrypted,
    is_active,
    config,
    last_test_at,
    last_test_status,
    last_test_message,
    updated_at
`;

export const clinicIntegrationTestResultQuery = `
  UPDATE clinic_api_integrations
  SET
    last_test_at = now(),
    last_test_status = $4,
    last_test_message = $5,
    updated_at = now()
  WHERE clinic_id = $1 AND location_id = $2 AND provider = $3
  RETURNING last_test_at, last_test_status, last_test_message
`;

export const clinicIntegrationDeleteQuery = `
  DELETE FROM clinic_api_integrations
  WHERE clinic_id = $1 AND location_id = $2 AND provider = $3
`;

/** MED-INTEG-005: locatiile clinicii, pentru ecranul de platforma (integrare pe locatie). */
export const clinicLocationsForIntegrationsQuery = `
  SELECT location_id, name, city, is_active
  FROM clinic_locations
  WHERE clinic_id = $1
  ORDER BY sort_order NULLS LAST, location_id
`;

export const clinicLocationBelongsToClinicQuery = `
  SELECT 1 FROM clinic_locations WHERE clinic_id = $1 AND location_id = $2 LIMIT 1
`;
