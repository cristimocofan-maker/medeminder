import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../../shared/types/api";

/** MED-CALLS-LOG-001: un apel din jurnalul clinicii (varianta veche, doar din baza clinicii). */
export interface CallLogEntry {
  kind: "inbound" | "outbound";
  created_at: string;
  phone: string;
  name: string;
  status: string;
  appointment_id: number | null;
  notes: string;
  booked: boolean;
  sms_sent: boolean;
  reminder_sent: boolean;
  callback_requested: boolean;
}

export const listCallLog = async (limit = 60): Promise<CallLogEntry[]> => {
  const response = await apiClient.get<ApiSuccessResponse<{ items: CallLogEntry[] }>>("/call-log", {
    params: { limit },
  });

  return response.data.data.items;
};

/** MED-CALLS-LOG-003: rezultatul unui apel, ca la platformă. */
export type ClinicCallOutcome =
  | "programat"
  | "hold_neconfirmat"
  | "eroare_calendar"
  | "eroare_telefon"
  | "eroare_sistem"
  | "informational"
  | "fara_programare";

/** MED-CALLS-002: ce s-a întâmplat după apel (iconițele de acțiune). */
export interface ClinicCallTracking {
  appointment: boolean;
  sms: "sent" | "failed" | "pending" | null;
  reminder: "sent" | "failed" | "pending" | null;
  callback: boolean;
  callback_promised_only: boolean;
}

/** MED-CALLS-LOG-003: un apel al clinicii (conversație ElevenLabs + urmărirea din bază). */
export interface ClinicCallItem {
  conversation_id: string;
  started_at: string;
  duration_secs: number;
  direction: string | null;
  agent_id: string;
  agent_name: string;
  caller_number: string | null;
  /**
   * MED-CALLS-LOG-006: telefonul pacientului (cel lăsat la programare sau la cerere).
   * `null` = apel fără programare și fără cerere în bază (ex. abandon) — rămâne `caller_number`.
   */
  patient_phone?: string | null;
  /** MED-CALLS-LOG-006: cererea vocală creată în apel (dacă există). */
  voice_request_id?: number | null;
  outcome: ClinicCallOutcome;
  outcome_label: string;
  error_code: string | null;
  error_text: string | null;
  tools: string[];
  appointment_id: number | null;
  tracking: ClinicCallTracking;
}

export interface ClinicCallsResult {
  from: string;
  to: string;
  page: number;
  page_size: number;
  total: number;
  scanned: number;
  items: ClinicCallItem[];
  summary: {
    total: number;
    converted: number;
    failed: number;
    informational: number;
    conversion_rate: number;
    /** Apeluri fără programare, dar cu cerere către recepție. */
    requests: number;
    /** Nici programare, nici cerință (X roșu). */
    abandoned: number;
  };
  message: string | null;
}

export const listClinicCalls = async (params: {
  from: string;
  to: string;
  page: number;
  page_size: number;
}): Promise<ClinicCallsResult> => {
  const response = await apiClient.get<ApiSuccessResponse<ClinicCallsResult>>("/call-log/calls", { params });

  return response.data.data;
};
