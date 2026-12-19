import { resolvePagination } from "../../../shared/pagination/pagination.utils";
import type { AppointmentStatus } from "../../../shared/enums/appointment-status.enum";
import type { ConfirmationStatus } from "../../../shared/enums/confirmation-status.enum";
import type { DatabaseClient } from "../../../shared/types/database.types";
import type { AppointmentOverlapCheckDto } from "../dto/appointments-overlap-check.dto";
import type { AppointmentsCreateRequestDto } from "../dto/appointments-create.request.dto";
import type { AppointmentsListRequestDto } from "../dto/appointments-list.request.dto";
import type { AppointmentsUpdateRequestDto } from "../dto/appointments-update.request.dto";
import type {
  AppointmentPatientActionRepositoryRecord,
  AppointmentRepositoryRecord,
  AppointmentsListRepositoryRow,
} from "../types/appointments.types";
import {
  appointmentsCheckInQuery,
  appointmentsConfirmQuery,
  appointmentsCountByFiltersQuery,
  appointmentsCreateInsertQuery,
  appointmentsFinalizeConsultQuery,
  appointmentsFinalizeQuery,
  appointmentsGetByPatientActionTokenQuery,
  appointmentsGetByIdQuery,
  appointmentsListByFiltersQuery,
  appointmentsCancelByClinicQuery,
  appointmentsMarkPatientCancelledQuery,
  appointmentsMarkPatientConfirmedQuery,
  appointmentsMarkPatientRescheduleRequestedQuery,
  appointmentsOverlappingCountQuery,
  appointmentsReopenConsultQuery,
  appointmentsStartConsultQuery,
  appointmentsUndoStartConsultQuery,
  appointmentsMarkDoctorSheetPrintedQuery,
  appointmentsUndoCheckInQuery,  appointmentsUpdateQuery,
  appointmentsFlowLogInsertQuery,
  appointmentsSummaryByDoctorQuery,
  appointmentsSummaryByLocationQuery,
  appointmentsSmsContextQuery,
  appointmentsUpdatePatientActionExpiryQuery,
} from "./appointments.queries";
import { PatientShortLinkService } from "../services/patient-short-link.service";
import type { PatientLinkAction } from "../services/patient-short-link.service";

interface AppointmentsCountRow {
  total_count: number;
}

/** MED-SCALE-001: o linie de agregare pentru dashboardul de retea. */
export interface AppointmentsSummaryRow {
  group_id: number | null;
  group_name: string;
  group_city: string | null;
  total: number;
  confirmed: number;
  pending: number;
  cancelled: number;
  checked_in: number;
}

interface AppointmentWriteRow {
  appointment_id: number;
}

interface AppointmentPatientActionRow extends AppointmentRepositoryRecord {
  patient_email: string | null;
  latest_email_message_id: number | null;
}

export class AppointmentsRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async listByFilters(clinicId: number, requestDto: AppointmentsListRequestDto): Promise<AppointmentsListRepositoryRow[]> {
    const pagination = resolvePagination(requestDto);
    const result = await this.databaseClient.query<AppointmentsListRepositoryRow>(appointmentsListByFiltersQuery, [
      clinicId,
      requestDto.appointment_id ?? null,
      requestDto.doctor_id ?? null,
      requestDto.patient_id ?? null,
      requestDto.appointment_status ?? null,
      requestDto.confirmation_status ?? null,
      requestDto.start_date_time_from ?? null,
      requestDto.start_date_time_to ?? null,
      pagination.limit,
      pagination.offset,
      requestDto.sort_by ?? "appointment_id",
      requestDto.sort_direction ?? "asc",
      requestDto.location_id ?? null,
    ]);

    return result.rows.map((row) => ({
      appointment_id: Number(row.appointment_id),
      doctor_id: Number(row.doctor_id),
      doctor_display_name: row.doctor_display_name,
      patient_id: Number(row.patient_id),
      patient_display_name: row.patient_display_name,
      appointment_status: row.appointment_status,
      confirmation_status: row.confirmation_status,
      start_date_time: String(row.start_date_time),
      end_date_time: String(row.end_date_time),
      appointment_notes: row.appointment_notes === null ? null : String(row.appointment_notes),
      checked_in_at: row.checked_in_at === null || row.checked_in_at === undefined ? null : String(row.checked_in_at),
      doctor_sheet_printed_at: row.doctor_sheet_printed_at === null || row.doctor_sheet_printed_at === undefined ? null : String(row.doctor_sheet_printed_at),
      services_total: Number(row.services_total ?? 0),
      paid_cash: Number(row.paid_cash ?? 0),
      paid_card: Number(row.paid_card ?? 0),
      paid_transfer: Number(row.paid_transfer ?? 0),
      paid_total: Number(row.paid_total ?? 0),
      results_saved_at: row.results_saved_at === null || row.results_saved_at === undefined ? null : String(row.results_saved_at),
      in_cabinet_at: row.in_cabinet_at === null || row.in_cabinet_at === undefined ? null : String(row.in_cabinet_at),
      consult_finalized_at: row.consult_finalized_at === null || row.consult_finalized_at === undefined ? null : String(row.consult_finalized_at),
      results_finalized_at: row.results_finalized_at === null || row.results_finalized_at === undefined ? null : String(row.results_finalized_at),
      paid_at: row.paid_at === null || row.paid_at === undefined ? null : String(row.paid_at),
      patient_confirmation_status: row.patient_confirmation_status,
      location_id: row.location_id === null || row.location_id === undefined ? null : Number(row.location_id),
      location_name: row.location_name ?? null,
      location_city: row.location_city ?? null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    }));
  }

  async countByFilters(clinicId: number, requestDto: AppointmentsListRequestDto): Promise<number> {
    const result = await this.databaseClient.query<AppointmentsCountRow>(appointmentsCountByFiltersQuery, [
      clinicId,
      requestDto.appointment_id ?? null,
      requestDto.doctor_id ?? null,
      requestDto.patient_id ?? null,
      requestDto.appointment_status ?? null,
      requestDto.confirmation_status ?? null,
      requestDto.start_date_time_from ?? null,
      requestDto.start_date_time_to ?? null,
      requestDto.location_id ?? null,
    ]);

    return Number(result.rows[0]?.total_count ?? 0);
  }

  async getByAppointmentIdAndClinicId(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentRepositoryRecord>(appointmentsGetByIdQuery, [appointmentId, clinicId]);

    if (result.rowCount === 0) {
      return null;
    }

    const row = result.rows[0];

    return this.mapAppointmentRecord(row);
  }

  async createAppointment(
    clinicId: number,
    requestDto: AppointmentsCreateRequestDto,
    patientActionToken: string,
    patientActionTokenExpiresAt: string,
    locationId: number | null = null,
  ): Promise<AppointmentRepositoryRecord> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsCreateInsertQuery, [
      clinicId,
      requestDto.doctor_id,
      requestDto.patient_id,
      requestDto.start_date_time,
      requestDto.end_date_time,
      requestDto.appointment_notes ?? null,
      "Programată",
      "Fără răspuns",
      patientActionToken,
      patientActionTokenExpiresAt,
      "pending",
      locationId,
    ]);

    return (await this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId)) as AppointmentRepositoryRecord;
  }

  async updateAppointment(
    appointmentId: number,
    clinicId: number,
    requestDto: AppointmentsUpdateRequestDto,
  ): Promise<AppointmentRepositoryRecord> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsUpdateQuery, [
      appointmentId,
      clinicId,
      requestDto.doctor_id,
      requestDto.patient_id,
      requestDto.start_date_time,
      requestDto.end_date_time,
      requestDto.appointment_notes ?? null,
    ]);

    return (await this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId)) as AppointmentRepositoryRecord;
  }

  async confirmAppointment(
    appointmentId: number,
    clinicId: number,
    confirmationStatus: ConfirmationStatus,
    appointmentStatus: AppointmentStatus,
  ): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsConfirmQuery, [
      appointmentId,
      clinicId,
      confirmationStatus,
      appointmentStatus,
    ]);

    // MED-GCAL-006A: UPDATE-ul este atomic; zero randuri = tranzitia a fost refuzata
    // (programarea este deja 'AnulatÄƒ'). Nu se acceseaza result.rows[0].
    if (result.rowCount === 0) {
      return null;
    }

    return this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId);
  }

  async hasOverlappingAppointment(checkDto: AppointmentOverlapCheckDto): Promise<boolean> {
    const result = await this.databaseClient.query<AppointmentsCountRow>(appointmentsOverlappingCountQuery, [
      checkDto.clinic_id,
      checkDto.doctor_id,
      checkDto.exclude_appointment_id ?? null,
      checkDto.start_date_time,
      checkDto.end_date_time,
    ]);

    return Number(result.rows[0]?.total_count ?? 0) > 0;
  }

  /**
   * MED-SMS-LINK-006: linkul scurt (cea mai scurta forma) pentru SMS-ul catre pacient.
   * Refolosim PatientShortLinkService, ca regulile de generare/deduplicare sa fie intr-un singur loc.
   */
  async buildPatientShortLink(clinicId: number, appointmentId: number, action: PatientLinkAction): Promise<string> {
    const shortLinkService = new PatientShortLinkService(this.databaseClient);

    return shortLinkService.buildShortLink(clinicId, appointmentId, action);
  }

  /** MED-SMS-FLOW-003: leaga expirarea linkului de noua ora dupa o reprogramare. */
  async updatePatientActionTokenExpiry(appointmentId: number, clinicId: number, expiresAt: string): Promise<number> {
    const result = await this.databaseClient.query(appointmentsUpdatePatientActionExpiryQuery, [
      appointmentId,
      clinicId,
      expiresAt,
    ]);

    return result.rowCount ?? 0;
  }

  /**
   * MED-SMS-LINK-007: contextul de adresa pentru SMS - clinica + LOCATIA programarii (nu adresa firmei).
   * Acelasi SQL ca in sms.worker, ca mesajul manual si cel automat sa aiba aceleasi date.
   */
  async getSmsContext(appointmentId: number, clinicId: number): Promise<{
    clinic_name: string | null;
    location_name: string | null;
    location_address: string | null;
    location_city: string | null;
  } | null> {
    const result = await this.databaseClient.query<{
      clinic_name: string | null;
      location_name: string | null;
      location_address: string | null;
      location_city: string | null;
    }>(appointmentsSmsContextQuery, [appointmentId, clinicId]);

    return result.rowCount === 0 ? null : result.rows[0];
  }

  async getByPatientActionToken(token: string): Promise<AppointmentPatientActionRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentPatientActionRow>(appointmentsGetByPatientActionTokenQuery, [token]);

    if (result.rowCount === 0) {
      return null;
    }

    const row = result.rows[0];

    return {
      ...this.mapAppointmentRecord(row),
      patient_email: row.patient_email === null ? null : String(row.patient_email),
      latest_email_message_id: row.latest_email_message_id === null ? null : Number(row.latest_email_message_id),
    };
  }

  async markPatientConfirmed(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsMarkPatientConfirmedQuery, [
      appointmentId,
      clinicId,
    ]);

    // MED-GCAL-006A: zero randuri = programarea este 'AnulatÄƒ' si confirmarea a fost refuzata.
    if (result.rowCount === 0) {
      return null;
    }

    return this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId);
  }

  async markPatientCancelled(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsMarkPatientCancelledQuery, [
      appointmentId,
      clinicId,
    ]);

    return (await this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId)) as AppointmentRepositoryRecord;
  }

  async markPatientRescheduleRequested(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsMarkPatientRescheduleRequestedQuery, [
      appointmentId,
      clinicId,
    ]);

    return (await this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId)) as AppointmentRepositoryRecord;
  }

  // MED-CHECKIN-001: sosirea pacientului in clinica (un click din agenda).
  async checkIn(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsCheckInQuery, [appointmentId, clinicId]);

    if (result.rowCount === 0) {
      return null;
    }

    return this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId);
  }

  async undoCheckIn(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsUndoCheckInQuery, [appointmentId, clinicId]);

    if (result.rowCount === 0) {
      return null;
    }

    return this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId);
  }

  // MED-OPERATIONAL-001: retine ca fisa de intrare a fost listata (o singura data).
  async markDoctorSheetPrinted(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsMarkDoctorSheetPrintedQuery, [
      appointmentId,
      clinicId,
    ]);

    if (result.rowCount === 0) {
      return null;
    }

    return this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId);
  }

  // MED-FLOW-001: medicul a preluat pacientul in cabinet.
  async startConsult(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsStartConsultQuery, [
      appointmentId,
      clinicId,
    ]);

    if (result.rowCount === 0) {
      return null;
    }

    return this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId);
  }

  async undoStartConsult(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsUndoStartConsultQuery, [
      appointmentId,
      clinicId,
    ]);

    if (result.rowCount === 0) {
      return null;
    }

    return this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId);
  }

  // MED-FLOW-001: consultatie inchisa si rezultat marcat final (de medic sau de receptie).
  async finalizeConsult(appointmentId: number, clinicId: number, userId: number | null): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsFinalizeConsultQuery, [
      appointmentId,
      clinicId,
      userId,
    ]);

    if (result.rowCount === 0) {
      return null;
    }

    return this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId);
  }

  async reopenConsult(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsReopenConsultQuery, [
      appointmentId,
      clinicId,
    ]);

    if (result.rowCount === 0) {
      return null;
    }

    return this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId);
  }

  // MED-FLOW-001: finalizarea programarii la incasare (permisa si cu plata partiala).
  async finalizeAppointment(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsFinalizeQuery, [
      appointmentId,
      clinicId,
    ]);

    if (result.rowCount === 0) {
      return null;
    }

    return this.getByAppointmentIdAndClinicId(result.rows[0].appointment_id, clinicId);
  }

  /**
   * MED-FLOW-004: anularea programarii din clinica. Zero randuri = programarea nu exista in
   * clinica respectiva (nu avem cum sa anulam ceva din alta clinica).
   */
  async cancelAppointment(appointmentId: number, clinicId: number): Promise<AppointmentRepositoryRecord | null> {
    const result = await this.databaseClient.query<AppointmentWriteRow>(appointmentsCancelByClinicQuery, [
      appointmentId,
      clinicId,
    ]);

    if (result.rowCount === 0) {
      return null;
    }

    return this.getByAppointmentIdAndClinicId(appointmentId, clinicId);
  }

  // MED-FLOW-003: jurnal pentru actiunile care schimba date medicale deja emise.
  async logFlow(
    clinicId: number,
    appointmentId: number,
    action: string,
    reason: string,
    userId: number | null,
  ): Promise<void> {
    await this.databaseClient.query(appointmentsFlowLogInsertQuery, [
      clinicId,
      appointmentId,
      action,
      reason.slice(0, 400),
      userId,
    ]);
  }

  private mapAppointmentRecord(row: AppointmentRepositoryRecord): AppointmentRepositoryRecord {
    return {
      appointment_id: Number(row.appointment_id),
      clinic_id: Number(row.clinic_id),
      doctor_id: Number(row.doctor_id),
      doctor_display_name: row.doctor_display_name,
      patient_id: Number(row.patient_id),
      patient_display_name: row.patient_display_name,
      appointment_status: row.appointment_status,
      confirmation_status: row.confirmation_status,
      start_date_time: String(row.start_date_time),
      end_date_time: String(row.end_date_time),
      appointment_notes: row.appointment_notes === null ? null : String(row.appointment_notes),
      checked_in_at: row.checked_in_at === null || row.checked_in_at === undefined ? null : String(row.checked_in_at),
      doctor_sheet_printed_at: row.doctor_sheet_printed_at === null || row.doctor_sheet_printed_at === undefined ? null : String(row.doctor_sheet_printed_at),
      in_cabinet_at: row.in_cabinet_at === null || row.in_cabinet_at === undefined ? null : String(row.in_cabinet_at),
      consult_finalized_at: row.consult_finalized_at === null || row.consult_finalized_at === undefined ? null : String(row.consult_finalized_at),
      results_finalized_at: row.results_finalized_at === null || row.results_finalized_at === undefined ? null : String(row.results_finalized_at),
      results_finalized_by_user_id: row.results_finalized_by_user_id === null || row.results_finalized_by_user_id === undefined ? null : Number(row.results_finalized_by_user_id),
      paid_at: row.paid_at === null || row.paid_at === undefined ? null : String(row.paid_at),
      patient_action_token: row.patient_action_token === null ? null : String(row.patient_action_token),
      patient_action_token_expires_at:
        row.patient_action_token_expires_at === null ? null : String(row.patient_action_token_expires_at),
      patient_confirmation_status: row.patient_confirmation_status,
      patient_confirmed_at: row.patient_confirmed_at === null ? null : String(row.patient_confirmed_at),
      patient_cancelled_at: row.patient_cancelled_at === null ? null : String(row.patient_cancelled_at),
      patient_reschedule_requested_at:
        row.patient_reschedule_requested_at === null ? null : String(row.patient_reschedule_requested_at),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  /** MED-SCALE-001: agregare pe locatii (dashboard de retea). */
  async summarizeByLocation(clinicId: number, from: string, to: string, doctorId: number | null = null): Promise<AppointmentsSummaryRow[]> {
    const result = await this.databaseClient.query<AppointmentsSummaryRow>(appointmentsSummaryByLocationQuery, [
      clinicId,
      from,
      to,
      doctorId,
    ]);

    return result.rows.map((row) => ({
      group_id: row.group_id === null || row.group_id === undefined ? null : Number(row.group_id),
      group_name: row.group_name,
      group_city: row.group_city === null || row.group_city === undefined ? null : String(row.group_city),
      total: Number(row.total),
      confirmed: Number(row.confirmed),
      pending: Number(row.pending),
      cancelled: Number(row.cancelled),
      checked_in: Number(row.checked_in),
    }));
  }

  /** MED-SCALE-001: agregare pe medici (dashboard de retea). */
  async summarizeByDoctor(clinicId: number, from: string, to: string, doctorId: number | null = null): Promise<AppointmentsSummaryRow[]> {
    const result = await this.databaseClient.query<AppointmentsSummaryRow>(appointmentsSummaryByDoctorQuery, [
      clinicId,
      from,
      to,
      doctorId,
    ]);

    return result.rows.map((row) => ({
      group_id: row.group_id === null || row.group_id === undefined ? null : Number(row.group_id),
      group_name: row.group_name,
      group_city: row.group_city === null || row.group_city === undefined ? null : String(row.group_city),
      total: Number(row.total),
      confirmed: Number(row.confirmed),
      pending: Number(row.pending),
      cancelled: Number(row.cancelled),
      checked_in: Number(row.checked_in),
    }));
  }
}

