export const patientsListByFiltersQuery = `
  SELECT
    p.patient_id,
    p.display_name AS patient_display_name,
    p.cnp,
    p.sex,
    TO_CHAR(p.birth_date, 'YYYY-MM-DD') AS birth_date,
    p.city,
    p.phone_number,
    p.email,
    p.is_active,
    p.created_at,
    p.updated_at
  FROM patients p
  WHERE p.clinic_id = $1
    AND ($2::int IS NULL OR p.patient_id = $2)
    AND ($3::boolean IS NULL OR p.is_active = $3)
    AND (
      $8::text IS NULL
      OR p.display_name ILIKE $8
      OR regexp_replace(coalesce(p.phone_number, ''), '[^0-9]', '', 'g') LIKE $9
      OR (p.cnp IS NOT NULL AND p.cnp = $10)
    )
  ORDER BY
    CASE WHEN $6 = 'patient_id' AND $7 = 'asc' THEN p.patient_id END ASC,
    CASE WHEN $6 = 'patient_id' AND $7 = 'desc' THEN p.patient_id END DESC,
    CASE WHEN $6 = 'patient_display_name' AND $7 = 'asc' THEN p.display_name END ASC,
    CASE WHEN $6 = 'patient_display_name' AND $7 = 'desc' THEN p.display_name END DESC,
    CASE WHEN $6 = 'phone_number' AND $7 = 'asc' THEN p.phone_number END ASC,
    CASE WHEN $6 = 'phone_number' AND $7 = 'desc' THEN p.phone_number END DESC,
    CASE WHEN $6 = 'is_active' AND $7 = 'asc' THEN p.is_active END ASC,
    CASE WHEN $6 = 'is_active' AND $7 = 'desc' THEN p.is_active END DESC,
    CASE WHEN $6 = 'created_at' AND $7 = 'asc' THEN p.created_at END ASC,
    CASE WHEN $6 = 'created_at' AND $7 = 'desc' THEN p.created_at END DESC,
    p.patient_id ASC
  LIMIT $4
  OFFSET $5;
`;

export const patientsCountByFiltersQuery = `
  SELECT COUNT(*)::int AS total_count
  FROM patients p
  WHERE p.clinic_id = $1
    AND ($2::int IS NULL OR p.patient_id = $2)
    AND ($3::boolean IS NULL OR p.is_active = $3)
    AND (
      $4::text IS NULL
      OR p.display_name ILIKE $4
      OR regexp_replace(coalesce(p.phone_number, ''), '[^0-9]', '', 'g') LIKE $5
      OR (p.cnp IS NOT NULL AND p.cnp = $6)
    );
`;

export const patientsGetByIdQuery = `
  SELECT
    p.patient_id,
    p.clinic_id,
    p.display_name AS patient_display_name,
    p.cnp,
    p.sex,
    TO_CHAR(p.birth_date, 'YYYY-MM-DD') AS birth_date,
    p.city,
    p.phone_number,
    p.email,
    p.blood_type,
    p.allergies,
    p.chronic_conditions,
    p.current_medication,
    p.notes,
    p.is_active,
    p.created_at,
    p.updated_at
  FROM patients p
  WHERE p.patient_id = $1
    AND p.clinic_id = $2
  LIMIT 1;
`;

export const patientsCreateInsertQuery = `
  INSERT INTO patients (
    clinic_id,
    display_name,
    cnp,
    sex,
    birth_date,
    city,
    phone_number,
    email,
    blood_type,
    allergies,
    chronic_conditions,
    current_medication,
    notes,
    is_active
  ) VALUES (
    $1,
    $2,
    $3,
    $4,
    $5,
    $6,
    $7,
    $8,
    $9,
    $10,
    $11,
    $12,
    $13,
    $14
  )
  RETURNING
    patient_id,
    clinic_id,
    display_name AS patient_display_name,
    cnp,
    sex,
    TO_CHAR(birth_date, 'YYYY-MM-DD') AS birth_date,
    city,
    phone_number,
    email,
    blood_type,
    allergies,
    chronic_conditions,
    current_medication,
    notes,
    is_active,
    created_at,
    updated_at;
`;

export const patientsUpdateQuery = `
  UPDATE patients
  SET
    display_name = $3,
    cnp = $4,
    sex = $5,
    birth_date = $6,
    city = $7,
    phone_number = $8,
    email = $9,
    blood_type = $10,
    allergies = $11,
    chronic_conditions = $12,
    current_medication = $13,
    notes = $14,
    is_active = $15,
    updated_at = CURRENT_TIMESTAMP
  WHERE patient_id = $1
    AND clinic_id = $2
  RETURNING
    patient_id,
    clinic_id,
    display_name AS patient_display_name,
    cnp,
    sex,
    TO_CHAR(birth_date, 'YYYY-MM-DD') AS birth_date,
    city,
    phone_number,
    email,
    blood_type,
    allergies,
    chronic_conditions,
    current_medication,
    notes,
    is_active,
    created_at,
    updated_at;
`;

/**
 * MED-VOICE-E2E-004E - cautare pacient dupa telefon in aceeasi clinica.
 * Aceeasi semantica folosita de fluxul vocal: ultimele 9 cifre, doar pacienti activi.
 */
export const patientsByClinicIdAndPhoneQuery = `
  SELECT
    patient_id,
    clinic_id,
    display_name AS patient_display_name,
    cnp,
    sex,
    TO_CHAR(birth_date, 'YYYY-MM-DD') AS birth_date,
    city,
    phone_number,
    email,
    blood_type,
    allergies,
    chronic_conditions,
    current_medication,
    notes,
    is_active,
    created_at,
    updated_at
  FROM patients
  WHERE clinic_id = $1
    AND is_active = TRUE
    AND right(regexp_replace(coalesce(phone_number, ''), '\\D', '', 'g'), 9) = right($2, 9)
  ORDER BY patient_id
  LIMIT 51;
`;
/** MED-VISIT-SERVICES-001: actualizare doar a emailului (fara a rescrie fi?a completa). */
export const patientsUpdateEmailQuery = `
  UPDATE patients
  SET email = $3, updated_at = CURRENT_TIMESTAMP
  WHERE patient_id = $1
    AND clinic_id = $2
  RETURNING patient_id, email
`;

/**
 * MED-DEDUPE-001: cauta pacientul existent dupa CNP sau dupa ultimele 9 cifre
 * ale telefonului, ca sa nu apara dubluri cand datele vin din telefon, din
 * agentul vocal sau de la receptie.
 */
export const patientsDuplicatesQuery = `
  SELECT
    p.patient_id,
    p.display_name AS patient_display_name,
    p.cnp,
    p.phone_number
  FROM patients p
  WHERE p.clinic_id = $1
    AND ($4::int IS NULL OR p.patient_id <> $4)
    AND (
      ($2 <> '' AND p.cnp IS NOT NULL AND p.cnp = $2)
      OR ($3 <> '' AND p.phone_number IS NOT NULL
          AND right(regexp_replace(p.phone_number, '[^0-9]', '', 'g'), 9) = right(regexp_replace($3, '[^0-9]', '', 'g'), 9))
    )
  ORDER BY p.patient_id
  LIMIT 3;
`;
