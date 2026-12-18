/** Regula de suprapunere pentru programari are O SINGURA implementare:
 *  appointmentsOverlappingCountQuery din modulul appointments (filtreaza anularile).
 *  Aici pastram doar interogarea pentru HOLD-uri. */
export const holdsOverlapCountQuery = `
  SELECT COUNT(*)::int AS total_count
  FROM appointment_holds h
  WHERE h.clinic_id = $1
    AND h.doctor_id = $2
    AND ($3::bigint IS NULL OR h.hold_id <> $3)
    AND h.status = 'active'
    AND h.expires_at > CURRENT_TIMESTAMP
    AND h.start_date_time < $5::timestamptz
    AND h.end_date_time > $4::timestamptz;
`;

/**
 * MED-GCAL-005: HOLD-uri active ale ACELUIASI medic fizic, din toate clinicile
 * asociate. Returneaza DOAR un numar - fara utilizator, clinica sau pacient.
 */
export const holdsPractitionerOverlapCountQuery = `
  SELECT COUNT(*)::int AS total_count
  FROM appointment_holds h
  WHERE h.doctor_id = ANY($1::int[])
    AND ($2::bigint IS NULL OR h.hold_id <> $2)
    AND h.status = 'active'
    AND h.expires_at > CURRENT_TIMESTAMP
    AND h.start_date_time < $4::timestamptz
    AND h.end_date_time > $3::timestamptz;
`;

/** Materializeaza expirarea (indexul si listele vad doar statusuri corecte). */
export const expireElapsedHoldsQuery = `
  UPDATE appointment_holds
  SET status = 'expired', updated_at = CURRENT_TIMESTAMP
  WHERE clinic_id = $1
    AND doctor_id = $2
    AND status = 'active'
    AND expires_at <= CURRENT_TIMESTAMP;
`;

export const holdInsertQuery = `
  INSERT INTO appointment_holds (
    clinic_id, doctor_id, start_date_time, end_date_time, hold_key,
    created_by_user_id, status, expires_at
  ) VALUES ($1, $2, $3, $4, $5, $6, 'active', CURRENT_TIMESTAMP + ($7::text || ' seconds')::interval)
  RETURNING *;
`;

export const holdByKeyQuery = `
  SELECT * FROM appointment_holds
  WHERE clinic_id = $1 AND hold_key = $2
  LIMIT 1;
`;

export const holdByIdQuery = `
  SELECT * FROM appointment_holds
  WHERE hold_id = $1 AND clinic_id = $2
  LIMIT 1;
`;

export const holdByIdForUpdateQuery = `
  SELECT * FROM appointment_holds
  WHERE hold_id = $1 AND clinic_id = $2
  FOR UPDATE;
`;

export const holdExtendQuery = `
  UPDATE appointment_holds
  SET expires_at = LEAST(
        CURRENT_TIMESTAMP + ($3::text || ' seconds')::interval,
        created_at + ($4::text || ' seconds')::interval
      ),
      updated_at = CURRENT_TIMESTAMP
  WHERE hold_id = $1
    AND clinic_id = $2
    AND status = 'active'
    AND expires_at > CURRENT_TIMESTAMP
  RETURNING *;
`;

export const holdAbandonQuery = `
  UPDATE appointment_holds
  SET status = 'abandoned', updated_at = CURRENT_TIMESTAMP
  WHERE hold_id = $1
    AND clinic_id = $2
    AND status = 'active'
  RETURNING *;
`;

export const holdCommitQuery = `
  UPDATE appointment_holds
  SET status = 'committed', updated_at = CURRENT_TIMESTAMP
  WHERE hold_id = $1
    AND clinic_id = $2
    AND status = 'active'
  RETURNING *;
`;

export const activeHoldsListQuery = `
  SELECT hold_id, doctor_id, start_date_time, end_date_time, status, expires_at, created_at, updated_at
  FROM appointment_holds
  WHERE clinic_id = $1
    AND doctor_id = $2
    AND status = 'active'
    AND expires_at > CURRENT_TIMESTAMP
    AND start_date_time < $4::timestamptz
    AND end_date_time > $3::timestamptz
  ORDER BY start_date_time ASC;
`;

export const advisoryLockQuery = `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0));`;

export const userRoleQuery = `
  SELECT user_role_label, is_active
  FROM users
  WHERE user_id = $1 AND clinic_id = $2
  LIMIT 1;
`;
