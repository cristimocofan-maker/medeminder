/**
 * MED-SAAS-001: interogarile pentru zona de platforma (superadmin).
 *
 * Toate rapoartele folosesc granite de zi in ora Romaniei si sunt agregate in SQL,
 * ca pagina financiara sa ramana rapida chiar si cu zeci de mii de evenimente.
 */
import { REMINDER_SMS_TEMPLATE_KEYS } from "../../../shared/outbound/outbound.constants";

/**
 * MED-SAAS-008: tipurile de SMS facturate ca add-on `reminder_sms` (confirmare + memento).
 * Lista vine din `shared/outbound/outbound.constants` - aceeasi pe care o respecta gate-ul de
 * outbound din workerul de SMS, deci „ce se factureaza" = „ce se poate opri per clinica".
 */
export const REMINDER_SMS_KEY_SQL_LIST = REMINDER_SMS_TEMPLATE_KEYS.map((key) => `'${key}'`).join(", ");

export const superadminClinicsListQuery = `
  SELECT
    c.clinic_id,
    c.display_name,
    c.is_active,
    c.created_at,
    COALESCE(b.plan_name, 'Standard') AS plan_name,
    COALESCE(b.monthly_fee, 0) AS monthly_fee,
    COALESCE(b.currency, 'RON') AS currency,
    COALESCE(b.is_billing_active, TRUE) AS is_billing_active,
    COALESCE(b.billing_contact_email, '') AS billing_contact_email,
    (SELECT COUNT(*)::int FROM doctors d WHERE d.clinic_id = c.clinic_id) AS doctors_count,
    (SELECT COUNT(*)::int FROM specializations s WHERE s.clinic_id = c.clinic_id) AS specializations_count,
    (SELECT COUNT(*)::int FROM users u WHERE u.clinic_id = c.clinic_id) AS users_count,
    (SELECT COUNT(*)::int FROM patients p WHERE p.clinic_id = c.clinic_id) AS patients_count,
    (SELECT COUNT(*)::int FROM appointments a WHERE a.clinic_id = c.clinic_id) AS appointments_total,
    (SELECT COUNT(*)::int FROM appointments a
      WHERE a.clinic_id = c.clinic_id
        AND a.start_date_time >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
        AND a.start_date_time < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')) AS appointments_period,
    (SELECT COUNT(*)::int FROM appointments a
      WHERE a.clinic_id = c.clinic_id
        AND a.start_date_time >= now()
        AND a.start_date_time < now() + interval '30 days') AS appointments_next_30_days,
    COALESCE((SELECT SUM(u.amount) FROM clinic_usage_events u
      WHERE u.clinic_id = c.clinic_id
        AND u.occurred_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
        AND u.occurred_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')), 0) AS usage_amount_period,
    COALESCE((SELECT SUM(u.amount) FROM clinic_usage_events u
      WHERE u.clinic_id = c.clinic_id
        AND u.occurred_at >= date_trunc('month', now() AT TIME ZONE 'Europe/Bucharest') AT TIME ZONE 'Europe/Bucharest'), 0) AS usage_amount_month,
    COALESCE((SELECT SUM(u.amount) FROM clinic_usage_events u WHERE u.clinic_id = c.clinic_id), 0) AS usage_amount_total,
    (SELECT MAX(u.occurred_at) FROM clinic_usage_events u WHERE u.clinic_id = c.clinic_id) AS last_usage_at,
    COALESCE(v.agent_id, '') AS voice_agent_id,
    COALESCE(v.agent_name, '') AS voice_agent_name,
    COALESCE(v.phone_number, '') AS voice_phone_number,
    COALESCE(v.phone_number_id, '') AS voice_phone_number_id,
    COALESCE(v.is_active, FALSE) AS voice_agent_active,
    COALESCE(cs.voice_enabled, FALSE) AS voice_enabled
  FROM clinics c
  LEFT JOIN clinic_billing_settings b ON b.clinic_id = c.clinic_id
  LEFT JOIN clinic_voice_agents v ON v.clinic_id = c.clinic_id
  LEFT JOIN clinic_settings cs ON cs.clinic_id = c.clinic_id
  ORDER BY c.is_active DESC, c.display_name ASC;
`;

export const superadminClinicByIdQuery = `
  SELECT
    c.clinic_id,
    c.display_name,
    c.is_active,
    c.created_at,
    COALESCE(c.legal_name, '') AS legal_name,
    COALESCE(c.registration_number, '') AS registration_number,
    COALESCE(c.legal_representative, '') AS legal_representative,
    COALESCE(c.address, '') AS address,
    COALESCE(c.phone, '') AS phone,
    COALESCE(c.email, '') AS email,
    COALESCE(b.plan_id, 0) AS plan_id,
    COALESCE(b.plan_name, 'Standard') AS plan_name,
    COALESCE(b.monthly_fee, 0) AS monthly_fee,
    COALESCE(b.currency, 'RON') AS currency,
    COALESCE(b.is_billing_active, TRUE) AS is_billing_active,
    COALESCE(b.billing_contact_email, '') AS billing_contact_email,
    COALESCE(b.billing_notes, '') AS billing_notes,
    (SELECT COUNT(*)::int FROM doctors d WHERE d.clinic_id = c.clinic_id) AS doctors_count,
    (SELECT COUNT(*)::int FROM specializations s WHERE s.clinic_id = c.clinic_id) AS specializations_count,
    (SELECT COUNT(*)::int FROM users u WHERE u.clinic_id = c.clinic_id) AS users_count,
    (SELECT COUNT(*)::int FROM patients p WHERE p.clinic_id = c.clinic_id) AS patients_count,
    (SELECT COUNT(*)::int FROM appointments a WHERE a.clinic_id = c.clinic_id) AS appointments_total,
    (SELECT MAX(u.occurred_at) FROM clinic_usage_events u WHERE u.clinic_id = c.clinic_id) AS last_usage_at,
    COALESCE((SELECT SUM(u.amount) FROM clinic_usage_events u
      WHERE u.clinic_id = c.clinic_id
        AND u.occurred_at >= ($2::date::timestamp AT TIME ZONE 'Europe/Bucharest')
        AND u.occurred_at < (($3::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')), 0) AS usage_amount_period,
    COALESCE(v.agent_id, '') AS voice_agent_id,
    COALESCE(v.agent_name, '') AS voice_agent_name,
    COALESCE(v.phone_number, '') AS voice_phone_number,
    COALESCE(v.phone_number_id, '') AS voice_phone_number_id,
    COALESCE(v.is_active, FALSE) AS voice_agent_active,
    COALESCE(cs.voice_enabled, FALSE) AS voice_enabled
  FROM clinics c
  LEFT JOIN clinic_billing_settings b ON b.clinic_id = c.clinic_id
  LEFT JOIN clinic_voice_agents v ON v.clinic_id = c.clinic_id
  LEFT JOIN clinic_settings cs ON cs.clinic_id = c.clinic_id
  WHERE c.clinic_id = $1
  LIMIT 1;
`;

/**
 * MED-BILL-006: contoarele clinicii vin EXCLUSIV din baza de date reala.
 *
 * - programarile sunt numarate dupa data inregistrarii (cate s-au facut in perioada),
 *   separat de cele care au data programata in perioada;
 * - SMS-urile sunt numarate din `sms_history` (total si trimise);
 * - apelurile sunt numarate din convorbirile inregistrate in `clinic_usage_events`
 *   (o convorbire = un `reference_id`), cu rezerva ca `voice_requests` (cereri venite
 *   prin gateway-ul vocal) si `appointment_calls` (apeluri facute de clinica) pot
 *   exista inainte ca sincronizarea cu ElevenLabs sa le duca in consum;
 * - emailurile sunt numarate din `messages`.
 */
export const superadminClinicCountersQuery = `
  WITH perioada AS (
    SELECT ($2::date::timestamp AT TIME ZONE 'Europe/Bucharest') AS start_ts,
           (($3::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest') AS end_ts
  ),
  valori AS (
    SELECT
      (SELECT COUNT(*)::int FROM doctors d WHERE d.clinic_id = $1) AS doctors_total,
      (SELECT COUNT(*)::int FROM specializations s WHERE s.clinic_id = $1) AS specializations_total,
      (SELECT COUNT(*)::int FROM users u WHERE u.clinic_id = $1) AS users_total,
      (SELECT COUNT(*)::int FROM patients pt WHERE pt.clinic_id = $1) AS patients_total,
      (SELECT COUNT(*)::int FROM appointments a
        WHERE a.clinic_id = $1
          AND a.created_at >= p.start_ts
          AND a.created_at < p.end_ts) AS appointments_created_period,
      (SELECT COUNT(*)::int FROM appointments a
        WHERE a.clinic_id = $1
          AND a.start_date_time >= p.start_ts
          AND a.start_date_time < p.end_ts) AS appointments_period,
      (SELECT COUNT(*)::int FROM appointments a
        WHERE a.clinic_id = $1
          AND a.start_date_time >= p.start_ts
          AND a.start_date_time < p.end_ts
          AND a.appointment_status = 'Anulata') AS appointments_cancelled_period,
      (SELECT COUNT(*)::int FROM appointments a
        WHERE a.clinic_id = $1
          AND a.start_date_time >= now()
          AND a.start_date_time < now() + interval '30 days') AS appointments_next_30_days,
      (SELECT COUNT(*)::int FROM sms_history s
        WHERE s.clinic_id = $1
          AND s.created_at >= p.start_ts
          AND s.created_at < p.end_ts) AS sms_period,
      (SELECT COUNT(*)::int FROM sms_history s
        WHERE s.clinic_id = $1
          AND s.created_at >= p.start_ts
          AND s.created_at < p.end_ts
          AND s.status = 'sent') AS sms_sent_period,
      (SELECT COUNT(*)::int FROM messages m
        WHERE m.clinic_id = $1
          AND m.created_at >= p.start_ts
          AND m.created_at < p.end_ts) AS messages_period,
      (SELECT COUNT(*)::int FROM messages m
        WHERE m.clinic_id = $1
          AND m.created_at >= p.start_ts
          AND m.created_at < p.end_ts
          AND lower(m.message_status) NOT IN ('eroare', 'failed', 'esuat', 'anulat', 'respins')) AS messages_sent_period,
      (SELECT COUNT(DISTINCT e.reference_id)::int FROM clinic_usage_events e
        WHERE e.clinic_id = $1
          AND e.channel LIKE 'voice%'
          AND e.reference_id IS NOT NULL
          AND e.status = 'billable'
          AND e.occurred_at >= p.start_ts
          AND e.occurred_at < p.end_ts) AS calls_billed_period,
      (SELECT COUNT(*)::int FROM voice_requests r
        WHERE r.clinic_id = $1
          AND r.created_at >= p.start_ts
          AND r.created_at < p.end_ts) AS voice_requests_period,
      (SELECT COUNT(*)::int FROM appointment_calls c
        WHERE c.clinic_id = $1
          AND c.created_at >= p.start_ts
          AND c.created_at < p.end_ts) AS calls_logged_period,
      (SELECT COALESCE(MAX(t.minute), 0)::float8 FROM (
        SELECT e.channel, e.provider, SUM(e.quantity) AS minute
        FROM clinic_usage_events e
        WHERE e.clinic_id = $1
          AND e.channel LIKE 'voice%'
          AND e.status = 'billable'
          AND e.occurred_at >= p.start_ts
          AND e.occurred_at < p.end_ts
        GROUP BY e.channel, e.provider
      ) t) AS voice_minutes_period,
      (SELECT COUNT(*)::int FROM clinic_settings cs
        WHERE cs.clinic_id = $1 AND COALESCE(cs.sms_provider_name, '') <> '') AS sms_gateway_configured
    FROM perioada p
  )
  SELECT v.*,
         GREATEST(v.calls_billed_period, v.voice_requests_period + v.calls_logged_period) AS calls_period
  FROM valori v;
`;

export const superadminClinicChannelSummaryQuery = `
  SELECT
    channel,
    provider,
    COALESCE(SUM(quantity), 0) AS quantity,
    COALESCE(SUM(amount), 0) AS amount,
    COUNT(*)::int AS events,
    COUNT(*) FILTER (WHERE status = 'billable')::int AS billable_events,
    MIN(currency) AS currency
  FROM clinic_usage_events
  WHERE clinic_id = $1
    AND occurred_at >= ($2::date::timestamp AT TIME ZONE 'Europe/Bucharest')
    AND occurred_at < (($3::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')
  GROUP BY channel, provider
  ORDER BY channel ASC, provider ASC;
`;

export const superadminClinicDailySummaryQuery = `
  SELECT
    day,
    channel,
    COALESCE(CASE WHEN channel LIKE 'voice%' THEN MAX(quantity) ELSE SUM(quantity) END, 0) AS quantity,
    COALESCE(SUM(amount), 0) AS amount
  FROM (
    SELECT
      to_char((occurred_at AT TIME ZONE 'Europe/Bucharest')::date, 'YYYY-MM-DD') AS day,
      channel,
      provider,
      COALESCE(SUM(quantity), 0) AS quantity,
      COALESCE(SUM(amount), 0) AS amount
    FROM clinic_usage_events
    WHERE clinic_id = $1
      AND occurred_at >= ($2::date::timestamp AT TIME ZONE 'Europe/Bucharest')
      AND occurred_at < (($3::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')
    GROUP BY 1, 2, 3
  ) AS pereche
  GROUP BY day, channel
  ORDER BY day ASC, channel ASC;
`;

export const superadminClinicRecentEventsQuery = `
  SELECT
    usage_id,
    channel,
    provider,
    quantity,
    unit,
    unit_cost,
    amount,
    currency,
    status,
    reference_type,
    reference_id,
    occurred_at,
    metadata
  FROM clinic_usage_events
  WHERE clinic_id = $1
    AND occurred_at >= ($2::date::timestamp AT TIME ZONE 'Europe/Bucharest')
    AND occurred_at < (($3::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')
  ORDER BY occurred_at DESC
  LIMIT $4;
`;

export const superadminClinicUsersListQuery = `
  SELECT
    u.user_id,
    u.clinic_id,
    u.email,
    u.user_role_label,
    u.is_active,
    u.doctor_id,
    d.display_name AS doctor_display_name,
    u.created_at,
    u.updated_at
  FROM users u
  LEFT JOIN doctors d
    ON d.doctor_id = u.doctor_id
   AND d.clinic_id = u.clinic_id
  WHERE u.clinic_id = $1
  ORDER BY u.created_at ASC, u.user_id ASC;
`;

/** MED-SAAS-010: medicii clinicii, pentru alegerea contului de medic alocat unui utilizator. */
export const superadminClinicDoctorsListQuery = `
  SELECT
    d.doctor_id,
    d.display_name,
    d.is_active
  FROM doctors d
  WHERE d.clinic_id = $1
  ORDER BY d.display_name ASC, d.doctor_id ASC;
`;

export const superadminCreateClinicQuery = `
  INSERT INTO clinics (display_name, is_active)
  VALUES ($1, TRUE)
  RETURNING clinic_id, display_name, is_active, created_at;
`;

export const superadminCreateClinicSettingsQuery = `
  INSERT INTO clinic_settings (
    clinic_id,
    timezone,
    default_channel_type,
    appointment_reminder_hours_before,
    follow_up_delay_days
  ) VALUES ($1, 'Europe/Bucharest', 'SMS', 24, 7)
  ON CONFLICT (clinic_id) DO NOTHING;
`;

/**
 * MED-SAAS-009: setarile tehnice ale clinicii (fus orar, canal implicit, memento, revenire).
 *
 * Sursa cererii (utilizator, 19.12.2026): „orice setare tehnica se face din Platforma pe clinica
 * respectiva”. In aplicatia clinicii aceste campuri nu mai sunt afisate.
 */
export const superadminClinicTechnicalSettingsQuery = `
  SELECT
    cs.clinic_id,
    cs.timezone,
    cs.default_channel_type,
    cs.appointment_reminder_hours_before,
    cs.follow_up_delay_days,
    cs.updated_at
  FROM clinic_settings cs
  WHERE cs.clinic_id = $1
  LIMIT 1;
`;

/** MED-SAAS-009: salveaza setarile tehnice ale clinicii (creeaza randul daca lipseste). */
export const superadminClinicTechnicalSettingsUpdateQuery = `
  INSERT INTO clinic_settings (
    clinic_id,
    timezone,
    default_channel_type,
    appointment_reminder_hours_before,
    follow_up_delay_days
  ) VALUES ($1, $2, $3, $4, $5)
  ON CONFLICT (clinic_id) DO UPDATE SET
    timezone = EXCLUDED.timezone,
    default_channel_type = EXCLUDED.default_channel_type,
    appointment_reminder_hours_before = EXCLUDED.appointment_reminder_hours_before,
    follow_up_delay_days = EXCLUDED.follow_up_delay_days,
    updated_at = CURRENT_TIMESTAMP
  RETURNING
    clinic_id,
    timezone,
    default_channel_type,
    appointment_reminder_hours_before,
    follow_up_delay_days,
    updated_at;
`;

export const superadminCreateClinicBillingQuery = `
  INSERT INTO clinic_billing_settings (clinic_id, plan_name, monthly_fee, currency, billing_contact_email)
  VALUES ($1, $2, $3, $4, $5)
  ON CONFLICT (clinic_id) DO UPDATE SET
    plan_name = EXCLUDED.plan_name,
    monthly_fee = EXCLUDED.monthly_fee,
    currency = EXCLUDED.currency,
    billing_contact_email = EXCLUDED.billing_contact_email,
    updated_at = now();
`;

export const superadminUpdateClinicQuery = `
  UPDATE clinics
  SET display_name = COALESCE($2, display_name),
      is_active = COALESCE($3, is_active),
      updated_at = CURRENT_TIMESTAMP
  WHERE clinic_id = $1
  RETURNING clinic_id, display_name, is_active, created_at;
`;

export const superadminUpsertBillingQuery = `
  INSERT INTO clinic_billing_settings (
    clinic_id, plan_name, monthly_fee, currency, billing_contact_email, billing_notes, is_billing_active
  ) VALUES ($1, $2, $3, $4, $5, $6, $7)
  ON CONFLICT (clinic_id) DO UPDATE SET
    plan_name = EXCLUDED.plan_name,
    monthly_fee = EXCLUDED.monthly_fee,
    currency = EXCLUDED.currency,
    billing_contact_email = EXCLUDED.billing_contact_email,
    billing_notes = EXCLUDED.billing_notes,
    is_billing_active = EXCLUDED.is_billing_active,
    updated_at = now()
  RETURNING clinic_id, plan_name, monthly_fee, currency, billing_contact_email, billing_notes, is_billing_active;
`;

export const superadminClinicVoiceAgentUpsertQuery = `
  INSERT INTO clinic_voice_agents (
    clinic_id, provider, agent_id, agent_name, phone_number, phone_number_id, is_active, notes, updated_by_user_id
  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
  ON CONFLICT (clinic_id) DO UPDATE SET
    provider = EXCLUDED.provider,
    agent_id = EXCLUDED.agent_id,
    agent_name = EXCLUDED.agent_name,
    phone_number = EXCLUDED.phone_number,
    phone_number_id = EXCLUDED.phone_number_id,
    is_active = EXCLUDED.is_active,
    notes = EXCLUDED.notes,
    updated_by_user_id = EXCLUDED.updated_by_user_id,
    updated_at = now()
  RETURNING clinic_id, provider, agent_id, agent_name, phone_number, phone_number_id, is_active, notes, updated_at;
`;

export const superadminPricingListQuery = `
  SELECT
    p.price_key, p.label, p.channel, p.unit, p.unit_cost, p.currency, p.notes, p.is_active, p.updated_at,
    p.reference_usd, p.reference_source,
    prev.unit_cost AS previous_unit_cost,
    prev.recorded_at AS previous_recorded_at,
    last.recorded_at AS last_change_at
  FROM platform_pricing p
  LEFT JOIN LATERAL (
    SELECT h.unit_cost, h.recorded_at
    FROM platform_pricing_history h
    WHERE h.price_key = p.price_key
    ORDER BY h.recorded_at DESC, h.history_id DESC
    OFFSET 1 LIMIT 1
  ) prev ON true
  LEFT JOIN LATERAL (
    SELECT h.recorded_at
    FROM platform_pricing_history h
    WHERE h.price_key = p.price_key
    ORDER BY h.recorded_at DESC, h.history_id DESC
    LIMIT 1
  ) last ON true
  ORDER BY
    CASE p.channel
      WHEN 'sms' THEN 1
      WHEN 'email' THEN 2
      WHEN 'whatsapp' THEN 3
      WHEN 'voice' THEN 4
      ELSE 5
    END,
    p.price_key ASC;
`;

export const superadminPricingHistoryInsertQuery = `
  INSERT INTO platform_pricing_history (price_key, unit_cost, currency, source)
  SELECT p.price_key, p.unit_cost, p.currency, $2
  FROM platform_pricing p
  WHERE p.price_key = $1
    AND COALESCE((
      SELECT h.unit_cost FROM platform_pricing_history h
      WHERE h.price_key = p.price_key
      ORDER BY h.recorded_at DESC, h.history_id DESC
      LIMIT 1
    ), -1) <> p.unit_cost;
`;

export const superadminPricingHistoryListQuery = `
  SELECT h.price_key, h.unit_cost, h.currency, h.source, h.recorded_at
  FROM platform_pricing_history h
  WHERE ($1::text IS NULL OR h.price_key = $1)
  ORDER BY h.recorded_at DESC, h.history_id DESC
  LIMIT $2;
`;

export const superadminFxRateLatestQuery = `
  SELECT currency, rate, source, recorded_at
  FROM platform_fx_rates
  ORDER BY recorded_at DESC, rate_id DESC
  LIMIT 1;
`;

export const superadminUpdatePricingQuery = `
  UPDATE platform_pricing
  SET unit_cost = $2,
      is_active = COALESCE($3, is_active),
      updated_by = $4,
      reference_usd = COALESCE($5, reference_usd),
      reference_source = COALESCE($6, reference_source),
      updated_at = now()
  WHERE price_key = $1
  RETURNING price_key, unit_cost, currency, is_active, updated_at;
`;

export const superadminOverviewTotalsQuery = `
  SELECT
    (SELECT COUNT(*)::int FROM clinics) AS clinics_total,
    (SELECT COUNT(*)::int FROM clinics WHERE is_active) AS clinics_active,
    (SELECT COUNT(*)::int FROM patients) AS patients_total,
    (SELECT COUNT(*)::int FROM doctors) AS doctors_total,
    (SELECT COUNT(*)::int FROM users) AS users_total,
    (SELECT COUNT(*)::int FROM appointments
      WHERE start_date_time >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
        AND start_date_time < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')) AS appointments_period,
    (SELECT COUNT(*)::int FROM sms_history
      WHERE created_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
        AND created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')) AS sms_period,
    GREATEST(
      (SELECT COUNT(DISTINCT e.reference_id)::int FROM clinic_usage_events e
        WHERE e.channel LIKE 'voice%'
          AND e.reference_id IS NOT NULL
          AND e.status = 'billable'
          AND e.occurred_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
          AND e.occurred_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')),
      (SELECT COUNT(*)::int FROM voice_requests
        WHERE created_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
          AND created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest'))
      + (SELECT COUNT(*)::int FROM appointment_calls
        WHERE created_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
          AND created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest'))
    ) AS calls_period,
    COALESCE((SELECT SUM(amount) FROM clinic_usage_events
      WHERE occurred_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
        AND occurred_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')), 0) AS usage_period,
    COALESCE((SELECT SUM(amount) FROM clinic_usage_events
      WHERE occurred_at >= date_trunc('month', now() AT TIME ZONE 'Europe/Bucharest') AT TIME ZONE 'Europe/Bucharest'), 0) AS usage_month,
    COALESCE((SELECT SUM(monthly_fee) FROM clinic_billing_settings WHERE is_billing_active), 0) AS monthly_recurring_revenue;
`;

export const superadminPlatformChannelSummaryQuery = `
  SELECT
    channel,
    provider,
    COALESCE(SUM(quantity), 0) AS quantity,
    COALESCE(SUM(amount), 0) AS amount,
    COUNT(*)::int AS events
  FROM clinic_usage_events
  WHERE occurred_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
    AND occurred_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')
  GROUP BY channel, provider
  ORDER BY channel ASC, provider ASC;
`;

export const superadminPlatformDailyQuery = `
  SELECT
    day,
    channel,
    COALESCE(CASE WHEN channel LIKE 'voice%' THEN MAX(quantity) ELSE SUM(quantity) END, 0) AS quantity,
    COALESCE(SUM(amount), 0) AS amount,
    COALESCE(SUM(events), 0)::int AS events
  FROM (
    SELECT
      to_char((occurred_at AT TIME ZONE 'Europe/Bucharest')::date, 'YYYY-MM-DD') AS day,
      channel,
      provider,
      COALESCE(SUM(quantity), 0) AS quantity,
      COALESCE(SUM(amount), 0) AS amount,
      COUNT(*)::int AS events
    FROM clinic_usage_events
    WHERE occurred_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
      AND occurred_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')
    GROUP BY 1, 2, 3
  ) AS pereche
  GROUP BY day, channel
  ORDER BY day ASC, channel ASC;
`;

export const superadminClinicInvoicesQuery = `
  SELECT
    ci.invoice_id,
    ci.clinic_id,
    ci.invoice_series,
    ci.invoice_number,
    ci.period_from::text AS period_from,
    ci.period_to::text AS period_to,
    ci.issue_date::text AS issue_date,
    ci.due_date::text AS due_date,
    ci.usage_total,
    ci.monthly_fee,
    ci.net_total,
    ci.vat_rate,
    ci.vat_amount,
    ci.gross_total,
    ci.total,
    ci.currency,
    ci.status,
    ci.paid_at,
    ci.notes,
    ci.e_factura_status,
    ci.generated_by,
    ci.created_at,
    d.recipient AS last_sent_to,
    d.created_at::text AS last_sent_at
  FROM clinic_invoices ci
  LEFT JOIN LATERAL (
    SELECT recipient, created_at
      FROM clinic_invoice_deliveries
     WHERE invoice_id = ci.invoice_id AND channel = 'email' AND status = 'sent'
     ORDER BY created_at DESC
     LIMIT 1
  ) d ON TRUE
  WHERE ci.clinic_id = $1
  ORDER BY ci.period_from DESC, ci.invoice_id DESC;
`;

/**
 * MED-BILL-020: facturile emise pe toate clinicile (pagina de platforma „Facturi”).
 * `$1` = clinica (NULL = toate), `$2` = status (NULL = toate), `$3` = cautare pe nume clinica / numar factura.
 */
export const superadminPlatformInvoicesQuery = `
  SELECT
    ci.invoice_id,
    ci.clinic_id,
    c.display_name AS clinic_name,
    ci.invoice_series,
    ci.invoice_number,
    ci.period_from::text AS period_from,
    ci.period_to::text AS period_to,
    ci.issue_date::text AS issue_date,
    ci.due_date::text AS due_date,
    ci.usage_total,
    ci.monthly_fee,
    ci.net_total,
    ci.vat_rate,
    ci.vat_amount,
    ci.gross_total,
    ci.total,
    ci.currency,
    ci.status,
    ci.paid_at,
    ci.notes,
    ci.e_factura_status,
    ci.generated_by,
    ci.created_at
  FROM clinic_invoices ci
  INNER JOIN clinics c ON c.clinic_id = ci.clinic_id
  WHERE ($1::bigint IS NULL OR ci.clinic_id = $1::bigint)
    AND ($2::varchar IS NULL OR ci.status = $2::varchar)
    AND (
      $3::text IS NULL
      OR c.display_name ILIKE '%' || $3::text || '%'
      OR ci.invoice_number ILIKE '%' || $3::text || '%'
    )
  ORDER BY ci.issue_date DESC, ci.invoice_id DESC
  LIMIT 500;
`;

export const superadminClinicInvoiceSummaryQuery = `
  SELECT
    COALESCE(SUM(CASE WHEN status = 'issued' THEN total ELSE 0 END), 0) AS outstanding,
    COALESCE(SUM(CASE WHEN status = 'paid' THEN total ELSE 0 END), 0) AS paid_total,
    COUNT(*) FILTER (WHERE status = 'issued')::int AS outstanding_count,
    COUNT(*) FILTER (WHERE status = 'issued' AND due_date IS NOT NULL AND due_date < CURRENT_DATE)::int AS overdue_count,
    COUNT(*)::int AS invoices_total
  FROM clinic_invoices
  WHERE clinic_id = $1;
`;

export const superadminPlatformInvoiceSummaryQuery = `
  SELECT
    COALESCE(SUM(CASE WHEN status = 'issued' THEN total ELSE 0 END), 0) AS outstanding,
    COALESCE(SUM(CASE WHEN status = 'paid' THEN total ELSE 0 END), 0) AS paid_total,
    COUNT(*) FILTER (WHERE status = 'issued')::int AS outstanding_count,
    COUNT(*) FILTER (WHERE status = 'issued' AND due_date IS NOT NULL AND due_date < CURRENT_DATE)::int AS overdue_count
  FROM clinic_invoices;
`;

export const superadminInsertInvoiceQuery = `
  INSERT INTO clinic_invoices (
    clinic_id, invoice_series, invoice_number, period_from, period_to, issue_date, due_date,
    usage_total, monthly_fee, net_total, vat_rate, vat_amount, gross_total, total, currency,
    status, notes, payment_terms_days, seller_snapshot, buyer_snapshot, generated_by
  ) VALUES ($1, $2, $3, $4::date, $5::date, $6::date, $7::date,
            $8, $9, $10, $11, $12, $13, $14, $15,
            'issued', $16, $17, $18::jsonb, $19::jsonb, $20)
  RETURNING invoice_id;
`;

export const superadminInvoiceNextNumberQuery = `
  SELECT COALESCE(MAX(NULLIF(regexp_replace(invoice_number, '^.*-', ''), '')::bigint), 0)::int + 1 AS next_number
  FROM clinic_invoices
  WHERE invoice_series = $1 AND invoice_number LIKE $2;
`;

export const superadminInvoiceLinesInsertQuery = `
  INSERT INTO clinic_invoice_lines (
    invoice_id, line_no, line_kind, description, unit, quantity, unit_price,
    net_amount, vat_rate, vat_amount, gross_amount, metadata
  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
  RETURNING line_id;
`;

export const superadminInvoiceLinesQuery = `
  SELECT line_id, invoice_id, line_no, line_kind, description, unit, quantity, unit_price,
         net_amount, vat_rate, vat_amount, gross_amount, metadata
  FROM clinic_invoice_lines
  WHERE invoice_id = $1
  ORDER BY line_no ASC;
`;

/**
 * Acoperire facturare: pentru fiecare clinica, consumul din perioada vs ce s-a facturat.
 * Un consum facturabil fara factura emisa pe acea perioada apare ca diferenta.
 */
/** Datele legale ale clinicii, pentru antetul facturii (snapshot la emitere). */
export const superadminClinicBuyerQuery = `
  SELECT clinic_id, display_name, legal_name, address, phone, email,
         registration_number, is_vat_payer, vat_rate
  FROM clinics
  WHERE clinic_id = $1
  LIMIT 1;
`;

export const superadminInvoiceCoverageQuery = `
  WITH consum AS (
    SELECT clinic_id,
           COALESCE(SUM(amount) FILTER (WHERE status = 'billable'), 0) AS usage_amount,
           COUNT(*) FILTER (WHERE status = 'billable')::int AS usage_events
    FROM clinic_usage_events
    WHERE occurred_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
      AND occurred_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')
    GROUP BY clinic_id
  ),
  facturat AS (
    SELECT clinic_id,
           COALESCE(SUM(net_total), 0) AS invoiced_net,
           COUNT(*)::int AS invoices
    FROM clinic_invoices
    WHERE period_from = $1::date AND period_to = $2::date AND status <> 'cancelled'
    GROUP BY clinic_id
  )
  SELECT c.clinic_id,
         c.display_name,
         c.created_at::text AS created_at,
         COALESCE(b.plan_id, 0) AS plan_id,
         COALESCE(b.plan_name, '') AS plan_name,
         COALESCE(b.monthly_fee, 0) AS monthly_fee,
         COALESCE(b.is_billing_active, TRUE) AS is_billing_active,
         b.billing_start_date::text AS billing_start_date,
         COALESCE(consum.usage_amount, 0) AS usage_amount,
         COALESCE(consum.usage_events, 0) AS usage_events,
         COALESCE(facturat.invoiced_net, 0) AS invoiced_net,
         COALESCE(facturat.invoices, 0) AS invoices
  FROM clinics c
  LEFT JOIN clinic_billing_settings b ON b.clinic_id = c.clinic_id
  LEFT JOIN consum ON consum.clinic_id = c.clinic_id
  LEFT JOIN facturat ON facturat.clinic_id = c.clinic_id
  -- MED-BILL-020: acoperirea se poate cere pentru o singura clinica (fisa clinicii) sau pentru toate.
  WHERE ($3::bigint IS NULL OR c.clinic_id = $3::bigint)
  ORDER BY c.display_name ASC;
`;

export const superadminSetInvoiceNumberQuery = `
  UPDATE clinic_invoices
  SET invoice_number = $2, updated_at = now()
  WHERE invoice_id = $1
  RETURNING invoice_id, invoice_number;
`;

export const superadminUpdateInvoiceStatusQuery = `
  UPDATE clinic_invoices
  SET status = $3::varchar,
      paid_at = CASE WHEN $3::varchar = 'paid' THEN now() ELSE NULL END,
      updated_at = now()
  WHERE invoice_id = $1 AND clinic_id = $2
  RETURNING invoice_id, clinic_id, invoice_number, period_from::text AS period_from,
            period_to::text AS period_to, issue_date::text AS issue_date, due_date::text AS due_date,
            usage_total, monthly_fee, total, currency, status, paid_at, notes, created_at;
`;

export const superadminPlansListQuery = `
  SELECT
    plan_id, plan_name, monthly_fee, currency,
    included_sms_segments, included_whatsapp_messages, included_voice_minutes, included_email_messages,
    overage_sms_segment_price, overage_voice_minute_price, overage_email_price, overage_whatsapp_price,
    includes_voice_agent, description, is_active, created_at, updated_at
  FROM platform_plans
  ORDER BY plan_id ASC;
`;

export const superadminPlanInsertQuery = `
  INSERT INTO platform_plans (
    plan_name, monthly_fee, currency, included_sms_segments, included_whatsapp_messages,
    included_voice_minutes, included_email_messages, includes_voice_agent, description, is_active,
    overage_sms_segment_price, overage_voice_minute_price, overage_email_price, overage_whatsapp_price
  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
  RETURNING plan_id;
`;

export const superadminPlanUpdateQuery = `
  UPDATE platform_plans
  SET plan_name = $2,
      monthly_fee = $3,
      currency = $4,
      included_sms_segments = $5,
      included_whatsapp_messages = $6,
      included_voice_minutes = $7,
      included_email_messages = $8,
      includes_voice_agent = $9,
      description = $10,
      is_active = $11,
      overage_sms_segment_price = $12,
      overage_voice_minute_price = $13,
      overage_email_price = $14,
      overage_whatsapp_price = $15,
      updated_at = now()
  WHERE plan_id = $1
  RETURNING plan_id;
`;

export const superadminClinicServicesListQuery = `
  SELECT
    c.clinic_id,
    c.display_name,
    c.is_active,
    COALESCE(b.plan_id, 0) AS plan_id,
    COALESCE(b.plan_name, '') AS plan_name,
    COALESCE(b.monthly_fee, 0) AS monthly_fee,
    COALESCE(b.currency, 'RON') AS currency
  FROM clinics c
  LEFT JOIN clinic_billing_settings b ON b.clinic_id = c.clinic_id
  ORDER BY c.display_name ASC;
`;

export const superadminServiceAssignmentsQuery = `
  SELECT clinic_id, service_key, is_enabled
  FROM clinic_service_assignments;
`;

export const superadminUpsertServiceAssignmentQuery = `
  INSERT INTO clinic_service_assignments (clinic_id, service_key, is_enabled, updated_at)
  VALUES ($1, $2, $3, now())
  ON CONFLICT (clinic_id, service_key)
  DO UPDATE SET is_enabled = EXCLUDED.is_enabled, updated_at = now();
`;

export const superadminAssignPlanQuery = `
  UPDATE clinic_billing_settings b
  SET plan_id = NULLIF($2::bigint, 0),
      plan_name = COALESCE((SELECT plan_name FROM platform_plans WHERE plan_id = NULLIF($2::bigint, 0)), b.plan_name),
      monthly_fee = COALESCE((SELECT monthly_fee FROM platform_plans WHERE plan_id = NULLIF($2::bigint, 0)), b.monthly_fee),
      currency = COALESCE((SELECT currency FROM platform_plans WHERE plan_id = NULLIF($2::bigint, 0)), b.currency),
      billing_start_date = COALESCE(b.billing_start_date, CURRENT_DATE),
      updated_at = now()
  WHERE b.clinic_id = $1
  RETURNING clinic_id, plan_id, plan_name, monthly_fee, currency;
`;

export const superadminClinicMonthUsageQuery = `
  SELECT
    clinic_id,
    COALESCE(SUM(CASE WHEN channel = 'sms' AND status = 'billable' THEN quantity ELSE 0 END), 0) AS sms_used,
    COALESCE(SUM(CASE WHEN channel = 'whatsapp' AND status = 'billable' THEN quantity ELSE 0 END), 0) AS whatsapp_used,
    COALESCE(SUM(CASE WHEN channel LIKE 'voice%' AND provider = 'elevenlabs' THEN quantity ELSE 0 END), 0) AS voice_minutes_used,
    COALESCE(SUM(CASE WHEN channel = 'email' THEN quantity ELSE 0 END), 0) AS email_used
  FROM clinic_usage_events
  WHERE occurred_at >= date_trunc('month', now() AT TIME ZONE 'Europe/Bucharest') AT TIME ZONE 'Europe/Bucharest'
  GROUP BY clinic_id;
`;

/** MED-BILL-008: consumul de add-on-uri pe o perioada (unitati reale, per clinica). */
export const superadminClinicAddonUsageQuery = `
  SELECT clinic_id,
         SUM(sms_units)::int AS reminder_sms_units,
         SUM(voice_units)::int AS reminder_voice_units
  FROM (
    SELECT s.clinic_id,
           COUNT(DISTINCT COALESCE(s.appointment_id::text, s.id::text)) AS sms_units,
           0 AS voice_units
    FROM sms_history s
    WHERE s.appointment_id IS NOT NULL
      AND lower(COALESCE(s.template_key, '')) IN (${REMINDER_SMS_KEY_SQL_LIST})
      -- MED-BILL-017: se factureaza doar mesajele livrate; un SMS cazut nu este serviciu prestat
      AND s.status = 'sent'
      AND s.created_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
      AND s.created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')
    GROUP BY s.clinic_id
    UNION ALL
    SELECT c.clinic_id, 0, COUNT(*)
    FROM appointment_calls c
    WHERE c.created_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Bucharest')
      AND c.created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')
      -- MED-BILL-017: un apel care nu s-a efectuat (eroare furnizor, timeout) nu se factureaza
      AND (c.status = 'completed' OR COALESCE(c.duration_seconds, 0) > 0)
    GROUP BY c.clinic_id
  ) AS unis
  GROUP BY clinic_id;
`;

export const superadminPlanAddonsListQuery = `
  SELECT addon_id, plan_id, service_key, unit_label, included_units, unit_price, notes, is_active, updated_at
  FROM platform_plan_addons
  ORDER BY plan_id ASC, service_key ASC;
`;

export const superadminPlanAddonUpsertQuery = `
  INSERT INTO platform_plan_addons (plan_id, service_key, unit_label, included_units, unit_price, notes, is_active)
  VALUES ($1, $2, $3, $4, $5, $6, $7)
  ON CONFLICT (plan_id, service_key) DO UPDATE SET
    unit_label = EXCLUDED.unit_label,
    included_units = EXCLUDED.included_units,
    unit_price = EXCLUDED.unit_price,
    notes = EXCLUDED.notes,
    is_active = EXCLUDED.is_active,
    updated_at = now()
  RETURNING addon_id;
`;

/**
 * MED-SAAS-003: verificare ieftina ca clinica exista (fara raportul complet).
 */
export const superadminClinicExistsQuery = `
  SELECT clinic_id
  FROM clinics
  WHERE clinic_id = $1
  LIMIT 1;
`;

/**
 * MED-SAAS-004: override-ul unei clinici peste gateway-ul SMS al platformei.
 *
 * Expeditorul, calea linkurilor de pacient si SABLOANELE SMS (MED-TPL-001) se editeaza per clinica
 * din platforma; credentialele proprii (daca exista) pot fi sterse cu `clearClinicSmsCredentialsQuery`.
 */
export const superadminClinicSmsOverrideUpdateQuery = `
  UPDATE clinic_settings
  SET
    sms_sender_name = $2,
    sms_patient_action_base_path = $3,
    sms_template_confirmation = $4,
    sms_template_reminder = $5,
    sms_template_reschedule = $6,
    sms_template_cancel = $7,
    sms_template_follow_up = $8,
    updated_at = CURRENT_TIMESTAMP
  WHERE clinic_id = $1
  RETURNING clinic_id, sms_sender_name, sms_patient_action_base_path, updated_at;
`;

/**
 * MED-TPL-001: sabloanele SMS ale clinicii, SURSA UNICA fiind `clinic_settings`.
 * Aceleasi valori le citeste si worker-ul de SMS cand trimite catre pacient.
 */
export const superadminClinicSmsTemplatesQuery = `
  SELECT
    sms_template_confirmation,
    sms_template_reminder,
    sms_template_reschedule,
    sms_template_cancel,
    sms_template_follow_up
  FROM clinic_settings
  WHERE clinic_id = $1
  LIMIT 1;
`;

export const superadminClinicSmsCredentialsClearQuery = `
  UPDATE clinic_settings
  SET
    sms_provider_name = NULL,
    sms_username = NULL,
    sms_password = NULL,
    sms_token = NULL,
    updated_at = CURRENT_TIMESTAMP
  WHERE clinic_id = $1
  RETURNING clinic_id, updated_at;
`;

/** MED-SAAS-003: SMS-ul de test trimis din platforma intra in istoricul clinicii. */
export const superadminClinicSmsHistoryInsertQuery = `
  INSERT INTO sms_history (
    clinic_id,
    patient_id,
    appointment_id,
    phone_number,
    message,
    template_key,
    status,
    provider_response
  ) VALUES ($1, NULL, NULL, $2, $3, $4, $5, $6)
  RETURNING id, clinic_id, phone_number, message, template_key, status, provider_response, created_at;
`;
