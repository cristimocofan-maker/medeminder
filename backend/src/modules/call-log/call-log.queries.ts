/**
 * MED-CALLS-LOG-003: agenții vocali ai clinicii (provider ElevenLabs) + numărul de telefon al
 * clinicii — ca să știm ce conversații din ElevenLabs sunt ale clinicii.
 */
export const clinicVoiceAgentsQuery = `
  SELECT
    cva.agent_id,
    cva.phone_number
  FROM clinic_voice_agents cva
  WHERE cva.clinic_id = $1
    AND cva.provider = 'elevenlabs'
    AND cva.is_active = true;
`;

/**
 * MED-CALLS-LOG-001: jurnalul apelurilor clinicii, dintr-un singur loc.
 *
 * Sursa 1: apelurile primite de agentul vocal (`voice_requests`).
 * Sursa 2: apelurile facute de noi catre pacienti (`appointment_calls`).
 * Flagurile (programare facuta / SMS reminder / callback cerut) vin calculate in SQL.
 */
export const callLogQuery = `
  SELECT
    intrare.kind,
    intrare.created_at,
    intrare.phone,
    intrare.name,
    intrare.status,
    intrare.appointment_id,
    intrare.notes,
    intrare.agent_action,
    EXISTS (
      SELECT 1 FROM sms_history s
       WHERE s.clinic_id = $1
         AND s.phone_number = intrare.phone
         AND s.template_key IS NOT NULL
         AND s.created_at >= intrare.created_at
    ) AS has_sms,
    EXISTS (
      SELECT 1 FROM sms_history s
       WHERE s.clinic_id = $1
         AND s.phone_number = intrare.phone
         AND s.template_key = 'reminder'
         AND s.created_at >= intrare.created_at
    ) AS has_reminder
  FROM (
    SELECT
      'inbound'::text AS kind,
      vr.created_at,
      vr.caller_phone AS phone,
      vr.caller_name AS name,
      vr.status,
      vr.appointment_id,
      vr.notes,
      NULL::text AS agent_action
    FROM voice_requests vr
    WHERE vr.clinic_id = $1
    UNION ALL
    SELECT
      'outbound'::text,
      ac.created_at,
      ac.phone_number,
      p.display_name,
      ac.status,
      ac.appointment_id,
      ac.last_error,
      ac.agent_action
    FROM appointment_calls ac
    LEFT JOIN patients p ON p.patient_id = ac.patient_id
    WHERE ac.clinic_id = $1
  ) AS intrare
  ORDER BY intrare.created_at DESC
  LIMIT $2
`;
