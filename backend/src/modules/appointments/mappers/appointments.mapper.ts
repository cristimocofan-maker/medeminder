import type { AppointmentsConfirmResponseDto } from "../dto/appointments-confirm.response.dto";
import type { AppointmentsCreateResponseDto } from "../dto/appointments-create.response.dto";
import type { AppointmentsGetByIdResponseDto } from "../dto/appointments-get-by-id.response.dto";
import type { AppointmentsListRequestDto } from "../dto/appointments-list.request.dto";
import type { AppointmentsListResponseDto } from "../dto/appointments-list.response.dto";
import type { AppointmentsUpdateResponseDto } from "../dto/appointments-update.response.dto";
import type { AppointmentRepositoryRecord, AppointmentsListRepositoryRow } from "../types/appointments.types";
import { deriveAppointmentStatus } from "../services/appointments-flow";

export class AppointmentsMapper {
  toAppointmentsListResponseDto(
    rows: AppointmentsListRepositoryRow[],
    totalCount: number,
    requestDto: AppointmentsListRequestDto,
  ): AppointmentsListResponseDto {
    return {
      items: rows.map((row) => ({
        appointment_id: row.appointment_id,
        doctor_id: row.doctor_id,
        doctor_display_name: row.doctor_display_name,
        patient_id: row.patient_id,
        patient_display_name: row.patient_display_name,
        location_id: row.location_id ?? null,
        location_name: row.location_name ?? null,
        location_city: row.location_city ?? null,
        appointment_status: deriveAppointmentStatus(row),
        confirmation_status: row.confirmation_status,
        start_date_time: row.start_date_time,
        end_date_time: row.end_date_time,
        appointment_notes: row.appointment_notes,
        checked_in_at: row.checked_in_at,
        doctor_sheet_printed_at: row.doctor_sheet_printed_at ?? null,
        services_total: Number(row.services_total ?? 0),
        paid_cash: Number(row.paid_cash ?? 0),
        paid_card: Number(row.paid_card ?? 0),
        paid_transfer: Number(row.paid_transfer ?? 0),
        paid_total: Number(row.paid_total ?? 0),
        results_saved_at: row.results_saved_at ?? null,
        in_cabinet_at: row.in_cabinet_at ?? null,
        consult_finalized_at: row.consult_finalized_at ?? null,
        results_finalized_at: row.results_finalized_at ?? null,
        paid_at: row.paid_at ?? null,
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
      total_count: totalCount,
      page: requestDto.page ?? 1,
      page_size: requestDto.page_size ?? 20,
    };
  }

  toAppointmentsGetByIdResponseDto(record: AppointmentRepositoryRecord): AppointmentsGetByIdResponseDto {
    return {
      appointment_id: record.appointment_id,
      doctor_id: record.doctor_id,
      doctor_display_name: record.doctor_display_name,
      patient_id: record.patient_id,
      patient_display_name: record.patient_display_name,
      appointment_status: deriveAppointmentStatus(record),
      confirmation_status: record.confirmation_status,
      start_date_time: record.start_date_time,
      end_date_time: record.end_date_time,
      appointment_notes: record.appointment_notes,
      checked_in_at: record.checked_in_at,
      doctor_sheet_printed_at: record.doctor_sheet_printed_at ?? null,
      in_cabinet_at: record.in_cabinet_at ?? null,
      consult_finalized_at: record.consult_finalized_at ?? null,
      results_finalized_at: record.results_finalized_at ?? null,
      results_finalized_by_user_id: record.results_finalized_by_user_id ?? null,
      paid_at: record.paid_at ?? null,
      created_at: record.created_at,
      updated_at: record.updated_at,
    };
  }

  toAppointmentsCreateResponseDto(record: AppointmentRepositoryRecord): AppointmentsCreateResponseDto {
    return this.toAppointmentsGetByIdResponseDto(record);
  }

  toAppointmentsUpdateResponseDto(record: AppointmentRepositoryRecord): AppointmentsUpdateResponseDto {
    return this.toAppointmentsGetByIdResponseDto(record);
  }

  toAppointmentsConfirmResponseDto(record: AppointmentRepositoryRecord): AppointmentsConfirmResponseDto {
    return this.toAppointmentsGetByIdResponseDto(record);
  }
}