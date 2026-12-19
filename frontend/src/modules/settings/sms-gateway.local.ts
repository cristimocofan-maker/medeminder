import { useMemo } from "react";
import type {
  SmsAutomationKey,
  SmsAutomationRule,
  SmsDeliveryStatus,
  SmsGatewayState,
  SmsGatewayTestResult,
  SmsHistoryItem,
  SmsMessageContext,
  SmsTemplateDefinition,
  SmsTemplateKey,
  SmsTemplateVariableDefinition,
} from "./sms-gateway.types";
// MED-TZ-003: ora României peste tot.
import { roStartOfDay } from "../../shared/time/ro-time";

export const SMS_TEMPLATE_DEFINITIONS: SmsTemplateDefinition[] = [
  {
    key: "confirmation",
    label: "Confirmare programare",
    description: "Mesajul trimis imediat după creare sau pentru confirmare manuală.",
  },
  {
    key: "reminder",
    label: "Reamintire programare",
    description:
      "Memento-ul de cu o zi inainte. Se foloseste daca incape intr-un singur SMS; altfel platforma trimite textul scurt automat.",
  },
  {
    key: "reschedule",
    label: "Reprogramare",
    description: "Pregatit pentru notificarea automata la reprogramare (nu se trimite inca automat).",
  },
  {
    key: "cancel",
    label: "Anulare",
    description: "Pregatit pentru notificarea automata la anulare (nu se trimite inca automat).",
  },
  {
    key: "follow-up",
    label: "Follow-up după consultație",
    description:
      "Mesajul pentru controlul recomandat. Se foloseste daca incape intr-un singur SMS; altfel platforma trimite textul scurt.",
  },
];

export const SMS_TEMPLATE_VARIABLES: SmsTemplateVariableDefinition[] = [
  { token: "{patient_name}", label: "Pacient" },
  { token: "{patient_first_name}", label: "Prenume pacient" },
  { token: "{doctor_name}", label: "Medic" },
  { token: "{specialization}", label: "Specializare" },
  { token: "{appointment_date}", label: "Data" },
  { token: "{appointment_date_short}", label: "Data scurtă (zz.ll)" },
  { token: "{appointment_time}", label: "Ora" },
  { token: "{appointment_date_time}", label: "Data și ora" },
  { token: "{relative_day}", label: "Ziua relativă (azi/mâine)" },
  { token: "{clinic_name}", label: "Clinică" },
  { token: "{location_name}", label: "Locație" },
  { token: "{location_address}", label: "Adresa locației" },
  { token: "{location_city}", label: "Oraș" },
  { token: "{confirmation_link}", label: "Link confirmare" },
  { token: "{reschedule_link}", label: "Link reprogramare" },
  { token: "{cancel_link}", label: "Link anulare" },
];

export const DEFAULT_SMS_TEMPLATES: Record<SmsTemplateKey, string> = {
  confirmation:
    "Bună ziua {patient_name}, aveți programare la {doctor_name} ({specialization}) în {appointment_date} la ora {appointment_time}. Confirmați: {confirmation_link}",
  reminder:
    "Bună ziua {patient_name}, mâine {appointment_date} ora {appointment_time}, programare la dr. {doctor_name}. {location_address}, {location_city}. Confirmați: {confirmation_link}",
  reschedule:
    "Bună ziua {patient_name}, programarea la {doctor_name} ({specialization}) a fost reprogramată pentru {appointment_date}, ora {appointment_time}. Detalii: {reschedule_link}",
  cancel:
    "Bună ziua {patient_name}, programarea programată pentru {appointment_date}, ora {appointment_time}, a fost anulată. Dacă doriți o nouă programare: {reschedule_link}",
  "follow-up":
    "Bună ziua {patient_name}, vă reamintim controlul recomandat de {doctor_name} pe {appointment_date}. Vă așteptăm.",
};

export const getPersistedSmsTemplates = (
  value:
    | {
        sms_template_confirmation?: string | null;
        sms_template_reminder?: string | null;
        sms_template_reschedule?: string | null;
        sms_template_cancel?: string | null;
        sms_template_follow_up?: string | null;
      }
    | null
    | undefined,
): Record<SmsTemplateKey, string> => ({
  confirmation: value?.sms_template_confirmation?.trim()
    ? value.sms_template_confirmation
    : DEFAULT_SMS_TEMPLATES.confirmation,
  reminder: value?.sms_template_reminder?.trim() ? value.sms_template_reminder : DEFAULT_SMS_TEMPLATES.reminder,
  reschedule: value?.sms_template_reschedule?.trim() ? value.sms_template_reschedule : DEFAULT_SMS_TEMPLATES.reschedule,
  cancel: value?.sms_template_cancel?.trim() ? value.sms_template_cancel : DEFAULT_SMS_TEMPLATES.cancel,
  "follow-up": value?.sms_template_follow_up?.trim()
    ? value.sms_template_follow_up
    : DEFAULT_SMS_TEMPLATES["follow-up"],
});

const DEFAULT_AUTOMATIONS: Record<SmsAutomationKey, SmsAutomationRule> = {
  "appointment-created": {
    key: "appointment-created",
    label: "Trimite confirmare imediat după creare programare",
    description: "Folosește mesajul de confirmare imediat ce programarea este salvată.",
    enabled: true,
    template_key: "confirmation",
    use_primary_gateway: true,
  },
  "reminder-24h": {
    key: "reminder-24h",
    label: "Trimite reminder cu 24h înainte",
    description: "Pregătit pentru scheduler-ul backend ulterior.",
    enabled: true,
    template_key: "reminder",
    use_primary_gateway: true,
  },
  "reminder-2h": {
    key: "reminder-2h",
    label: "Trimite reminder cu 2h înainte",
    description: "Pregătit pentru confirmări de ultim moment.",
    enabled: false,
    template_key: "reminder",
    use_primary_gateway: true,
  },
  reschedule: {
    key: "reschedule",
    label: "Trimite SMS la reprogramare",
    description: "Folosește un template dedicat când slotul se schimbă.",
    enabled: true,
    template_key: "reschedule",
    use_primary_gateway: true,
  },
  cancel: {
    key: "cancel",
    label: "Trimite SMS la anulare",
    description: "Trimite mesajul de anulare cu pașii următori.",
    enabled: true,
    template_key: "cancel",
    use_primary_gateway: true,
  },
  "follow-up": {
    key: "follow-up",
    label: "Trimite follow-up după consultație",
    description: "Folosește mesajul post-consultație după fluxul medical.",
    enabled: false,
    template_key: "follow-up",
    use_primary_gateway: true,
  },
};

const DEFAULT_STATE: SmsGatewayState = {
  connection: {
    provider_name: "",
    sender_name: "",
    token: "",
    username: "",
    password: "",
    sms_test_number: null,
    sms_test_message: null,
    is_primary_gateway: true,
    patient_action_base_path: "/pacient/sms",
    last_checked_at: null,
  },
  templates: DEFAULT_SMS_TEMPLATES,
  automations: DEFAULT_AUTOMATIONS,
  history: [],
  last_test_result: null,
};

const normalizeTemplateKey = (value: unknown): SmsTemplateKey => {
  if (
    value === "confirmation" ||
    value === "reminder" ||
    value === "reschedule" ||
    value === "cancel" ||
    value === "follow-up"
  ) {
    return value;
  }

  return "confirmation";
};

const normalizeAutomationKey = (value: unknown): SmsAutomationKey => {
  if (
    value === "appointment-created" ||
    value === "reminder-24h" ||
    value === "reminder-2h" ||
    value === "reschedule" ||
    value === "cancel" ||
    value === "follow-up"
  ) {
    return value;
  }

  return "appointment-created";
};

const normalizeStatus = (value: unknown): SmsDeliveryStatus => {
  if (value === "sent" || value === "failed" || value === "pending") {
    return value;
  }

  return "pending";
};

const resolveActionBaseUrl = (basePath: string): string => {
  const trimmedBasePath = basePath.trim().replace(/\/+$/, "");

  if (/^https?:\/\//i.test(trimmedBasePath)) {
    return trimmedBasePath;
  }

  if (typeof window !== "undefined") {
    const normalizedPath = trimmedBasePath.startsWith("/") ? trimmedBasePath : `/${trimmedBasePath}`;

    return `${window.location.origin}${normalizedPath}`;
  }

  return trimmedBasePath.startsWith("/") ? trimmedBasePath : `/${trimmedBasePath}`;
};

const buildActionLink = (
  basePath: string,
  action: "confirm" | "reschedule" | "cancel",
  appointmentId: number | null | undefined,
): string | null => {
  if (appointmentId === null || appointmentId === undefined || appointmentId <= 0) {
    return null;
  }

  return `${resolveActionBaseUrl(basePath)}/${action}/${appointmentId}`;
};

const normalizeHistoryItem = (value: Partial<SmsHistoryItem> | undefined): SmsHistoryItem | null => {
  if (value === undefined || typeof value.patient_id !== "number" || value.patient_id <= 0) {
    return null;
  }

  return {
    id: typeof value.id === "string" && value.id.trim() !== "" ? value.id : `${value.patient_id}-${Date.now()}`,
    patient_id: value.patient_id,
    type: normalizeTemplateKey(value.type),
    phone_number: typeof value.phone_number === "string" ? value.phone_number : "",
    message: typeof value.message === "string" ? value.message : "",
    sent_at: typeof value.sent_at === "string" && value.sent_at !== "" ? value.sent_at : new Date().toISOString(),
    status: normalizeStatus(value.status),
    provider_response: typeof value.provider_response === "string" ? value.provider_response : null,
  };
};

const normalizeState = (value: Partial<SmsGatewayState> | null | undefined): SmsGatewayState => {
  const templates = SMS_TEMPLATE_DEFINITIONS.reduce<Record<SmsTemplateKey, string>>(
    (accumulator, template) => {
      accumulator[template.key] =
        typeof value?.templates?.[template.key] === "string" && value.templates[template.key].trim() !== ""
          ? value.templates[template.key]
          : DEFAULT_SMS_TEMPLATES[template.key];

      return accumulator;
    },
    { ...DEFAULT_SMS_TEMPLATES },
  );

  const automations = (Object.keys(DEFAULT_AUTOMATIONS) as SmsAutomationKey[]).reduce<
    Record<SmsAutomationKey, SmsAutomationRule>
  >(
    (accumulator, automationKey) => {
      const candidate = value?.automations?.[automationKey];

      accumulator[automationKey] = {
        ...DEFAULT_AUTOMATIONS[automationKey],
        enabled:
          typeof candidate?.enabled === "boolean" ? candidate.enabled : DEFAULT_AUTOMATIONS[automationKey].enabled,
        template_key: normalizeTemplateKey(candidate?.template_key),
        use_primary_gateway:
          typeof candidate?.use_primary_gateway === "boolean"
            ? candidate.use_primary_gateway
            : DEFAULT_AUTOMATIONS[automationKey].use_primary_gateway,
        key: normalizeAutomationKey(candidate?.key ?? automationKey),
      };

      return accumulator;
    },
    { ...DEFAULT_AUTOMATIONS },
  );

  return {
    connection: {
      provider_name:
        typeof value?.connection?.provider_name === "string"
          ? value.connection.provider_name
          : DEFAULT_STATE.connection.provider_name,
      sender_name:
        typeof value?.connection?.sender_name === "string"
          ? value.connection.sender_name
          : DEFAULT_STATE.connection.sender_name,
      token: typeof value?.connection?.token === "string" ? value.connection.token : DEFAULT_STATE.connection.token,
      username:
        typeof value?.connection?.username === "string" ? value.connection.username : DEFAULT_STATE.connection.username,
      password:
        typeof value?.connection?.password === "string" ? value.connection.password : DEFAULT_STATE.connection.password,
      sms_test_number:
        typeof value?.connection?.sms_test_number === "string"
          ? value.connection.sms_test_number
          : DEFAULT_STATE.connection.sms_test_number,
      sms_test_message:
        typeof value?.connection?.sms_test_message === "string"
          ? value.connection.sms_test_message
          : DEFAULT_STATE.connection.sms_test_message,
      is_primary_gateway:
        typeof value?.connection?.is_primary_gateway === "boolean"
          ? value.connection.is_primary_gateway
          : DEFAULT_STATE.connection.is_primary_gateway,
      patient_action_base_path:
        typeof value?.connection?.patient_action_base_path === "string" &&
        value.connection.patient_action_base_path.trim() !== ""
          ? value.connection.patient_action_base_path
          : DEFAULT_STATE.connection.patient_action_base_path,
      last_checked_at: typeof value?.connection?.last_checked_at === "string" ? value.connection.last_checked_at : null,
    },
    templates,
    automations,
    history: Array.isArray(value?.history)
      ? value.history.map((item) => normalizeHistoryItem(item)).filter((item): item is SmsHistoryItem => item !== null)
      : [],
    last_test_result:
      value?.last_test_result !== null && value?.last_test_result !== undefined
        ? {
            phone_number:
              typeof value.last_test_result.phone_number === "string" ? value.last_test_result.phone_number : "",
            template_key: normalizeTemplateKey(value.last_test_result.template_key),
            message: typeof value.last_test_result.message === "string" ? value.last_test_result.message : "",
            status: normalizeStatus(value.last_test_result.status),
            timestamp:
              typeof value.last_test_result.timestamp === "string"
                ? value.last_test_result.timestamp
                : new Date().toISOString(),
            provider_response:
              typeof value.last_test_result.provider_response === "string"
                ? value.last_test_result.provider_response
                : "",
          }
        : null,
  };
};

const buildProviderResponse = (status: SmsDeliveryStatus, providerName: string): string => {
  if (status === "sent") {
    return providerName.trim() === ""
      ? "Mesajul a fost simulat local și marcat ca trimis cu gateway-ul principal."
      : `Mesajul a fost simulat local și acceptat de gateway-ul ${providerName}.`;
  }

  if (status === "failed") {
    return "Mesajul nu poate fi trimis local deoarece numărul de telefon sau conținutul sunt incomplete.";
  }

  return "Gateway-ul nu este configurat complet; payload-ul a fost păstrat local pentru integrarea ulterioară.";
};

const resolveDeliveryStatus = (phoneNumber: string, message: string, providerName: string): SmsDeliveryStatus => {
  const normalizedDigits = phoneNumber.replace(/\D/g, "");

  if (normalizedDigits.length < 10 || message.trim() === "") {
    return "failed";
  }

  if (providerName.trim() === "") {
    return "pending";
  }

  return "sent";
};

const createId = (): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.round(Math.random() * 100000)}`;
};

export const renderSmsMessage = (template: string, context: SmsMessageContext): string => {
  return template.replace(/\{[a-z_]+\}/g, (token) => {
    const tokenName = token.slice(1, -1) as keyof SmsMessageContext;
    const replacement = context[tokenName];

    return replacement === undefined || replacement === null || replacement.trim() === "" ? token : replacement;
  });
};

/**
 * MED-SMS-TPL-002: numarul de segmente SMS pentru un text.
 * Mesajele pleaca transliterate fara diacritice (GSM-7), deci se socoteste 160 de caractere
 * pentru primul segment si 153 pentru urmatoarele.
 */
/**
 * MED-SMS-008: mesajul pleaca transliterat (GSM-7), exact ca in backend (shared/sms/sms-text.ts).
 * Diacriticele forteaza codificarea UCS-2 (70 de caractere pe segment), deci un mesaj de 149 de
 * caractere ar pleca in 3 SMS-uri in loc de unul singur.
 */
export const transliterateSmsText = (text: string): string =>
  text
    .replace(/[\u0103\u00e2]/g, "a")
    .replace(/[\u0102\u00c2]/g, "A")
    .replace(/[\u00ee\u00ed]/g, "i")
    .replace(/[\u00ce\u00cd]/g, "I")
    .replace(/[\u0219\u015f]/g, "s")
    .replace(/[\u0218\u015e]/g, "S")
    .replace(/[\u021b\u0163]/g, "t")
    .replace(/[\u021a\u0162]/g, "T")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2019]/g, "'");

export const countSmsSegments = (message: string): { characters: number; segments: number } => {
  const ascii = message
    .replace(/[ăâ]/g, "a")
    .replace(/[ĂÂ]/g, "A")
    .replace(/[îí]/g, "i")
    .replace(/[ÎÍ]/g, "I")
    .replace(/[șş]/g, "s")
    .replace(/[ȘŞ]/g, "S")
    .replace(/[țţ]/g, "t")
    .replace(/[ȚŢ]/g, "T")
    .replace(/[–—]/g, "-")
    .replace(/[„”]/g, '"')
    .replace(/[’]/g, "'");

  const characters = ascii.length;

  if (characters === 0) {
    return { characters: 0, segments: 0 };
  }

  if (characters <= 160) {
    return { characters, segments: 1 };
  }

  return { characters, segments: 1 + Math.ceil((characters - 160) / 153) };
};

export const formatSmsTimestamp = (value: string): string => {
  return new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
};

/**
 * MED-SMS-VARS-004: „azi / mâine / poimâine" pentru tokenul {relative_day}.
 * Se calculeaza pe zile calendaristice, ca in backend (reminder-scheduler).
 */
const formatRelativeDay = (date: Date): string => {
  // MED-TZ-003: zilele se compară în ora României, nu în fusul telefonului.
  const startOfDay = (value: Date): number => roStartOfDay(value).getTime();
  const diffDays = Math.round((startOfDay(date) - startOfDay(new Date())) / 86_400_000);

  if (diffDays === 0) {
    return "azi";
  }

  if (diffDays === 1) {
    return "mâine";
  }

  if (diffDays === 2) {
    return "poimâine";
  }

  return "";
};

export const buildSmsContextForAppointment = (input: {
  appointmentId?: number | null;
  patientName?: string | null;
  doctorName?: string | null;
  specialization?: string | null;
  appointmentStart?: string | null;
  clinicName?: string | null;
  locationName?: string | null;
  locationAddress?: string | null;
  locationCity?: string | null;
  actionBasePath?: string | null;
  /** MED-SMS-LINK-006: linkurile scurte generate de platforma (prioritare fata de linkul lung). */
  links?: { confirm?: string | null; reschedule?: string | null; cancel?: string | null } | null;
}): SmsMessageContext => {
  const startDate =
    input.appointmentStart === undefined || input.appointmentStart === null || input.appointmentStart === ""
      ? null
      : new Date(input.appointmentStart);
  const actionBasePath = input.actionBasePath ?? DEFAULT_STATE.connection.patient_action_base_path;
  // MED-SMS-FLOW-002: folosim EXACT acelasi set de tokeni ca backend-ul (sms.worker.ts), altfel
  // sabloanele clinicii (care folosesc {patient_first_name}, {appointment_date_short}, {confirm_link})
  // rămâneau cu placeholdere nerezolvate si nu puteau fi trimise deloc din pagina de programare.
  const localDate = (options: Intl.DateTimeFormatOptions): string =>
    startDate === null
      ? ""
      : new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", ...options }).format(startDate);
  const dateText = localDate({ day: "2-digit", month: "2-digit", year: "numeric" });
  const shortDateText = localDate({ day: "2-digit", month: "2-digit" });
  const timeText = localDate({ hour: "2-digit", minute: "2-digit" });
  const patientName = input.patientName ?? null;
  const doctorName = input.doctorName ?? null;
  const specializationName = input.specialization ?? null;
  const confirmationLink = buildActionLink(actionBasePath, "confirm", input.appointmentId);

  return {
    patient_name: patientName,
    patient_display_name: patientName,
    patient_first_name: patientName === null ? null : (patientName.trim().split(/\s+/)[0] ?? null),
    doctor_name: doctorName,
    doctor_display_name: doctorName,
    specialization: specializationName,
    specialization_display_name: specializationName,
    appointment_date: dateText === "" ? null : dateText,
    appointment_date_short: shortDateText === "" ? null : shortDateText,
    appointment_time: timeText === "" ? null : timeText,
    appointment_date_time: dateText === "" ? null : `${dateText} ${timeText}`,
    clinic_name: input.clinicName ?? null,
    location_name: input.locationName ?? null,
    location_address: input.locationAddress ?? null,
    location_city: input.locationCity ?? null,
    relative_day: startDate === null ? null : formatRelativeDay(startDate),
    confirmation_link: input.links?.confirm ?? confirmationLink,
    confirm_link: input.links?.confirm ?? confirmationLink,
    reschedule_link: input.links?.reschedule ?? buildActionLink(actionBasePath, "reschedule", input.appointmentId),
    cancel_link: input.links?.cancel ?? buildActionLink(actionBasePath, "cancel", input.appointmentId),
  };
};

export const useSmsGatewayLocalState = () => {
  const state = DEFAULT_STATE;

  const saveConnection = (connection: SmsGatewayState["connection"]): void => {
    void connection;
  };

  const markConnectionChecked = (): string => {
    return new Date().toISOString();
  };

  const saveTemplate = (templateKey: SmsTemplateKey, content: string): void => {
    void templateKey;
    void content;
  };

  const resetTemplate = (templateKey: SmsTemplateKey): void => {
    void templateKey;
  };

  const saveAutomationRule = (automationKey: SmsAutomationKey, rule: SmsAutomationRule): void => {
    void automationKey;
    void rule;
  };

  const sendTestSms = (payload: {
    phone_number: string;
    template_key: SmsTemplateKey;
    message: string;
  }): SmsGatewayTestResult => {
    const providerName = state.connection.provider_name;
    const status = resolveDeliveryStatus(payload.phone_number, payload.message, providerName);
    const result: SmsGatewayTestResult = {
      phone_number: payload.phone_number,
      template_key: payload.template_key,
      message: payload.message,
      status,
      timestamp: new Date().toISOString(),
      provider_response: buildProviderResponse(status, providerName),
    };

    return result;
  };

  const logPatientSms = (payload: {
    patient_id: number;
    phone_number: string;
    type: SmsTemplateKey;
    message: string;
  }): SmsHistoryItem => {
    const providerName = state.connection.provider_name;
    const status = resolveDeliveryStatus(payload.phone_number, payload.message, providerName);
    const item: SmsHistoryItem = {
      id: createId(),
      patient_id: payload.patient_id,
      type: payload.type,
      phone_number: payload.phone_number,
      message: payload.message,
      sent_at: new Date().toISOString(),
      status,
      provider_response: buildProviderResponse(status, providerName),
    };

    return item;
  };

  const retryHistoryItem = (historyId: string): SmsHistoryItem | null => {
    void historyId;
    return null;
  };

  const patientHistoryMap = useMemo(() => {
    return state.history.reduce<Record<number, SmsHistoryItem[]>>((accumulator, item) => {
      if (accumulator[item.patient_id] === undefined) {
        accumulator[item.patient_id] = [];
      }

      accumulator[item.patient_id].push(item);

      return accumulator;
    }, {});
  }, [state.history]);

  return {
    state,
    templates: state.templates,
    automations: state.automations,
    connection: state.connection,
    history: state.history,
    lastTestResult: state.last_test_result,
    patientHistoryMap,
    saveConnection,
    markConnectionChecked,
    saveTemplate,
    resetTemplate,
    saveAutomationRule,
    sendTestSms,
    logPatientSms,
    retryHistoryItem,
  };
};
