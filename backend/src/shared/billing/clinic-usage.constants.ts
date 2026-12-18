/**
 * MED-SAAS-001: constantele pentru contorizarea consumului pe clinica.
 *
 * Fiecare eveniment de consum este evaluat cu tariful unitar din `platform_pricing`
 * (editabil de superadmin), astfel incat raportul financiar sa reflecte costurile reale.
 */
export const USAGE_CHANNELS = ["sms", "email", "whatsapp", "voice_outbound", "voice_inbound"] as const;

export type UsageChannel = (typeof USAGE_CHANNELS)[number];

export const USAGE_UNITS = ["segment", "message", "minute"] as const;

export type UsageUnit = (typeof USAGE_UNITS)[number];

export const USAGE_STATUSES = ["billable", "failed", "unmetered"] as const;

export type UsageStatus = (typeof USAGE_STATUSES)[number];

/** Cheile de tarifare cunoscute de platforma. */
export const PRICE_KEYS = {
  smsSegment: "sms_segment",
  emailMessage: "email_message",
  whatsappMessage: "whatsapp_message",
  voiceElevenLabsMinute: "voice_elevenlabs_minute",
  voiceTelnyxOutboundMinute: "voice_telnyx_outbound_minute",
  voiceTelnyxInboundMinute: "voice_telnyx_inbound_minute",
} as const;

export type PriceKey = (typeof PRICE_KEYS)[keyof typeof PRICE_KEYS];

export const USAGE_CHANNEL_LABELS: Record<UsageChannel, string> = {
  sms: "SMS",
  email: "Email",
  whatsapp: "WhatsApp",
  voice_outbound: "Apeluri in iesire",
  voice_inbound: "Apeluri primite",
};

/**
 * MED-SAAS-004: reevaluarea evenimentelor inregistrate inainte ca tarifele sa fie
 * completate (unit_cost 0 => cost 0). Se aplica DOAR pe randurile nepretuite; cele
 * care au deja un tarif pastreaza valoarea din momentul inregistrarii (snapshot
 * contabil corect).
 */
export const REPRICE_UNPRICED_EVENTS_QUERY = `
  UPDATE clinic_usage_events AS e
     SET unit_cost = p.unit_cost,
         amount = ROUND((e.quantity * p.unit_cost)::numeric, 4),
         currency = p.currency
    FROM platform_pricing AS p
   WHERE p.is_active
     AND p.unit_cost > 0
     AND COALESCE(e.unit_cost, 0) = 0
     AND e.status = 'billable'
     AND p.price_key = CASE
           WHEN e.channel = 'sms' THEN 'sms_segment'
           WHEN e.channel = 'whatsapp' THEN 'whatsapp_message'
           WHEN e.channel = 'email' THEN 'email_message'
           WHEN e.channel IN ('voice_inbound', 'voice_outbound', 'voice_agent') AND e.provider = 'telnyx' THEN
             CASE WHEN e.channel = 'voice_inbound' THEN 'voice_telnyx_inbound_minute' ELSE 'voice_telnyx_outbound_minute' END
           WHEN e.channel IN ('voice_inbound', 'voice_outbound', 'voice_agent') AND e.provider = 'elevenlabs' THEN
             'voice_elevenlabs_minute'
           ELSE NULL
         END;
`;

/** Prefix GSM-7 (fara caracterele de extensie, care ocupa 2 pozitii). */
const GSM7_CHARACTERS = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà".split(""),
);

const GSM7_EXTENSION_CHARACTERS = new Set(["^", "{", "}", "\\", "[", "~", "]", "|", "€"].map(String));

/**
 * Numarul de segmente facturabile: 160 caractere in alfabetul GSM-7 (153 daca mesajul
 * este concatenat) sau 70 caractere UCS-2 (67 la concatenare), conform standardului.
 */
export const countSmsSegments = (message: string): number => {
  const text = message ?? "";

  if (text === "") {
    return 0;
  }

  let isGsm7 = true;
  let gsmLength = 0;

  for (const character of text) {
    if (GSM7_EXTENSION_CHARACTERS.has(character)) {
      gsmLength += 2;
      continue;
    }

    if (!GSM7_CHARACTERS.has(character)) {
      isGsm7 = false;
      break;
    }

    gsmLength += 1;
  }

  if (isGsm7) {
    if (gsmLength <= 160) {
      return 1;
    }

    return Math.ceil(gsmLength / 153);
  }

  const ucsLength = text.length;

  if (ucsLength <= 70) {
    return 1;
  }

  return Math.ceil(ucsLength / 67);
};

/** Minute facturabile, rotunjite in sus la 6 secunde (modul de tarifare al furnizorilor vocali). */
export const toBillableMinutes = (durationSeconds: number): number => {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return 0;
  }

  return Math.ceil(durationSeconds / 6) / 10;
};
