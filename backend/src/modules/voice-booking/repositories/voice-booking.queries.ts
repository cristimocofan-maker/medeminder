/**
 * MED-VOICE-BOOKING-001B - interogari pentru intentia vocala si rezultat.
 * Scrie DOAR in voice_requests (legatura intentie -> appointment), fara tabele noi.
 */

export const voiceIntentByKeyQuery = `
  SELECT
    voice_request_id,
    clinic_id,
    request_key,
    payload_hash,
    caller_name,
    caller_phone,
    requested_doctor_id,
    location_id,
    preferred_from,
    preferred_to,
    status,
    appointment_id
  FROM voice_requests
  WHERE clinic_id = $1
    AND request_key = $2
  LIMIT 1;
`;

/**
 * MED-VOICE-MULTI-002: toate cererile vocale ale aceleiasi conversatii. Agentul reia aceeasi
 * cheie pentru fiecare rezervare din apel, iar rezervarile suplimentare primesc chei derivate
 * `<request_key>:2`, `:3` ...
 */
export const voiceIntentFamilyQuery = `
  SELECT
    voice_request_id,
    clinic_id,
    request_key,
    payload_hash,
    caller_name,
    caller_phone,
    requested_doctor_id,
    location_id,
    preferred_from,
    preferred_to,
    status,
    appointment_id
  FROM voice_requests
  WHERE clinic_id = $1
    AND (request_key = $2 OR request_key LIKE $2 || ':%')
  ORDER BY voice_request_id ASC;
`;

export const voiceIntentByIdQuery = `
  SELECT
    voice_request_id,
    clinic_id,
    request_key,
    payload_hash,
    caller_name,
    caller_phone,
    requested_doctor_id,
    location_id,
    preferred_from,
    preferred_to,
    status,
    appointment_id
  FROM voice_requests
  WHERE clinic_id = $1
    AND voice_request_id = $2
  LIMIT 1;
`;

/** Claim atomic: un singur apel poate trece intentia din 'nou' in 'preluat'. */
export const voiceIntentClaimQuery = `
  UPDATE voice_requests
  SET status = 'preluat',
      handled_at = CURRENT_TIMESTAMP
  WHERE clinic_id = $1
    AND voice_request_id = $2
    AND status = 'nou'
    AND appointment_id IS NULL
  RETURNING voice_request_id;
`;

/** Legarea atomica a intentiei de rezultatul booking-ului. */
export const voiceIntentLinkAppointmentQuery = `
  UPDATE voice_requests
  SET appointment_id = $3,
      status = 'confirmat',
      handled_at = COALESCE(handled_at, CURRENT_TIMESTAMP)
  WHERE clinic_id = $1
    AND voice_request_id = $2
    AND appointment_id IS NULL
  RETURNING voice_request_id;
`;

export const voiceIntentReleaseClaimQuery = `
  UPDATE voice_requests
  SET status = 'nou',
      handled_at = NULL
  WHERE clinic_id = $1
    AND voice_request_id = $2
    AND status = 'preluat'
    AND appointment_id IS NULL
  RETURNING voice_request_id;
`;

/** MED-VOICE-NAME-003: numele declarat poate fi corectat de pacient inainte de rezervare. */
export const voiceIntentUpdateNameQuery = `
  UPDATE voice_requests
  SET caller_name = $3,
      updated_at = CURRENT_TIMESTAMP
  WHERE clinic_id = $1
    AND voice_request_id = $2
    AND appointment_id IS NULL
  RETURNING voice_request_id;
`;

export const voicePatientByPhoneQuery = `
  SELECT patient_id, display_name, phone_number
  FROM patients
  WHERE clinic_id = $1
    AND is_active = TRUE
    AND right(regexp_replace(coalesce(phone_number, ''), '\\D', '', 'g'), 9) = right($2, 9)
  ORDER BY patient_id
  LIMIT 2;
`;

export const voiceAppointmentByMarkerQuery = `
  SELECT
    a.appointment_id,
    a.clinic_id,
    a.doctor_id,
    d.display_name AS doctor_display_name,
    sp.display_name AS specialization_name,
    a.patient_id,
    p.display_name AS patient_display_name,
    a.start_date_time,
    a.end_date_time,
    a.appointment_status,
    a.appointment_notes,
    a.location_id,
    l.name AS location_name,
    l.address AS location_address,
    l.city AS location_city
  FROM appointments a
  INNER JOIN doctors d ON d.doctor_id = a.doctor_id AND d.clinic_id = a.clinic_id
  INNER JOIN patients p ON p.patient_id = a.patient_id AND p.clinic_id = a.clinic_id
  LEFT JOIN specializations sp ON sp.specialization_id = d.specialization_id
  LEFT JOIN LATERAL (
    SELECT cl.location_id, cl.name, cl.address, cl.city
    FROM clinic_locations cl
    WHERE cl.clinic_id = a.clinic_id
      AND cl.location_id = COALESCE(
        a.location_id,
        (SELECT ds.location_id FROM doctor_schedules ds
          WHERE ds.clinic_id = a.clinic_id AND ds.doctor_id = a.doctor_id AND ds.is_active
          ORDER BY ds.location_id LIMIT 1),
        (SELECT cl2.location_id FROM clinic_locations cl2
          WHERE cl2.clinic_id = a.clinic_id ORDER BY cl2.location_id LIMIT 1)
      )
    LIMIT 1
  ) l ON TRUE
  WHERE a.clinic_id = $1
    AND a.appointment_notes = $2
  ORDER BY a.appointment_id
  LIMIT 1;
`;

export const voiceAppointmentByIdQuery = `
  SELECT
    a.appointment_id,
    a.clinic_id,
    a.doctor_id,
    d.display_name AS doctor_display_name,
    sp.display_name AS specialization_name,
    a.patient_id,
    p.display_name AS patient_display_name,
    a.start_date_time,
    a.end_date_time,
    a.appointment_status,
    a.appointment_notes,
    a.location_id,
    l.name AS location_name,
    l.address AS location_address,
    l.city AS location_city
  FROM appointments a
  INNER JOIN doctors d ON d.doctor_id = a.doctor_id AND d.clinic_id = a.clinic_id
  INNER JOIN patients p ON p.patient_id = a.patient_id AND p.clinic_id = a.clinic_id
  LEFT JOIN specializations sp ON sp.specialization_id = d.specialization_id
  LEFT JOIN LATERAL (
    SELECT cl.location_id, cl.name, cl.address, cl.city
    FROM clinic_locations cl
    WHERE cl.clinic_id = a.clinic_id
      AND cl.location_id = COALESCE(
        a.location_id,
        (SELECT ds.location_id FROM doctor_schedules ds
          WHERE ds.clinic_id = a.clinic_id AND ds.doctor_id = a.doctor_id AND ds.is_active
          ORDER BY ds.location_id LIMIT 1),
        (SELECT cl2.location_id FROM clinic_locations cl2
          WHERE cl2.clinic_id = a.clinic_id ORDER BY cl2.location_id LIMIT 1)
      )
    LIMIT 1
  ) l ON TRUE
  WHERE a.clinic_id = $1
    AND a.appointment_id = $2
  LIMIT 1;
`;

export const voiceDoctorDisplayNameQuery = `
  SELECT display_name
  FROM doctors
  WHERE clinic_id = $1
    AND doctor_id = $2
  LIMIT 1;
`;

// MED-VOICE-PHONE-001: numerele clinicii (sedeu + locatii). Cand pacientul suna din
// centrala clinicii, numarul apelantului este chiar al clinicii = nu e numar de contact.
export const voiceClinicPhonesQuery = `
  SELECT phone
  FROM (
    SELECT phone FROM clinics WHERE clinic_id = $1
    UNION ALL
    SELECT phone FROM clinic_locations WHERE clinic_id = $1
  ) numere
  WHERE COALESCE(phone, '') <> '';
`;

/** Citire precisa a unui HOLD pentru verificarea legaturii cu intentia (fara scriere). */
export const voiceHoldByIdQuery = `
  SELECT hold_id, clinic_id, doctor_id, hold_key, start_date_time, end_date_time, status, expires_at
  FROM appointment_holds
  WHERE clinic_id = $1
    AND hold_id = $2
  LIMIT 1;
`;

export const voiceHoldByKeyQuery = `
  SELECT hold_id, clinic_id, doctor_id, hold_key, start_date_time, end_date_time, status, expires_at
  FROM appointment_holds
  WHERE clinic_id = $1
    AND hold_key = $2
  LIMIT 1;
`;

export const voiceClinicDisplayNameQuery = `
  SELECT display_name
  FROM clinics
  WHERE clinic_id = $1
  LIMIT 1;
`;


/** Eticheta locatiei pentru textul rostit de agent (nume + oras). */
export const voiceLocationLabelQuery = `
  SELECT name, city
  FROM clinic_locations
  WHERE clinic_id = $1 AND location_id = $2
  LIMIT 1;
`;

/**
 * MED-VOICE-LOC-001: locatia pentru SMS-ul cu harta.
 *
 * Se cauta in ordine: id-ul cerut, orasul cerut; daca niciunul nu e dat, prima locatie activa.
 * `maps_url` poate fi NULL - atunci agentul spune adresa si ofera o solicitare pentru receptie.
 */
export const voiceLocationForSmsQuery = `
  SELECT location_id, name, city, address, maps_url
  FROM clinic_locations
  WHERE clinic_id = $1
    AND ($2::bigint IS NULL OR location_id = $2::bigint)
    AND ($3::text IS NULL OR lower(COALESCE(city, '')) = lower($3::text))
  ORDER BY is_active DESC, sort_order ASC, location_id ASC
  LIMIT 1;
`;

/**
 * MED-VOICE-LOC-001: acelasi link nu pleaca de doua ori in 10 minute catre acelasi numar.
 * Comparatia se face pe ultimele 9 cifre, ca sa prinda si forma +40... si 0...
 */
export const voiceLocationSmsExistsQuery = `
  SELECT 1
  FROM sms_history
  WHERE clinic_id = $1
    AND template_key = 'location'
    AND status = 'sent'
    AND created_at > now() - interval '10 minutes'
    AND right(regexp_replace(COALESCE(phone_number, ''), '\\D', '', 'g'), 9)
        = right(regexp_replace($2, '\\D', '', 'g'), 9)
  LIMIT 1;
`;

/** Toate locatiile clinicii (id -> nume + oras), pentru etichetarea intervalelor libere. */
export const voiceClinicLocationsQuery = `
  SELECT location_id, name, city
  FROM clinic_locations
  WHERE clinic_id = $1
  ORDER BY location_id;
`;

/** Starea reala a clinicii, reverificata la fiecare apel Voice. */
export const voiceClinicGuardQuery = `
  SELECT c.is_active AS clinic_is_active, cs.voice_enabled AS voice_enabled
  FROM clinics c
  INNER JOIN clinic_settings cs ON cs.clinic_id = c.clinic_id
  WHERE c.clinic_id = $1
  LIMIT 1;
`;

// MED-VOICE-CITY-002: telefonul poate fi corectat la confirmare
// (agentul il colecteaza dupa crearea cererii; inainte se folosea un placeholder).
export const voiceIntentUpdatePhoneQuery = `
  UPDATE voice_requests
  SET caller_phone = $3,
      updated_at = CURRENT_TIMESTAMP
  WHERE clinic_id = $1
    AND voice_request_id = $2
  RETURNING voice_request_id;
`;

// MED-VOICE-NAME-004: dupa ce programarea exista, o corectare de nume trebuie sa ajunga
// si in fisa pacientului (altfel SMS-ul si agenda raman pe numele gresit).
export const voicePatientUpdateNameQuery = `
  UPDATE patients
  SET display_name = $3,
      updated_at = CURRENT_TIMESTAMP
  WHERE clinic_id = $1
    AND patient_id = $2
  RETURNING patient_id, display_name;
`;

/**
 * MED-VOICE-SMS-END-001: s-a trimis deja confirmarea pe SMS pentru aceasta programare?
 * Verificarea face trimiterea idempotenta (apelul poate fi reluat, sau agentul poate chema
 * finalizarea de doua ori la sfarsitul apelului).
 */
export const voiceConfirmationSmsExistsQuery = `
  SELECT 1
  FROM sms_history
  WHERE clinic_id = $1
    AND appointment_id = $2
    AND template_key = 'confirmation'
    -- MED-SMS-RETRY-001: doar un SMS chiar trimis blocheaza retrimiterea. Un rand 'failed'
    -- (ex. providerul nu era configurat) trebuie sa permita o noua incercare.
    AND status = 'sent'
  LIMIT 1;
`;

/**
 * MED-VOICE-DOC-001: medicii activi ai clinicii, cu specialitatea lor.
 * Se folosesc cand apelantul cere o specialitate, nu un medic anume: serverul verifica
 * disponibilitatea la TOTI medicii acelei specialitati, nu doar la primul.
 */
/**
 * MED-PROCTOHELP-009: programul recurent al medicilor din raspuns.
 * Read-only; aceeasi tabela doctor_schedules folosita de disponibilitate.
 */
export const voiceDoctorSchedulesQuery = `
  SELECT
    ds.doctor_id,
    cl.name AS location_name,
    cl.city,
    ds.weekday,
    ds.start_time,
    ds.end_time,
    ds.appointment_duration_minutes,
    ds.location_id,
    ds.recurrence_weeks,
    TO_CHAR(ds.recurrence_anchor_date, 'YYYY-MM-DD') AS recurrence_anchor_date,
    ds.recurrence_month_week
  FROM doctor_schedules ds
  LEFT JOIN clinic_locations cl ON cl.location_id = ds.location_id
  WHERE ds.clinic_id = $1
    AND ds.is_active = TRUE
    AND ds.doctor_id = ANY($2::bigint[])
  ORDER BY ds.doctor_id, ds.weekday, ds.start_time;
`;

export const voiceClinicDoctorsQuery = `
  SELECT
    d.doctor_id,
    d.display_name,
    s.display_name AS specialization_name
  FROM doctors d
  INNER JOIN specializations s ON s.specialization_id = d.specialization_id
  WHERE d.clinic_id = $1
    AND d.is_active = TRUE
  ORDER BY d.display_name;
`;
