export const appointmentsListByFiltersQuery = `
  SELECT
    a.appointment_id,
    a.doctor_id,
    d.display_name AS doctor_display_name,
    a.patient_id,
    p.display_name AS patient_display_name,
    a.appointment_status,
    a.confirmation_status,
    a.start_date_time,
    a.end_date_time,
    a.appointment_notes,
    a.checked_in_at,
    a.in_cabinet_at,
    a.consult_finalized_at,
    a.results_finalized_at,
    a.paid_at,
    a.doctor_sheet_printed_at,
    COALESCE((SELECT SUM(s.final_price) FROM appointment_services s WHERE s.appointment_id = a.appointment_id), 0)::numeric AS services_total,
    COALESCE((SELECT SUM(p.amount) FROM appointment_payments p WHERE p.appointment_id = a.appointment_id AND p.method = 'numerar'), 0)::numeric AS paid_cash,
    COALESCE((SELECT SUM(p.amount) FROM appointment_payments p WHERE p.appointment_id = a.appointment_id AND p.method = 'card'), 0)::numeric AS paid_card,
    COALESCE((SELECT SUM(p.amount) FROM appointment_payments p WHERE p.appointment_id = a.appointment_id AND p.method = 'transfer'), 0)::numeric AS paid_transfer,
    COALESCE((SELECT SUM(p.amount) FROM appointment_payments p WHERE p.appointment_id = a.appointment_id), 0)::numeric AS paid_total,
    (SELECT r.updated_at FROM appointment_results r WHERE r.appointment_id = a.appointment_id) AS results_saved_at,
    a.patient_confirmation_status,
    a.location_id,
    loc.name AS location_name,
    loc.city AS location_city,
    a.created_at,
    a.updated_at
  FROM appointments a
  LEFT JOIN clinic_locations loc
    ON loc.location_id = a.location_id
   AND loc.clinic_id = a.clinic_id
  INNER JOIN doctors d
    ON d.doctor_id = a.doctor_id
   AND d.clinic_id = a.clinic_id
  INNER JOIN patients p
    ON p.patient_id = a.patient_id
   AND p.clinic_id = a.clinic_id
  WHERE a.clinic_id = $1
    AND ($2::int IS NULL OR a.appointment_id = $2)
    AND ($3::int IS NULL OR a.doctor_id = $3)
    AND ($4::int IS NULL OR a.patient_id = $4)
    AND ($5::text IS NULL OR a.appointment_status = $5)
    AND ($6::text IS NULL OR a.confirmation_status = $6)
    AND ($7::timestamptz IS NULL OR a.start_date_time >= $7)
    AND ($8::timestamptz IS NULL OR a.start_date_time <= $8)
    AND ($13::int IS NULL OR a.location_id = $13)
  ORDER BY
    CASE WHEN $11 = 'appointment_id' AND $12 = 'asc' THEN a.appointment_id END ASC,
    CASE WHEN $11 = 'appointment_id' AND $12 = 'desc' THEN a.appointment_id END DESC,
    CASE WHEN $11 = 'start_date_time' AND $12 = 'asc' THEN a.start_date_time END ASC,
    CASE WHEN $11 = 'start_date_time' AND $12 = 'desc' THEN a.start_date_time END DESC,
    CASE WHEN $11 = 'doctor_id' AND $12 = 'asc' THEN a.doctor_id END ASC,
    CASE WHEN $11 = 'doctor_id' AND $12 = 'desc' THEN a.doctor_id END DESC,
    CASE WHEN $11 = 'patient_id' AND $12 = 'asc' THEN a.patient_id END ASC,
    CASE WHEN $11 = 'patient_id' AND $12 = 'desc' THEN a.patient_id END DESC,
    CASE WHEN $11 = 'appointment_status' AND $12 = 'asc' THEN a.appointment_status END ASC,
    CASE WHEN $11 = 'appointment_status' AND $12 = 'desc' THEN a.appointment_status END DESC,
    CASE WHEN $11 = 'created_at' AND $12 = 'asc' THEN a.created_at END ASC,
    CASE WHEN $11 = 'created_at' AND $12 = 'desc' THEN a.created_at END DESC,
    a.appointment_id ASC
  LIMIT $9
  OFFSET $10;
`;

export const appointmentsCountByFiltersQuery = `
  SELECT COUNT(*)::int AS total_count
  FROM appointments a
  WHERE a.clinic_id = $1
    AND ($2::int IS NULL OR a.appointment_id = $2)
    AND ($3::int IS NULL OR a.doctor_id = $3)
    AND ($4::int IS NULL OR a.patient_id = $4)
    AND ($5::text IS NULL OR a.appointment_status = $5)
    AND ($6::text IS NULL OR a.confirmation_status = $6)
    AND ($7::timestamptz IS NULL OR a.start_date_time >= $7)
    AND ($8::timestamptz IS NULL OR a.start_date_time <= $8)
    AND ($9::int IS NULL OR a.location_id = $9);
`;

/** MED-SMS-LINK-007: datele reale pentru SMS-ul catre pacient - adresa LOCATIEI programarii, nu a firmei. */
export const appointmentsSmsContextQuery = `
  SELECT
    c.display_name AS clinic_name,
    l.name AS location_name,
    l.address AS location_address,
    l.city AS location_city
  FROM appointments a
  JOIN clinics c ON c.clinic_id = a.clinic_id
  LEFT JOIN clinic_locations l ON l.location_id = a.location_id AND l.clinic_id = a.clinic_id
  WHERE a.appointment_id = $1 AND a.clinic_id = $2
`;

/** MED-SMS-LINK-005: dupa o mutare, expirarea linkului din SMS urmeaza noua ora a programarii. */
export const appointmentsUpdatePatientActionExpiryQuery = `
  UPDATE appointments
  SET
    patient_action_token_expires_at = $3,
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
  RETURNING appointment_id;
`;

export const appointmentsGetByIdQuery = `
  SELECT
    a.appointment_id,
    a.clinic_id,
    a.doctor_id,
    d.display_name AS doctor_display_name,
    a.patient_id,
    p.display_name AS patient_display_name,
    a.appointment_status,
    a.confirmation_status,
    a.start_date_time,
    a.end_date_time,
    a.appointment_notes,
    a.patient_action_token,
    a.patient_action_token_expires_at,
    a.patient_confirmation_status,
    a.patient_confirmed_at,
    a.patient_cancelled_at,
    a.patient_reschedule_requested_at,
    a.checked_in_at,
    a.doctor_sheet_printed_at,
    a.in_cabinet_at,
    a.consult_finalized_at,
    a.results_finalized_at,
    a.results_finalized_by_user_id,
    a.paid_at,
    a.created_at,
    a.updated_at
  FROM appointments a
  INNER JOIN doctors d
    ON d.doctor_id = a.doctor_id
   AND d.clinic_id = a.clinic_id
  INNER JOIN patients p
    ON p.patient_id = a.patient_id
   AND p.clinic_id = a.clinic_id
  WHERE a.appointment_id = $1
    AND a.clinic_id = $2
  LIMIT 1;
`;

export const appointmentsCreateInsertQuery = `
  INSERT INTO appointments (
    clinic_id,
    doctor_id,
    patient_id,
    start_date_time,
    end_date_time,
    appointment_notes,
    appointment_status,
    confirmation_status,
    patient_action_token,
    patient_action_token_expires_at,
    patient_confirmation_status,
    location_id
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
    $12
  )
  RETURNING appointment_id;
`;

export const appointmentsUpdateQuery = `
  UPDATE appointments
  SET
    doctor_id = $3,
    patient_id = $4,
    start_date_time = $5,
    end_date_time = $6,
    appointment_notes = $7,
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
  RETURNING appointment_id;
`;

export const appointmentsConfirmQuery = `
  UPDATE appointments
  SET
    confirmation_status = $3,
    appointment_status = $4,
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
    AND (
      appointment_status NOT ILIKE 'anul%'
      OR $4 ILIKE 'anul%'
    )
  RETURNING appointment_id;
`;

// MED-CHECKIN-001: check-in la receptie. Momentul sosirii este sursa de adevar pentru statusul "Sosit".
export const appointmentsCheckInQuery = `
  UPDATE appointments
  SET
    checked_in_at = COALESCE(checked_in_at, CURRENT_TIMESTAMP),
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
    AND appointment_status NOT ILIKE 'anul%'
  RETURNING appointment_id;
`;

export const appointmentsUndoCheckInQuery = `
  UPDATE appointments
  SET
    checked_in_at = NULL,
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
  RETURNING appointment_id;
`;

// MED-OPERATIONAL-001: marcaj ca fisa de intrare a fost listata pentru medic.
export const appointmentsMarkDoctorSheetPrintedQuery = `
  UPDATE appointments
  SET
    doctor_sheet_printed_at = COALESCE(doctor_sheet_printed_at, CURRENT_TIMESTAMP),
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
  RETURNING appointment_id;
`;

export const appointmentsGetByPatientActionTokenQuery = `
  SELECT
    a.appointment_id,
    a.clinic_id,
    a.doctor_id,
    d.display_name AS doctor_display_name,
    a.patient_id,
    p.display_name AS patient_display_name,
    p.email AS patient_email,
    a.appointment_status,
    a.confirmation_status,
    a.start_date_time,
    a.end_date_time,
    a.appointment_notes,
    a.patient_action_token,
    a.patient_action_token_expires_at,
    a.patient_confirmation_status,
    a.patient_confirmed_at,
    a.patient_cancelled_at,
    a.patient_reschedule_requested_at,
    latest_message.message_id AS latest_email_message_id,
    a.created_at,
    a.updated_at
  FROM appointments a
  INNER JOIN doctors d
    ON d.doctor_id = a.doctor_id
   AND d.clinic_id = a.clinic_id
  INNER JOIN patients p
    ON p.patient_id = a.patient_id
   AND p.clinic_id = a.clinic_id
  LEFT JOIN LATERAL (
    SELECT m.message_id
    FROM messages m
    WHERE m.clinic_id = a.clinic_id
      AND m.appointment_id = a.appointment_id
      AND m.channel_type = 'Email'
    ORDER BY m.created_at DESC, m.message_id DESC
    LIMIT 1
  ) latest_message ON TRUE
  WHERE a.patient_action_token = $1
  LIMIT 1;
`;

export const appointmentsMarkPatientConfirmedQuery = `
  UPDATE appointments
  SET
    patient_confirmation_status = 'confirmed',
    patient_confirmed_at = COALESCE(patient_confirmed_at, CURRENT_TIMESTAMP),
    confirmation_status = 'Răspuns DA',
    appointment_status = 'Confirmată',
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
    AND appointment_status NOT ILIKE 'anul%'
  RETURNING appointment_id;
`;

export const appointmentsMarkPatientCancelledQuery = `
  UPDATE appointments
  SET
    patient_confirmation_status = 'cancelled',
    patient_cancelled_at = COALESCE(patient_cancelled_at, CURRENT_TIMESTAMP),
    confirmation_status = 'Răspuns NU',
    appointment_status = 'Anulată',
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
  RETURNING appointment_id;
`;

/**
 * MED-FLOW-004: anularea programarii din CLINICA (receptie/manager), nu de catre pacient.
 * Scrie exact starea pe care o produce anularea din linkul pacientului si pe care o recunoaste
 * `deriveAppointmentStatus` (statusul afisat in toata aplicatia), ca programarea sa iasa din
 * agenda activa, din dashboard si din fisele care listeaza programari.
 *
 * `confirmation_status` NU se atinge: ramane raspunsul real al pacientului, ca sa se vada
 * cinstit ca anularea a venit din clinica, nu ca un refuz al pacientului.
 */
export const appointmentsCancelByClinicQuery = `
    UPDATE appointments
    SET
    appointment_status = 'Anulată',
    patient_confirmation_status = 'cancelled',
    patient_cancelled_at = COALESCE(patient_cancelled_at, CURRENT_TIMESTAMP),
    updated_at = CURRENT_TIMESTAMP
    WHERE appointment_id = $1
    AND clinic_id = $2
    RETURNING appointment_id;
    `;

export const appointmentsMarkPatientRescheduleRequestedQuery = `
  UPDATE appointments
  SET
    patient_confirmation_status = 'reschedule_requested',
    patient_reschedule_requested_at = COALESCE(patient_reschedule_requested_at, CURRENT_TIMESTAMP),
    confirmation_status = 'Răspuns REPROGRAMEAZĂ',
    appointment_status = 'Cerere de reprogramare',
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
  RETURNING appointment_id;
`;

export const appointmentsOverlappingCountQuery = `
  SELECT COUNT(*)::int AS total_count
  FROM appointments a
  WHERE a.clinic_id = $1
    AND a.doctor_id = $2
    AND ($3::int IS NULL OR a.appointment_id <> $3)
    AND a.appointment_status NOT ILIKE 'anul%'
    AND a.start_date_time < $5::timestamptz
    AND a.end_date_time > $4::timestamptz;
`;

/**
 * MED-GCAL-005: suprapuneri pentru ACELASI medic fizic, pe mai multe clinicii.
 * Returneaza DOAR un numar - fara pacient, fara clinica, fara note.
 */
export const appointmentsPractitionerOverlapCountQuery = `
  SELECT COUNT(*)::int AS total_count
  FROM appointments a
  WHERE a.doctor_id = ANY($1::int[])
    AND ($2::int IS NULL OR a.appointment_id <> $2)
    AND a.appointment_status NOT ILIKE 'anul%'
    AND a.start_date_time < $4::timestamptz
    AND a.end_date_time > $3::timestamptz;
`;
// MED-FLOW-001: stari operationale ale fluxului (cabinet -> consult -> rezultat -> plata).
export const appointmentsStartConsultQuery = `
  UPDATE appointments
  SET
    in_cabinet_at = COALESCE(in_cabinet_at, CURRENT_TIMESTAMP),
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
    AND appointment_status NOT ILIKE 'anul%'
  RETURNING appointment_id;
`;

export const appointmentsUndoStartConsultQuery = `
  UPDATE appointments
  SET
    in_cabinet_at = NULL,
    consult_finalized_at = NULL,
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
  RETURNING appointment_id;
`;

// Medicul (sau receptia, cand transcrie foaia medicului) inchide consultatia.
export const appointmentsFinalizeConsultQuery = `
  UPDATE appointments
  SET
    in_cabinet_at = COALESCE(in_cabinet_at, CURRENT_TIMESTAMP),
    consult_finalized_at = COALESCE(consult_finalized_at, CURRENT_TIMESTAMP),
    results_finalized_at = COALESCE(results_finalized_at, CURRENT_TIMESTAMP),
    results_finalized_by_user_id = COALESCE(results_finalized_by_user_id, $3),
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
    AND appointment_status NOT ILIKE 'anul%'
  RETURNING appointment_id;
`;

export const appointmentsReopenConsultQuery = `
  UPDATE appointments
  SET
    consult_finalized_at = NULL,
    results_finalized_at = NULL,
    results_finalized_by_user_id = NULL,
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
  RETURNING appointment_id;
`;

// Finalizarea programarii: se face la incasare (inclusiv cu plata partiala).
export const appointmentsFinalizeQuery = `
  UPDATE appointments
  SET
    appointment_status = 'Finalizată',
    paid_at = COALESCE(paid_at, CURRENT_TIMESTAMP),
    updated_at = CURRENT_TIMESTAMP
  WHERE appointment_id = $1
    AND clinic_id = $2
  RETURNING appointment_id;
`;

// MED-FLOW-003: jurnal de flux (motivul redeschiderii / re-emiterii rezultatului).
export const appointmentsFlowLogInsertQuery = `
  INSERT INTO appointment_flow_log (clinic_id, appointment_id, action, reason, user_id)
  VALUES ($1, $2, $3, $4, $5);
`;

/**
 * MED-SCALE-001: agregare pe locatii pentru dashboardul de retea.
 * Evita descarcarea tuturor programarilor doar ca sa afisam cateva cifre.
 */
export const appointmentsSummaryByLocationQuery = `
  SELECT
    a.location_id AS group_id,
    COALESCE(l.name, 'Fara locatie') AS group_name,
    l.city AS group_city,
    COUNT(*) FILTER (WHERE a.appointment_status NOT ILIKE 'anul%')::int AS total,
    COUNT(*) FILTER (WHERE a.appointment_status NOT ILIKE 'anul%' AND a.confirmation_status LIKE 'R%spuns DA')::int AS confirmed,
    COUNT(*) FILTER (WHERE a.appointment_status NOT ILIKE 'anul%' AND (a.confirmation_status IS NULL OR a.confirmation_status NOT LIKE 'R%spuns DA'))::int AS pending,
    COUNT(*) FILTER (WHERE a.appointment_status ILIKE 'anul%')::int AS cancelled,
    COUNT(*) FILTER (WHERE a.appointment_status NOT ILIKE 'anul%' AND a.checked_in_at IS NOT NULL)::int AS checked_in
  FROM appointments a
  LEFT JOIN clinic_locations l ON l.location_id = a.location_id
  WHERE a.clinic_id = $1
    AND a.start_date_time >= $2
    AND a.start_date_time < $3
    AND ($4::int IS NULL OR a.doctor_id = $4)
  GROUP BY a.location_id, l.name, l.city
  ORDER BY total DESC, group_name ASC;
`;

export const appointmentsSummaryByDoctorQuery = `
  SELECT
    a.doctor_id AS group_id,
    d.display_name AS group_name,
    CAST(NULL AS text) AS group_city,
    COUNT(*) FILTER (WHERE a.appointment_status NOT ILIKE 'anul%')::int AS total,
    COUNT(*) FILTER (WHERE a.appointment_status NOT ILIKE 'anul%' AND a.confirmation_status LIKE 'R%spuns DA')::int AS confirmed,
    COUNT(*) FILTER (WHERE a.appointment_status NOT ILIKE 'anul%' AND (a.confirmation_status IS NULL OR a.confirmation_status NOT LIKE 'R%spuns DA'))::int AS pending,
    COUNT(*) FILTER (WHERE a.appointment_status ILIKE 'anul%')::int AS cancelled,
    COUNT(*) FILTER (WHERE a.appointment_status NOT ILIKE 'anul%' AND a.checked_in_at IS NOT NULL)::int AS checked_in
  FROM appointments a
  JOIN doctors d ON d.doctor_id = a.doctor_id
  WHERE a.clinic_id = $1
    AND a.start_date_time >= $2
    AND a.start_date_time < $3
    AND ($4::int IS NULL OR a.doctor_id = $4)
  GROUP BY a.doctor_id, d.display_name
  ORDER BY total DESC, group_name ASC;
`;

