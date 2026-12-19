export const voiceRequestsListByFiltersQuery = `
  SELECT
    vr.voice_request_id,
    vr.caller_name,
    vr.caller_phone,
    -- MED-UX-WIZ-001: id-urile cererii, ca „Programeaza” din /cereri sa pre-completeze
    -- medicul și locatia in wizard (nu doar numele lor).
    vr.requested_doctor_id,
    vr.requested_service_id,
    vr.location_id,
    ss.service_name AS requested_service_name,
    d.display_name AS requested_doctor_name,
    vr.preferred_from,
    vr.preferred_to,
    vr.notes,
    vr.status,
    vr.call_reference,
    vr.agent_id,
    vr.source,
    vr.appointment_id,
    a.appointment_status,
    a.start_date_time AS appointment_start_date_time,
    vr.handled_by_user_id,
    hu.email AS handled_by_user_email,
    vr.handled_at,
    vr.rejection_reason,
    vr.created_at,
    vr.updated_at
  FROM voice_requests vr
  LEFT JOIN specialization_services ss
    ON ss.service_id = vr.requested_service_id
   AND ss.clinic_id = vr.clinic_id
  LEFT JOIN doctors d
    ON d.doctor_id = vr.requested_doctor_id
   AND d.clinic_id = vr.clinic_id
  LEFT JOIN users hu
    ON hu.user_id = vr.handled_by_user_id
   AND hu.clinic_id = vr.clinic_id
  LEFT JOIN appointments a
    ON a.appointment_id = vr.appointment_id
   AND a.clinic_id = vr.clinic_id
  WHERE vr.clinic_id = $1
    AND ($2::text IS NULL OR vr.status = $2)
    -- MED-VOICE-REQ-002: ecranul Cereri este coada de lucru a receptiei. Apelurile care s-au
    -- terminat cu programare nu mai au ce cauta acolo (programarea este in agenda, iar urma
    -- rămîne in baza pentru audit). Cererile in care agentul nu a inteles sau nu a putut
    -- rezolva rămîn, pentru ca nu au programare.
    AND ($2::text IS NOT NULL OR (vr.status IN ('nou', 'preluat') AND vr.appointment_id IS NULL))
    AND ($3::timestamptz IS NULL OR vr.created_at >= $3)
    AND ($4::timestamptz IS NULL OR vr.created_at <= $4)
  -- MED-CALLS-005: "oldest" aduce cererea cea mai veche prima (coada de lucru a receptiei);
  -- orice altceva (sau lipsa parametrului) pastreaza ordinea de dinainte, cea mai noua prima.
  ORDER BY
    CASE WHEN $7::text = 'oldest' THEN vr.created_at END ASC,
    CASE WHEN $7::text <> 'oldest' THEN vr.created_at END DESC,
    CASE WHEN $7::text = 'oldest' THEN vr.voice_request_id END ASC,
    CASE WHEN $7::text <> 'oldest' THEN vr.voice_request_id END DESC
  LIMIT $5
  OFFSET $6;
`;

export const voiceRequestsCountByFiltersQuery = `
  SELECT COUNT(*)::int AS total_count
  FROM voice_requests vr
  WHERE vr.clinic_id = $1
    AND ($2::text IS NULL OR vr.status = $2)
    AND ($2::text IS NOT NULL OR (vr.status IN ('nou', 'preluat') AND vr.appointment_id IS NULL))
    AND ($3::timestamptz IS NULL OR vr.created_at >= $3)
    AND ($4::timestamptz IS NULL OR vr.created_at <= $4);
`;

export const voiceRequestsCountByStatusQuery = `
  SELECT COUNT(*)::int AS status_count
  FROM voice_requests
  WHERE clinic_id = $1
    AND status = $2;
`;

export const voiceRequestByIdQuery = `
  SELECT
    vr.voice_request_id,
    vr.caller_name,
    vr.caller_phone,
    vr.requested_doctor_id,
    vr.requested_service_id,
    vr.location_id,
    ss.service_name AS requested_service_name,
    d.display_name AS requested_doctor_name,
    vr.preferred_from,
    vr.preferred_to,
    vr.notes,
    vr.status,
    vr.call_reference,
    vr.agent_id,
    vr.source,
    vr.appointment_id,
    a.appointment_status,
    a.start_date_time AS appointment_start_date_time,
    vr.handled_by_user_id,
    hu.email AS handled_by_user_email,
    vr.handled_at,
    vr.rejection_reason,
    vr.created_at,
    vr.updated_at
  FROM voice_requests vr
  LEFT JOIN specialization_services ss
    ON ss.service_id = vr.requested_service_id
   AND ss.clinic_id = vr.clinic_id
  LEFT JOIN doctors d
    ON d.doctor_id = vr.requested_doctor_id
   AND d.clinic_id = vr.clinic_id
  LEFT JOIN users hu
    ON hu.user_id = vr.handled_by_user_id
   AND hu.clinic_id = vr.clinic_id
  LEFT JOIN appointments a
    ON a.appointment_id = vr.appointment_id
   AND a.clinic_id = vr.clinic_id
  WHERE vr.voice_request_id = $1
    AND vr.clinic_id = $2
  LIMIT 1;
`;

export const voiceRequestsClinicIsActiveQuery = `
  SELECT c.is_active
  FROM clinics c
  WHERE c.clinic_id = $1
  LIMIT 1;
`;

/** UPDATE conditional: o singura instructiune atomica (tranzactie implicita PostgreSQL).
 *  Constrangerea de status in WHERE garanteaza ca doar o singura tranzactie poate
 *  face trecerea; a doua nu gaseste rand de actualizat si primeste 409. */
export const voiceRequestTransitionStatusQuery = `
  UPDATE voice_requests
  SET
    status = $4,
    handled_by_user_id = $5,
    handled_at = CURRENT_TIMESTAMP,
    rejection_reason = $6,
    updated_at = CURRENT_TIMESTAMP
  WHERE voice_request_id = $1
    AND clinic_id = $2
    AND status = ANY($3::text[])
  RETURNING
    voice_request_id,
    clinic_id,
    caller_name,
    caller_phone,
    requested_service_id,
    requested_doctor_id,
    preferred_from,
    preferred_to,
    notes,
    status,
    call_reference,
    agent_id,
    source,
    handled_by_user_id,
    handled_at,
    rejection_reason,
    created_at,
    updated_at;
`;

export const voiceRequestsUserRoleQuery = `
  SELECT user_role_label, is_active
  FROM users
  WHERE user_id = $1
    AND clinic_id = $2
  LIMIT 1;
`;
