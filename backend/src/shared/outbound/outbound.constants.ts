/**
 * MED-SAAS-008: serviciile de OUTBOUND (pe care le initiem noi catre pacient) se pot opri
 * per clinica, din platforma. Ele nu sunt canale de baza (sms/whatsapp/voice_agent/email), ci
 * se factureaza pe unitate, ca add-on-uri.
 */
export const OUTBOUND_ADDON_KEYS = ["reminder_sms", "reminder_voice", "reminder_voice_auto"] as const;

export type OutboundAddonKey = (typeof OUTBOUND_ADDON_KEYS)[number];

/**
 * Tipurile de SMS care apartin add-on-ului `reminder_sms` (confirmare + memento).
 *
 * Aceeasi lista se foloseste si la facturare (`superadminClinicAddonUsageQuery`), ca regula
 * „ce se factureaza" sa fie exact „ce se poate opri per clinica". Daca se adauga un tip nou de
 * reminder, se adauga intr-un singur loc.
 */
export const REMINDER_SMS_TEMPLATE_KEYS = [
  "confirmation",
  "confirmation_voice",
  "appointment_24h",
  "reminder",
  "confirmare",
  "memento",
  "follow_up",
  "follow-up",
  // MED-SMS-FLOW-003: notificarile de mutare/anulare sunt tot SMS-uri de iesire initiate de platforma,
  // deci se opresc cu acelasi add-on si intra in acelasi calcul de consum.
  "reschedule",
  "cancel",
] as const;
