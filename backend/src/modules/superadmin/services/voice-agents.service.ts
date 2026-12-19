import axios from "axios";

/**
 * MED-VOICE-PICK-001: lista agentilor vocali disponibili in contul ElevenLabs.
 *
 * Agentul si numarul de telefon se configureaza in continuare manual in ElevenLabs
 * (asa a cerut utilizatorul); platforma doar iti arata lista si o asociaza clinicii,
 * ca sa nu copiezi de mana un ID de 40 de caractere.
 */

export interface VoiceAgentOption {
  agent_id: string;
  name: string;
}

export interface VoiceAgentListResult {
  agents: VoiceAgentOption[];
  /** true daca lista vine de la ElevenLabs, false daca a fost luata din cache sau a esuat. */
  live: boolean;
  message: string | null;
}

const API_URL = "https://api.elevenlabs.io/v1/convai/agents";
const CACHE_TTL_MS = 5 * 60 * 1000;

let cache: { agents: VoiceAgentOption[]; at: number } | null = null;

export const listElevenLabsAgents = async (force = false): Promise<VoiceAgentListResult> => {  const apiKey = (process.env.ELEVENLABS_API_KEY ?? "").trim();

  if (apiKey === "") {
    return { agents: cache?.agents ?? [], live: false, message: "Cheia ElevenLabs nu este configurata pe server." };
  }

  if (!force && cache !== null && Date.now() - cache.at < CACHE_TTL_MS) {
    return { agents: cache.agents, live: false, message: null };
  }

  try {
    const response = await axios.get<{ agents?: Array<{ agent_id?: string; name?: string }> }>(API_URL, {
      headers: { "xi-api-key": apiKey },
      params: { page_size: 100 },
      timeout: 15000,
    });

    const agents = (response.data.agents ?? [])
      .filter((item) => typeof item.agent_id === "string" && item.agent_id !== "")
      .map((item) => ({ agent_id: String(item.agent_id), name: (item.name ?? "").trim() || String(item.agent_id) }))
      .sort((a, b) => a.name.localeCompare(b.name, "ro"));

    cache = { agents, at: Date.now() };

    return { agents, live: true, message: null };
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    const message =
      status === 401
        ? "Cheia ElevenLabs nu are permisiune pentru lista de agenti (convai_read)."
        : `Lista de agenti nu a putut fi citita${status === undefined ? "" : ` (HTTP ${status})`}.`;

    return { agents: cache?.agents ?? [], live: false, message };
  }
};

/** MED-CALLS-LOG-003: numărul de telefon ElevenLabs și agentul care răspunde pe el. */
export interface ElevenLabsPhoneNumber {
  phone_number: string;
  agent_id: string | null;
  agent_name: string | null;
}

const PHONE_NUMBERS_API_URL = "https://api.elevenlabs.io/v1/convai/phone-numbers";
const PHONE_NUMBERS_TTL_MS = 5 * 60 * 1000;

let phoneNumbersCache: { numbers: ElevenLabsPhoneNumber[]; at: number } | null = null;

/**
 * MED-CALLS-LOG-003: ce agent răspunde pe fiecare număr de telefon din contul ElevenLabs.
 * În baza clinicii (`clinic_voice_agents.agent_id`) poate fi trecut alt agent decât cel asignat
 * efectiv numărului, deci pentru apelurile clinicii luăm și agentul asignat numărului ei.
 */
export const listElevenLabsPhoneNumbers = async (force = false): Promise<ElevenLabsPhoneNumber[]> => {
  const apiKey = (process.env.ELEVENLABS_API_KEY ?? "").trim();

  if (apiKey === "") {
    return phoneNumbersCache?.numbers ?? [];
  }

  if (!force && phoneNumbersCache !== null && Date.now() - phoneNumbersCache.at < PHONE_NUMBERS_TTL_MS) {
    return phoneNumbersCache.numbers;
  }

  try {
    const response = await axios.get<
      | Array<{ phone_number?: string; assigned_agent?: { agent_id?: string; agent_name?: string } | null }>
      | { phone_numbers?: Array<{ phone_number?: string; assigned_agent?: { agent_id?: string; agent_name?: string } }> }
    >(PHONE_NUMBERS_API_URL, { headers: { "xi-api-key": apiKey }, timeout: 15000 });

    const lista = Array.isArray(response.data) ? response.data : (response.data.phone_numbers ?? []);
    const numbers = lista
      .filter((item) => typeof item.phone_number === "string" && item.phone_number !== "")
      .map((item) => ({
        phone_number: String(item.phone_number),
        agent_id: item.assigned_agent?.agent_id ?? null,
        agent_name: item.assigned_agent?.agent_name ?? null,
      }));

    phoneNumbersCache = { numbers, at: Date.now() };

    return numbers;
  } catch {
    return phoneNumbersCache?.numbers ?? [];
  }
};
