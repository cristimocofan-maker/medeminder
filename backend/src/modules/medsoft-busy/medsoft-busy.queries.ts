/** MED-TZ-003: fusul clinicii, ca orele MedSoft (locale) sa fie transformate corect in UTC. */
export const medsoftClinicTimezoneQuery = `
  SELECT timezone
  FROM clinic_settings
  WHERE clinic_id = $1
  LIMIT 1
`;

/**
 * MED-SLOT-006: medicii legati la MedSoft, cu programul lor (pentru blocurile ocupate).
 *
 * O singura interogare: pentru fiecare medic cu legatura MedSoft, toate ferestrele de lucru.
 */
export const medsoftDoctorsWindowsQuery = `
  SELECT
    d.doctor_id,
    d.display_name,
    d.medsoft_doctor_id,
    d.slot_duration_minutes,
    s.weekday,
    s.start_time::text AS start_time,
    s.end_time::text AS end_time,
    s.location_id,
    s.recurrence_weeks,
    TO_CHAR(s.recurrence_anchor_date, 'YYYY-MM-DD') AS recurrence_anchor_date,
    s.recurrence_month_week
  FROM doctors d
  INNER JOIN doctor_schedules s
    ON s.doctor_id = d.doctor_id
   AND s.clinic_id = d.clinic_id
   AND s.is_active
  WHERE d.clinic_id = $1
    AND d.is_active
    AND d.medsoft_doctor_id IS NOT NULL
  ORDER BY d.doctor_id, s.weekday, s.start_time
`;
