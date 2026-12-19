import axios from "axios";
import { listElevenLabsAgents } from "./voice-agents.service";
import { buildCallTracking, type CallTracking } from "./call-tracking.mapper";

/**
 * MED-CALLS-001: sumarul apelurilor vocale pentru platforma.
 *
 * Sursa de adevar pentru "ce apeluri au existat" este ElevenLabs: acolo apar TOATE apelurile,
 * inclusiv cele care nu au ajuns la o programare (si care nu lasa rand in baza clinicii).
 * Rezultatul fiecarui apel se deduce din transcript:
 *   - ce unelte a chemat agentul (confirma_programare / creeaza_hold / programarea_mea);
 *   - ce a spus agentul (erorile de calendar sau de numar de telefon sunt reformulate in cuvinte).
 * Rezultatul este O ETICHETA DE RAPORT, nu o garantie: pentru programari, adevarul ramane in baza.
 */

export type CallOutcome =
  | "programat"
  | "hold_neconfirmat"
  | "eroare_calendar"
  | "eroare_telefon"
  | "eroare_sistem"
  | "informational"
  | "fara_programare";

export interface CallSummaryItem {
  conversation_id: string;
  started_at: string;
  duration_secs: number;
  direction: string | null;
  agent_id: string;
  agent_name: string;
  caller_number: string | null;
  /**
   * MED-CALLS-LOG-006: telefonul pacientului (cel lăsat la programare / cerere), completat de
   * apelantul listei (`CallLogService`). Poate lipsi (apel abandonat, fără cerere în bază).
   */
  patient_phone?: string | null;
  /** MED-CALLS-LOG-006: cererea vocală creată în apel (dacă agentul a chemat `creeaza_solicitare`). */
  voice_request_id: number | null;
  outcome: CallOutcome;
  outcome_label: string;
  error_code: string | null;
  error_text: string | null;
  tools: string[];
  /** MED-CALLS-002: programarea creata in apel (daca exista). */
  appointment_id: number | null;
  /** MED-CALLS-002: iconitele verzi/rosii din platforma. */
  tracking: CallTracking;
}

export interface CallSummaryResult {
  from: string;
  to: string;
  page: number;
  page_size: number;
  total: number;
  scanned: number;
  items: CallSummaryItem[];
  summary: {
    total: number;
    converted: number;
    failed: number;
    informational: number;
    conversion_rate: number;
    /** MED-CALLS-LOG-003: apeluri fără programare, dar cu cerere către recepție („Cerință”). */
    requests: number;
    /** MED-CALLS-LOG-003: nici programare, nici cerință („Abandon”, X roșu). */
    abandoned: number;
  };
  message: string | null;
}

const API_URL = "https://api.elevenlabs.io/v1/convai";
const MAX_CONVERSATIONS = 100;
const DETAILS_TTL_MS = 2 * 60 * 1000;
const CONCURRENCY = 8;

export const CALL_OUTCOME_LABELS: Record<CallOutcome, string> = {
  programat: "Programare confirmata",
  hold_neconfirmat: "Rezervare temporara, neconfirmata",
  eroare_calendar: "Eroare calendar (nu a putut verifica)",
  eroare_telefon: "Numar de telefon invalid",
  eroare_sistem: "Eroare la rezervare",
  informational: "Informatii (verificare programare)",
  fara_programare: "Fara programare",
};

interface ConversationRow {
  conversation_id: string;
  agent_id: string;
  start_time_unix_secs: number;
  call_duration_secs: number;
  direction?: string | null;
}

interface ConversationDetails {
  caller_number: string | null;
  direction: string | null;
  termination_reason: string | null;
  events: ToolEvent[];
  agent_text: string;
}

/** Rezultatul unei unelte, exact cum l-a intors backendul (success / error_code). */
interface ToolEvent {
  name: string;
  ok: boolean;
  error_code: string | null;
  message: string | null;
  calendar_unavailable: boolean;
  /** MED-CALLS-002: date extrase din raspuns, pentru urmarirea apelului. */
  appointment_id: number | null;
  voice_request_id: number | null;
  /** `trimite_sms` poate raspunde success:true cu sms_sent:false (ex. provider_missing). */
  sms_sent: boolean | null;
}

interface CachedDetails {
  at: number;
  value: ConversationDetails;
}

const detailsCache = new Map<string, CachedDetails>();

const apiKey = (): string => (process.env.ELEVENLABS_API_KEY ?? "").trim();

const headers = (): Record<string, string> => ({ "xi-api-key": apiKey() });

/** Uneltele de infrastructura nu intereseaza raportul. */
const UNELTE_IGNORATE = new Set(["progress_workflow", "notify_condition_1_met", "end_call", "skip_turn"]);

interface ToolPayload {
  success?: boolean;
  error_code?: string;
  message?: string;
  data?: {
    calendar_status?: string;
    appointment_id?: number;
    voice_request_id?: number;
    sms_sent?: boolean;
    sms_already_sent?: boolean;
  };
}

const readToolEvents = (
  transcript: Array<{ tool_results?: Array<{ tool_name?: string; result_value?: string }> }>,
): ToolEvent[] => {
  const evenimente: ToolEvent[] = [];

  for (const tura of transcript) {
    for (const rezultat of tura.tool_results ?? []) {
      const nume = String(rezultat.tool_name ?? "").trim();

      if (nume === "" || UNELTE_IGNORATE.has(nume)) {
        continue;
      }

      let payload: ToolPayload | null = null;
      const brut = String(rezultat.result_value ?? "");

      try {
        payload = JSON.parse(brut) as ToolPayload;
      } catch {
        payload = null;
      }

      // MED-CALLS-002: uneltele care raspund cu eroare HTTP intorc text simplu
      // ("Error code: 409. Details: HTTP 409"), nu JSON. Fara ramura asta, un esec era
      // raportat ca succes si apelul apareа "programat" desi programarea nu s-a facut.
      const codHttp = /error code:\s*(\d{3})/i.exec(brut);
      const esteEroare = codHttp !== null || (payload !== null && payload.success === false);

      evenimente.push({
        name: nume,
        ok: !esteEroare,
        error_code: payload?.error_code ?? (codHttp === null ? null : `HTTP_${codHttp[1]}`),
        message: payload?.message ?? (codHttp === null ? null : brut.slice(0, 200)),
        calendar_unavailable: payload?.data?.calendar_status === "unavailable",
        appointment_id:
          typeof payload?.data?.appointment_id === "number" ? payload.data.appointment_id : null,
        voice_request_id:
          typeof payload?.data?.voice_request_id === "number" ? payload.data.voice_request_id : null,
        sms_sent:
          typeof payload?.data?.sms_sent === "boolean"
            ? payload.data.sms_sent
            : payload?.data?.sms_already_sent === true
              ? true
              : null,
      });
    }
  }

  return evenimente;
};

const excerpt = (text: string, from: number, length = 180): string =>
  text.slice(Math.max(0, from), Math.max(0, from) + length).replace(/\s+/g, " ").trim();

const EROARE_TELEFON = new Set([
  "PATIENT_PHONE_IS_CLINIC",
  "PATIENT_PHONE_INVALID",
  "PATIENT_PHONE_MISMATCH",
  "VALIDATION_ERROR",
]);

/**
 * Eticheta de rezultat, din rezultatele reale ale uneltelor (nu din ce a spus modelul).
 * Ordinea conteaza: o programare confirmata face apelul convertit chiar daca pe drum au
 * fost si erori.
 */
const detectOutcome = (
  events: ToolEvent[],
  agentText: string,
): { outcome: CallOutcome; error_code: string | null; error_text: string | null } => {
  const nume = new Set(events.map((event) => event.name));
  const confirmari = events.filter((event) => event.name === "confirma_programare");

  if (confirmari.some((event) => event.ok)) {
    return { outcome: "programat", error_code: null, error_text: null };
  }

  if (events.some((event) => event.name === "creeaza_hold" && event.ok)) {
    // Rezervarea temporara a reusit, dar confirmarea nu: cel mai util lucru pentru receptie
    // este motivul confirmarii esuate.
    const eroareConfirmare = confirmari.find((event) => !event.ok) ?? null;

    return {
      outcome: "hold_neconfirmat",
      error_code: eroareConfirmare?.error_code ?? "HOLD_NOT_CONFIRMED",
      error_text: eroareConfirmare?.message ?? null,
    };
  }

  const eroareTelefon = events.find((event) => event.error_code !== null && EROARE_TELEFON.has(event.error_code));

  if (eroareTelefon !== undefined) {
    return {
      outcome: "eroare_telefon",
      error_code: eroareTelefon.error_code,
      error_text: eroareTelefon.message,
    };
  }

  const eroareTool = events.find((event) => !event.ok && event.error_code !== null);

  if (eroareTool !== undefined) {
    return { outcome: "eroare_sistem", error_code: eroareTool.error_code, error_text: eroareTool.message };
  }

  if (events.some((event) => event.calendar_unavailable)) {
    return {
      outcome: "eroare_calendar",
      error_code: "CALENDAR_UNAVAILABLE",
      error_text: "Calendarul extern al medicului nu a putut fi citit.",
    };
  }

  if (nume.has("programarea_mea")) {
    return { outcome: "informational", error_code: null, error_text: null };
  }

  // Fara unelte: apel scurt sau doar intrebari; pastram si explicatia din text daca exista.
  const textEroare = agentText.search(/eroare tehnic|problema tehnic|nu pot verifica/);

  return {
    outcome: "fara_programare",
    error_code: null,
    error_text: textEroare >= 0 ? excerpt(agentText, textEroare) : null,
  };
};


/** Detaliile unei conversatii (numar apelant, unelte, textul agentului), cu cache scurt. */
const loadDetails = async (conversationId: string): Promise<ConversationDetails | null> => {
  const cached = detailsCache.get(conversationId);

  if (cached !== undefined && Date.now() - cached.at < DETAILS_TTL_MS) {
    return cached.value;
  }

  try {
    const response = await axios.get<{
      metadata?: { phone_call?: { external_number?: string | null; direction?: string | null } };
      transcript?: Array<{
        role?: string;
        message?: string;
        tool_results?: Array<{ tool_name?: string; result_value?: string }>;
      }>;
      analysis?: { termination_reason?: string | null };
    }>(`${API_URL}/conversations/${conversationId}`, { headers: headers(), timeout: 20000 });

    const transcript = response.data.transcript ?? [];
    const agentText = transcript
      .filter((tura) => tura.role === "agent")
      .map((tura) => (tura.message ?? "").toLowerCase())
      .join(" ");

    const value: ConversationDetails = {
      caller_number: response.data.metadata?.phone_call?.external_number ?? null,
      direction: response.data.metadata?.phone_call?.direction ?? null,
      termination_reason:
        response.data.analysis?.termination_reason ?? response.data.metadata?.phone_call?.direction ?? null,
      events: readToolEvents(transcript),
      agent_text: agentText,
    };

    detailsCache.set(conversationId, { at: Date.now(), value });

    return value;
  } catch {
    return null;
  }
};

/** Ruleaza promisiunile cu un paralelism limitat, ca sa nu lovim rate limit-ul ElevenLabs. */
const mapWithLimit = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> => {
  const rezultate: R[] = new Array(items.length);
  let index = 0;

  const lucrator = async (): Promise<void> => {
    while (index < items.length) {
      const curent = index;
      index += 1;
      rezultate[curent] = await fn(items[curent]);
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => lucrator()));

  return rezultate;
};

const startOfDayMs = (isoDate: string, sfarsit: boolean): number => {
  const baza = new Date(`${isoDate}T${sfarsit ? "23:59:59" : "00:00:00"}`).getTime();

  return Number.isFinite(baza) ? baza : Date.now();
};

/**
 * Lista de apeluri din interval, cu rezultatul fiecaruia.
 * @param from prima zi (YYYY-MM-DD)
 * @param to ultima zi (YYYY-MM-DD)
 * @param page pagina ceruta (1 = cel mai recent apel)
 * @param pageSize cate randuri se intorc
 */
export type CallTrackingEnricher = (appointmentIds: number[]) => Promise<Array<{
  appointment_id: number;
  sms_status: string | null;
  reminder_status: string | null;
  reminder_is_future: boolean;
  reminder_sms_enabled: boolean;
}>>;

export const listCallSummary = async (
  from: string,
  to: string,
  page = 1,
  pageSize = 25,
  enrich?: CallTrackingEnricher,
  /** MED-CALLS-LOG-003: doar conversațiile acestor agenți (folosit de pagina clinicii `/apeluri`). */
  agentIds?: string[],
): Promise<CallSummaryResult> => {
  const cheie = apiKey();
  const agentiPermisi = agentIds === undefined ? null : new Set(agentIds.map((id) => id.trim()));

  if (cheie === "") {
    return {
      from, to, page, page_size: pageSize, total: 0, scanned: 0, items: [],
      summary: { total: 0, converted: 0, failed: 0, informational: 0, conversion_rate: 0, requests: 0, abandoned: 0 },
      message: "Cheia ElevenLabs nu este configurata pe server.",
    };
  }

  let conversatii: ConversationRow[] = [];

  try {
    const response = await axios.get<{ conversations?: ConversationRow[] }>(`${API_URL}/conversations`, {
      headers: headers(),
      params: { page_size: MAX_CONVERSATIONS },
      timeout: 20000,
    });

    conversatii = response.data.conversations ?? [];
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;

    return {
      from, to, page, page_size: pageSize, total: 0, scanned: 0, items: [],
      summary: { total: 0, converted: 0, failed: 0, informational: 0, conversion_rate: 0, requests: 0, abandoned: 0 },
      message: `Apelurile nu au putut fi citite din ElevenLabs${status === undefined ? "" : ` (HTTP ${status})`}.`,
    };
  }

  const deLa = startOfDayMs(from, false);
  const panaLa = startOfDayMs(to, true);
  const inInterval = conversatii
    .filter((item) => {
      const cand = (item.start_time_unix_secs ?? 0) * 1000;
      // MED-CALLS-LOG-003: filtrare pe agenții clinicii, când se cere (altfel platforma vede tot).
      const apartine = agentiPermisi === null || agentiPermisi.has(String(item.agent_id ?? ""));

      return cand >= deLa && cand <= panaLa && apartine;
    })
    .sort((a, b) => (b.start_time_unix_secs ?? 0) - (a.start_time_unix_secs ?? 0));

  const agenti = await listElevenLabsAgents();
  const numeAgent = new Map(agenti.agents.map((agent) => [agent.agent_id, agent.name]));

  const detalii = await mapWithLimit(inInterval, CONCURRENCY, (item) => loadDetails(item.conversation_id));

  // MED-CALLS-002: programarile create in aceste apeluri, ca sa stim daca a plecat SMS-ul
  // de confirmare si daca exista reminder (date din baza, nu din ce a spus modelul).
  const programari = detalii
    .flatMap((detaliu) => detaliu?.events ?? [])
    .filter((event) => event.ok && event.name === "confirma_programare" && event.appointment_id !== null)
    .map((event) => Number(event.appointment_id));

  let urmarire = new Map<number, {
    sms_status: string | null;
    reminder_status: string | null;
    reminder_is_future: boolean;
    reminder_sms_enabled: boolean;
  }>();

  if (enrich !== undefined && programari.length > 0) {
    try {
      const randuri = await enrich([...new Set(programari)]);
      urmarire = new Map(randuri.map((row) => [
        Number(row.appointment_id),
        {
          sms_status: row.sms_status,
          reminder_status: row.reminder_status,
          reminder_is_future: row.reminder_is_future === true,
          reminder_sms_enabled: row.reminder_sms_enabled !== false,
        },
      ]));
    } catch {
      urmarire = new Map();
    }
  }

  const toate: CallSummaryItem[] = inInterval.map((item, index) => {
    const detaliu = detalii[index];
    const events = detaliu?.events ?? [];
    const detectat = detectOutcome(events, detaliu?.agent_text ?? "");

    const confirmare = events.find((event) => event.ok && event.name === "confirma_programare"
      && event.appointment_id !== null);
    const appointmentId = confirmare?.appointment_id ?? null;
    const stare = appointmentId === null ? undefined : urmarire.get(Number(appointmentId));

    const smsTool = events.find((event) => event.name === "trimite_sms");
    const callbackInregistrat = events.some((event) =>
      event.ok && (event.name === "creeaza_solicitare" || event.voice_request_id !== null));
    // MED-CALLS-LOG-006: cererea vocală creată în apel, ca pagina clinicii să poată arăta
    // telefonul pacientului (nu numărul apelantului).
    const cerere = events.find(
      (event) => event.ok && event.voice_request_id !== null && event.name === "creeaza_solicitare",
    ) ?? events.find((event) => event.ok && event.voice_request_id !== null);

    const tracking = buildCallTracking({
      appointmentId,
      smsStatus: stare?.sms_status ?? null,
      reminderStatuses: stare?.reminder_status ?? null,
      reminderIsFuture: stare?.reminder_is_future === true,
      reminderSmsEnabled: stare?.reminder_sms_enabled !== false,
      smsTool: smsTool === undefined
        ? null
        : { ok: smsTool.ok, smsSent: smsTool.sms_sent },
      agentText: detaliu?.agent_text ?? "",
      callbackRegistered: callbackInregistrat,
    });

    return {
      conversation_id: item.conversation_id,
      started_at: new Date((item.start_time_unix_secs ?? 0) * 1000).toISOString(),
      duration_secs: item.call_duration_secs ?? 0,
      direction: detaliu?.direction ?? item.direction ?? null,
      agent_id: item.agent_id,
      agent_name: numeAgent.get(item.agent_id) ?? item.agent_id,
      caller_number: detaliu?.caller_number ?? null,
      voice_request_id: cerere?.voice_request_id ?? null,
      outcome: detectat.outcome,
      outcome_label: CALL_OUTCOME_LABELS[detectat.outcome],
      error_code: detectat.error_code,
      error_text: detectat.error_text,
      tools: [...new Set(events.map((event) => event.name))],
      appointment_id: appointmentId,
      tracking,
    };
  });

  const converted = toate.filter((item) => item.outcome === "programat").length;
  const informational = toate.filter((item) => item.outcome === "informational").length;
  const failed = toate.length - converted - informational;
  // MED-CALLS-LOG-003: „Cerință” = apel fără programare, dar cu solicitare înregistrată pentru
  // recepție; „Abandon” = nici programare, nici cerință (iconița X roșu).
  const requests = toate.filter((item) => item.outcome !== "programat" && item.tracking.callback).length;
  const abandoned = toate.length - converted - requests;

  const pagina = Math.max(1, page);
  const start = (pagina - 1) * pageSize;

  return {
    from,
    to,
    page: pagina,
    page_size: pageSize,
    total: toate.length,
    scanned: conversatii.length,
    items: toate.slice(start, start + pageSize),
    summary: {
      total: toate.length,
      converted,
      failed,
      informational,
      conversion_rate: toate.length === 0 ? 0 : Math.round((converted / toate.length) * 1000) / 10,
      requests,
      abandoned,
    },
    message:
      conversatii.length >= MAX_CONVERSATIONS
        ? `Se analizeaza cele mai recente ${MAX_CONVERSATIONS} apeluri din cont.`
        : null,
  };
};

