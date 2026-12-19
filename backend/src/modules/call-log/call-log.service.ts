import type { DatabaseClient } from "../../shared/types/database.types";
import { callReminderStatusQuery, callSmsStatusQuery } from "../superadmin/repositories/call-tracking.queries";
import {
  listCallSummary,
  type CallSummaryItem,
  type CallSummaryResult,
} from "../superadmin/services/call-summary.service";
import { listElevenLabsPhoneNumbers } from "../superadmin/services/voice-agents.service";
import {
  callLogQuery,
  callPatientPhoneByAppointmentQuery,
  callPatientPhoneByVoiceRequestQuery,
  clinicVoiceAgentsQuery,
} from "./call-log.queries";

export interface CallLogEntry {
  kind: "inbound" | "outbound";
  created_at: string;
  phone: string;
  name: string;
  status: string;
  appointment_id: number | null;
  notes: string;
  /** Programare facuta in urma apelului. */
  booked: boolean;
  /** SMS (confirmare sau reminder) trimis pentru acest numar. */
  sms_sent: boolean;
  /** SMS de tip reminder trimis. */
  reminder_sent: boolean;
  /** Pacientul a cerut sa fie sunat inapoi. */
  callback_requested: boolean;
}

interface CallLogRow {
  kind: string;
  created_at: string;
  phone: string | null;
  name: string | null;
  status: string | null;
  appointment_id: number | null;
  notes: string | null;
  agent_action: string | null;
  has_sms: boolean;
  has_reminder: boolean;
}

const CALLBACK_PATTERN = /callback|reveni|inapoi|suna/i;

const isBooked = (row: CallLogRow): boolean =>
  row.appointment_id !== null || /programat|confirmat|booked/i.test(row.status ?? "");

const isCallback = (row: CallLogRow): boolean =>
  CALLBACK_PATTERN.test(row.status ?? "") ||
  CALLBACK_PATTERN.test(row.agent_action ?? "") ||
  CALLBACK_PATTERN.test(row.notes ?? "");

/**
 * MED-CALLS-LOG-001: jurnalul apelurilor pentru manager/receptie.
 * Doar citire; nu modifica nimic.
 */
export class CallLogService {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async list(clinicId: number, limit: number): Promise<CallLogEntry[]> {
    const rezultat = await this.databaseClient.query<CallLogRow>(callLogQuery, [
      clinicId,
      Math.max(1, Math.min(limit, 200)),
    ]);

    return rezultat.rows.map((row) => ({
      kind: row.kind === "outbound" ? "outbound" : "inbound",
      created_at: row.created_at,
      phone: (row.phone ?? "").trim(),
      name: (row.name ?? "").trim(),
      status: (row.status ?? "").trim(),
      appointment_id: row.appointment_id === null ? null : Number(row.appointment_id),
      notes: (row.notes ?? "").trim(),
      booked: isBooked(row),
      sms_sent: row.has_sms === true,
      reminder_sent: row.has_reminder === true,
      callback_requested: isCallback(row),
    }));
  }

  /** Doar cifrele numărului, ca "+40 351 060 014" și "+40351060014" să fie considerate la fel. */
  private digitsOf(phone: string): string {
    return phone.replace(/\D/g, "");
  }

  private samePhone(left: string, right: string): boolean {
    const a = this.digitsOf(left);
    const b = this.digitsOf(right);

    if (a === "" || b === "") {
      return false;
    }

    return a === b || a.endsWith(b) || b.endsWith(a);
  }

  /**
   * MED-CALLS-LOG-003: agenții ElevenLabs ai clinicii.
   *
   * `clinic_voice_agents.agent_id` poate fi un alt agent decât cel asignat efectiv numărului
   * clinicii în ElevenLabs (verificat 19.12.2026: clinica 2 are în bază agentul „WORKFLOW",
   * dar pe +40351060014 răspunde „FARA WORKFLOW"). Deci luăm ambele surse.
   */
  private async agentIdsForClinic(clinicId: number): Promise<string[]> {
    const rows = await this.databaseClient.query<{ agent_id: string | null; phone_number: string | null }>(
      clinicVoiceAgentsQuery,
      [clinicId],
    );
    const ids = new Set<string>();
    const phones: string[] = [];

    for (const row of rows.rows) {
      if (row.agent_id !== null && row.agent_id.trim() !== "") {
        ids.add(row.agent_id.trim());
      }

      if (row.phone_number !== null && row.phone_number.trim() !== "") {
        phones.push(row.phone_number.trim());
      }
    }

    if (phones.length > 0) {
      const numbers = await listElevenLabsPhoneNumbers();

      for (const number of numbers) {
        if (
          number.agent_id !== null &&
          phones.some((phone) => this.samePhone(phone, number.phone_number))
        ) {
          ids.add(number.agent_id);
        }
      }
    }

    return [...ids];
  }

  /** MED-CALLS-002: starea SMS-ului de confirmare și a reminder-ului pentru programările din apeluri. */
  private async listTracking(appointmentIds: number[]): Promise<Array<{
    appointment_id: number;
    sms_status: string | null;
    reminder_status: string | null;
    reminder_is_future: boolean;
    reminder_sms_enabled: boolean;
  }>> {
    if (appointmentIds.length === 0) {
      return [];
    }

    const [sms, reminders] = await Promise.all([
      this.databaseClient.query<{ appointment_id: number; status: string | null }>(callSmsStatusQuery, [appointmentIds]),
      this.databaseClient.query<{ appointment_id: number; is_future: boolean; reminder_sms_enabled: boolean; statuses: string | null }>(
        callReminderStatusQuery,
        [appointmentIds],
      ),
    ]);

    return appointmentIds.map((id) => {
      const linieSms = sms.rows.find((row) => Number(row.appointment_id) === Number(id));
      const linieReminder = reminders.rows.find((row) => Number(row.appointment_id) === Number(id));

      return {
        appointment_id: Number(id),
        sms_status: linieSms?.status ?? null,
        reminder_status: linieReminder?.statuses ?? null,
        reminder_is_future: linieReminder?.is_future === true,
        reminder_sms_enabled: linieReminder?.reminder_sms_enabled !== false,
      };
    });
  }

  /**
   * MED-CALLS-LOG-003: apelurile clinicii ca la platformă — data, ora, numărul, durata,
   * rezultatul și iconițele de acțiune. Sursa: conversațiile ElevenLabs ale agenților clinicii
   * (inclusiv apelurile abandonate, care nu lasă rând în bază) + urmărirea din baza clinicii.
   */
  async calls(clinicId: number, from: string, to: string, page: number, pageSize: number): Promise<CallSummaryResult> {
    const agentIds = await this.agentIdsForClinic(clinicId);

    if (agentIds.length === 0) {
      return {
        from,
        to,
        page: Math.max(1, page),
        page_size: pageSize,
        total: 0,
        scanned: 0,
        items: [],
        summary: { total: 0, converted: 0, failed: 0, informational: 0, conversion_rate: 0, requests: 0, abandoned: 0 },
        message: "Clinica nu are niciun agent vocal activ.",
      };
    }

    const rezultat = await listCallSummary(
      from,
      to,
      page,
      pageSize,
      (appointmentIds) => this.listTracking(appointmentIds),
      agentIds,
    );

    // MED-CALLS-LOG-006: în listă interesează telefonul PACIENTULUI (cel lăsat la programare sau
    // la cerere), nu numărul apelantului. Se completează din bază, o singură interogare pe listă.
    return { ...rezultat, items: await this.withPatientPhone(clinicId, rezultat.items) };
  }

  /**
   * MED-CALLS-LOG-006: telefonul pacientului pentru fiecare apel, în ordine:
   *  1. programarea din apel → fișa pacientului (`patients.phone_number`);
   *  2. cererea vocală din apel → `voice_requests.caller_phone` (numărul lăsat de pacient).
   * Dacă niciuna nu există (ex. apel abandonat), rămâne `null` și pagina arată numărul apelantului.
   */
  private async withPatientPhone(clinicId: number, items: CallSummaryItem[]): Promise<CallSummaryItem[]> {
    const appointmentIds = [
      ...new Set(items.map((item) => item.appointment_id).filter((id): id is number => id !== null)),
    ];
    const voiceRequestIds = [
      ...new Set(items.map((item) => item.voice_request_id).filter((id): id is number => id !== null)),
    ];

    if (appointmentIds.length === 0 && voiceRequestIds.length === 0) {
      return items.map((item) => ({ ...item, patient_phone: null }));
    }

    const [dupaProgramare, dupaCerere] = await Promise.all([
      appointmentIds.length === 0
        ? Promise.resolve({ rows: [] as Array<{ appointment_id: number | string; phone_number: string | null }> })
        : this.databaseClient.query<{ appointment_id: number | string; phone_number: string | null }>(
            callPatientPhoneByAppointmentQuery,
            [clinicId, appointmentIds],
          ),
      voiceRequestIds.length === 0
        ? Promise.resolve({ rows: [] as Array<{ voice_request_id: number | string; caller_phone: string | null }> })
        : this.databaseClient.query<{ voice_request_id: number | string; caller_phone: string | null }>(
            callPatientPhoneByVoiceRequestQuery,
            [clinicId, voiceRequestIds],
          ),
    ]);

    const telefonProgramare = new Map<number, string>();
    const telefonCerere = new Map<number, string>();

    for (const row of dupaProgramare.rows) {
      const telefon = (row.phone_number ?? "").trim();

      if (telefon !== "") {
        telefonProgramare.set(Number(row.appointment_id), telefon);
      }
    }

    for (const row of dupaCerere.rows) {
      const telefon = (row.caller_phone ?? "").trim();

      if (telefon !== "") {
        telefonCerere.set(Number(row.voice_request_id), telefon);
      }
    }

    return items.map((item) => ({
      ...item,
      patient_phone:
        (item.appointment_id === null ? undefined : telefonProgramare.get(item.appointment_id)) ??
        (item.voice_request_id === null ? undefined : telefonCerere.get(item.voice_request_id)) ??
        null,
    }));
  }
}
