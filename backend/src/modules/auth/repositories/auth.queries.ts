export const authGetByEmailQuery = `
  SELECT
    u.user_id,
    u.clinic_id,
    u.email,
    u.password_hash,
    u.user_role_label,
    u.is_active,
    u.is_super_admin,
    -- MED-RBAC-002: medicul din spatele contului (pentru comutatorul „Mod manager / Mod medic”).
    u.doctor_id
  FROM users u
  WHERE u.email = $1
  LIMIT 1;
`;

/** MED-RBAC-005: medicul ales trebuie să existe chiar în clinica contului. */
export const authGetDoctorInClinicQuery = `
  SELECT
    d.doctor_id,
    d.is_active
  FROM doctors d
  WHERE d.doctor_id = $1
    AND d.clinic_id = $2
  LIMIT 1;
`;

/** MED-RBAC-005: legătura cont → medic, doar pentru contul propriu și clinica proprie. */
export const authSetUserDoctorQuery = `
  UPDATE users
  SET
    doctor_id = $3,
    updated_at = CURRENT_TIMESTAMP
  WHERE user_id = $1
    AND clinic_id = $2
  RETURNING doctor_id;
`;