import type { DatabaseClient } from "../../../shared/types/database.types";
import type { ClinicSettingsUpdateRequestDto } from "../dto/clinic-settings-update.request.dto";
import type { ClinicSettingsRepositoryRecord, SmsHistoryRepositoryRecord } from "../types/clinic-settings.types";
import { clinicSettingsGetByClinicIdQuery, clinicSettingsUpdateByClinicIdQuery } from "./clinic-settings.queries";

export class ClinicSettingsRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  private mapSmsHistoryRecord(row: SmsHistoryRepositoryRecord): SmsHistoryRepositoryRecord {
    return {
      id: String(row.id),
      clinic_id: Number(row.clinic_id),
      patient_id: row.patient_id === null ? null : Number(row.patient_id),
      appointment_id: row.appointment_id === null || row.appointment_id === undefined ? null : Number(row.appointment_id),
      phone_number: String(row.phone_number),
      message: String(row.message),
      template_key: row.template_key === null ? null : String(row.template_key),
      status: String(row.status),
      provider_response: row.provider_response === null ? null : String(row.provider_response),
      doctor_display_name: row.doctor_display_name === null || row.doctor_display_name === undefined ? null : String(row.doctor_display_name),
      specialization_display_name:
        row.specialization_display_name === null || row.specialization_display_name === undefined ? null : String(row.specialization_display_name),
      created_at: String(row.created_at),
    };
  }

  async getByClinicId(clinicId: number): Promise<ClinicSettingsRepositoryRecord | null> {
    const result = await this.databaseClient.query<ClinicSettingsRepositoryRecord>(clinicSettingsGetByClinicIdQuery, [clinicId]);

    if (result.rowCount === 0) {
      return null;
    }

    const row = result.rows[0];

    return {
      clinic_id: Number(row.clinic_id),
      timezone: row.timezone,
      default_channel_type: row.default_channel_type,
      appointment_reminder_hours_before: Number(row.appointment_reminder_hours_before),
      follow_up_delay_days: Number(row.follow_up_delay_days),
      sms_template_confirmation: row.sms_template_confirmation === null ? null : row.sms_template_confirmation,
      sms_template_reminder: row.sms_template_reminder === null ? null : row.sms_template_reminder,
      sms_template_reschedule: row.sms_template_reschedule === null ? null : row.sms_template_reschedule,
      sms_template_cancel: row.sms_template_cancel === null ? null : row.sms_template_cancel,
      sms_template_follow_up: row.sms_template_follow_up === null ? null : row.sms_template_follow_up,
      sms_provider_name: row.sms_provider_name === null ? null : row.sms_provider_name,
      sms_sender_name: row.sms_sender_name === null ? null : row.sms_sender_name,
      sms_username: row.sms_username === null ? null : row.sms_username,
      sms_password: row.sms_password === null ? null : row.sms_password,
      sms_token: row.sms_token === null ? null : row.sms_token,
      sms_test_number: row.sms_test_number === null ? null : row.sms_test_number,
      sms_test_message: row.sms_test_message === null ? null : row.sms_test_message,
      sms_is_primary_gateway: row.sms_is_primary_gateway === null ? false : Boolean(row.sms_is_primary_gateway),
      sms_patient_action_base_path: row.sms_patient_action_base_path === null ? null : row.sms_patient_action_base_path,
      sms_last_checked_at: row.sms_last_checked_at === null ? null : String(row.sms_last_checked_at),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  async updateByClinicId(
    clinicId: number,
    requestDto: ClinicSettingsUpdateRequestDto,
  ): Promise<ClinicSettingsRepositoryRecord> {
    const result = await this.databaseClient.query<ClinicSettingsRepositoryRecord>(clinicSettingsUpdateByClinicIdQuery, [
      clinicId,
      requestDto.timezone,
      requestDto.default_channel_type,
      requestDto.appointment_reminder_hours_before,
      requestDto.follow_up_delay_days,
      requestDto.sms_template_confirmation ?? null,
      requestDto.sms_template_reminder ?? null,
      requestDto.sms_template_reschedule ?? null,
      requestDto.sms_template_cancel ?? null,
      requestDto.sms_template_follow_up ?? null,
      requestDto.sms_provider_name ?? null,
      requestDto.sms_sender_name ?? null,
      requestDto.sms_username ?? null,
      requestDto.sms_password ?? null,
      requestDto.sms_token ?? null,
      requestDto.sms_test_number ?? null,
      requestDto.sms_test_message ?? null,
      typeof requestDto.sms_is_primary_gateway === "boolean" ? requestDto.sms_is_primary_gateway : null,
      requestDto.sms_patient_action_base_path ?? null,
      null,
    ]);

    const row = result.rows[0];

    return {
      clinic_id: Number(row.clinic_id),
      timezone: row.timezone,
      default_channel_type: row.default_channel_type,
      appointment_reminder_hours_before: Number(row.appointment_reminder_hours_before),
      follow_up_delay_days: Number(row.follow_up_delay_days),
      sms_template_confirmation: row.sms_template_confirmation === null ? null : row.sms_template_confirmation,
      sms_template_reminder: row.sms_template_reminder === null ? null : row.sms_template_reminder,
      sms_template_reschedule: row.sms_template_reschedule === null ? null : row.sms_template_reschedule,
      sms_template_cancel: row.sms_template_cancel === null ? null : row.sms_template_cancel,
      sms_template_follow_up: row.sms_template_follow_up === null ? null : row.sms_template_follow_up,
      sms_provider_name: row.sms_provider_name === null ? null : row.sms_provider_name,
      sms_sender_name: row.sms_sender_name === null ? null : row.sms_sender_name,
      sms_username: row.sms_username === null ? null : row.sms_username,
      sms_password: row.sms_password === null ? null : row.sms_password,
      sms_token: row.sms_token === null ? null : row.sms_token,
      sms_test_number: row.sms_test_number === null ? null : row.sms_test_number,
      sms_test_message: row.sms_test_message === null ? null : row.sms_test_message,
      sms_is_primary_gateway: row.sms_is_primary_gateway === null ? false : Boolean(row.sms_is_primary_gateway),
      sms_patient_action_base_path: row.sms_patient_action_base_path === null ? null : row.sms_patient_action_base_path,
      sms_last_checked_at: row.sms_last_checked_at === null ? null : String(row.sms_last_checked_at),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  async insertSmsHistory(input: {
    clinic_id: number;
    patient_id?: number | null;
    appointment_id?: number | null;
    phone_number: string;
    message: string;
    template_key?: string | null;
    status: string;
    provider_response?: string | null;
  }): Promise<SmsHistoryRepositoryRecord> {
    const result = await this.databaseClient.query<SmsHistoryRepositoryRecord>(
      `
        INSERT INTO sms_history (
          clinic_id,
          patient_id,
          appointment_id,
          phone_number,
          message,
          template_key,
          status,
          provider_response,
          doctor_display_name,
          specialization_display_name
        )
        SELECT
          $1,
          $2,
          $3,
          $4,
          $5,
          $6,
          $7,
          $8,
          d.display_name,
          s.display_name
        FROM (SELECT 1) seed
        LEFT JOIN appointments a ON a.appointment_id = $3 AND a.clinic_id = $1
        LEFT JOIN doctors d ON d.doctor_id = a.doctor_id AND d.clinic_id = $1
        LEFT JOIN specializations s ON s.specialization_id = d.specialization_id
        RETURNING id, clinic_id, patient_id, appointment_id, phone_number, message, template_key, status, provider_response, doctor_display_name, specialization_display_name, created_at
      `,
      [
        input.clinic_id,
        input.patient_id ?? null,
        input.appointment_id ?? null,
        input.phone_number,
        input.message,
        input.template_key ?? null,
        input.status,
        input.provider_response ?? null,
      ],
    );

    return this.mapSmsHistoryRecord(result.rows[0]);
  }

  async listSmsHistoryByPatientId(clinicId: number, patientId: number): Promise<SmsHistoryRepositoryRecord[]> {
    const result = await this.databaseClient.query<SmsHistoryRepositoryRecord>(
      `
        SELECT
          sh.id,
          sh.clinic_id,
          sh.patient_id,
          sh.appointment_id,
          sh.phone_number,
          sh.message,
          sh.template_key,
          sh.status,
          sh.provider_response,
          sh.doctor_display_name,
          sh.specialization_display_name,
          sh.created_at
        FROM sms_history sh
        WHERE sh.clinic_id = $1 AND sh.patient_id = $2
        ORDER BY sh.created_at ASC, sh.id ASC
      `,
      [clinicId, patientId],
    );

    return result.rows.map((row) => this.mapSmsHistoryRecord(row));
  }
}