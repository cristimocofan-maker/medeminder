import { randomBytes } from "node:crypto";
import type { DatabaseClient } from "../../../shared/types/database.types";
import { AppException } from "../../../shared/exceptions/app.exception";

/**
 * MED-SMS-LINK-001: linkuri scurte pentru SMS.
 *
 * Motiv: linkul complet de confirmare are peste 120 de caractere, iar un SMS cu el depaseste
 * 160 de caractere (se trimite in doua mesaje, cost dublu si text taiat).
 *
 * Codul scurt are 6 caractere (base58, fara caractere usor de confundat) si este stabil pentru
 * (programare, actiune). Ruta publica /s/<cod> redirectioneaza catre linkul complet al clinicii.
 * MED-SMS-LINK-006: scurtat de la 8 la 6 caractere (cea mai scurta forma rezonabila: 58^6 combinatii,
 * iar codul e legat de o singura programare).
 */

export type PatientLinkAction = "confirm" | "cancel" | "reschedule";

const SHORT_CODE_ALPHABET = "0123456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
const SHORT_CODE_LENGTH = 6;
const MAX_GENERATION_ATTEMPTS = 5;

export const buildShortBaseUrl = (): string => {
    const configured = (process.env.PUBLIC_SHORT_BASE_URL ?? "").trim();

    if (configured !== "") {
        return configured.replace(/\/+$/, "");
    }

    const publicAppUrl = (process.env.PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");

    return publicAppUrl.replace(/\/api$/, "");
};

const randomCode = (): string => {
    const bytes = randomBytes(SHORT_CODE_LENGTH);
    let code = "";

    for (const byte of bytes) {
        code += SHORT_CODE_ALPHABET[byte % SHORT_CODE_ALPHABET.length];
    }

    return code;
};

export class PatientShortLinkService {
    constructor(private readonly databaseClient: DatabaseClient) {}

    /** Returneaza linkul scurt pentru o programare + actiune (il creeaza daca nu exista). */
    async buildShortLink(clinicId: number, appointmentId: number, action: PatientLinkAction): Promise<string> {
        const code = await this.getOrCreateCode(clinicId, appointmentId, action);

        return `${buildShortBaseUrl()}/s/${code}`;
    }

    async getOrCreateCode(clinicId: number, appointmentId: number, action: PatientLinkAction): Promise<string> {
        const existing = await this.databaseClient.query<{ code: string }>(
            "SELECT code FROM patient_short_links WHERE appointment_id = $1 AND action = $2 LIMIT 1",
            [appointmentId, action],
        );

        if (existing.rowCount > 0) {
            return existing.rows[0].code;
        }

        for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
            const code = randomCode();

            try {
                await this.databaseClient.query(
                    `INSERT INTO patient_short_links (code, clinic_id, appointment_id, action)
                     VALUES ($1, $2, $3, $4)`,
                    [code, clinicId, appointmentId, action],
                );

                return code;
            } catch {
                // cod deja folosit: se incearca altul
            }
        }

        throw new AppException(500, "SHORT_LINK_FAILED", "Linkul scurt nu a putut fi generat.");
    }

    /** Rezolva un cod scurt catre linkul complet al actiunii pacientului. */
    async resolve(code: string): Promise<string> {
        if (!/^[0-9a-zA-Z]{4,12}$/.test(code)) {
            throw new AppException(404, "SHORT_LINK_NOT_FOUND", "Linkul nu exista.");
        }

        const result = await this.databaseClient.query<{ action: PatientLinkAction; patient_action_token: string | null }>(
            `SELECT l.action, a.patient_action_token
               FROM patient_short_links l
               JOIN appointments a ON a.appointment_id = l.appointment_id
              WHERE l.code = $1`,
            [code],
        );

        if (result.rowCount === 0) {
            throw new AppException(404, "SHORT_LINK_NOT_FOUND", "Linkul nu exista.");
        }

        const row = result.rows[0];

        if (row.patient_action_token === null) {
            throw new AppException(404, "SHORT_LINK_NOT_FOUND", "Linkul nu mai este valabil.");
        }

        await this.databaseClient.query(
            "UPDATE patient_short_links SET hits = hits + 1 WHERE code = $1",
            [code],
        ).catch(() => undefined);

        const baseUrl = (process.env.PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");
        const actionPath = row.action === "cancel"
            ? "cancel"
            : row.action === "reschedule" ? "reschedule" : "confirm";

        return `${baseUrl}/appointments/public/${actionPath}/${row.patient_action_token}`;
    }
}
