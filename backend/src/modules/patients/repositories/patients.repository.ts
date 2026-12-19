import { resolvePagination } from "../../../shared/pagination/pagination.utils";
import type { DatabaseClient } from "../../../shared/types/database.types";
import type { PatientsCreateRequestDto } from "../dto/patients-create.request.dto";
import type { PatientsListRequestDto } from "../dto/patients-list.request.dto";
import type { PatientsUpdateRequestDto } from "../dto/patients-update.request.dto";
import type { PatientSex } from "../patient-demographics";
import type { PatientRepositoryRecord, PatientsListRepositoryRow } from "../types/patients.types";
import {
  patientsByClinicIdAndPhoneQuery,
  patientsDuplicatesQuery,
  patientsCountByFiltersQuery,
  patientsCreateInsertQuery,
  patientsGetByIdQuery,
  patientsListByFiltersQuery,
  patientsUpdateQuery,
  patientsUpdateEmailQuery,
} from "./patients.queries";

interface PatientsCountRow {
  total_count: number;
}

/** MED-SCALE-001: pregateste parametrii pentru cautarea dupa nume / telefon / CNP. */
const buildPatientSearchParams = (
  search: string | undefined,
): { namePattern: string | null; phonePattern: string | null; exactValue: string | null } => {
  const term = (search ?? "").trim();

  if (term.length < 2) {
    return { namePattern: null, phonePattern: null, exactValue: null };
  }

  const digits = term.replace(/[^0-9]/g, "");

  return {
    namePattern: `%${term}%`,
    phonePattern: digits.length >= 3 ? `%${digits}%` : null,
    exactValue: term,
  };
};

interface PersistedPatientDemographics {
  birth_date: string | null;
  cnp: string | null;
  city: string | null;
  sex: PatientSex | null;
}

/**
 * MED-VOICE-E2E-004E - datele minime pentru crearea unui pacient.
 * cnp/city devin optionale pentru ca fluxul vocal nu le colecteaza.
 */
export type PatientsCreateInput = Omit<PatientsCreateRequestDto, "cnp" | "city"> & {
  cnp?: string | null;
  city?: string | null;
};

export class PatientsRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async listByFilters(clinicId: number, requestDto: PatientsListRequestDto): Promise<PatientsListRepositoryRow[]> {
    const pagination = resolvePagination(requestDto);
    const { namePattern, phonePattern, exactValue } = buildPatientSearchParams(requestDto.search);
    const result = await this.databaseClient.query<PatientsListRepositoryRow>(patientsListByFiltersQuery, [
      clinicId,
      requestDto.patient_id ?? null,
      requestDto.is_active ?? null,
      pagination.limit,
      pagination.offset,
      requestDto.sort_by ?? "patient_id",
      requestDto.sort_direction ?? "asc",
      namePattern,
      phonePattern,
      exactValue,
    ]);

    return result.rows.map((row) => ({
      patient_id: Number(row.patient_id),
      patient_display_name: row.patient_display_name,
      cnp: row.cnp === null ? null : String(row.cnp),
      sex: row.sex === null ? null : row.sex,
      birth_date: row.birth_date === null ? null : String(row.birth_date),
      city: row.city === null ? null : String(row.city),
      phone_number: row.phone_number,
      email: row.email === null ? null : String(row.email),
      is_active: Boolean(row.is_active),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    }));
  }

  async countByFilters(clinicId: number, requestDto: PatientsListRequestDto): Promise<number> {
    const { namePattern, phonePattern, exactValue } = buildPatientSearchParams(requestDto.search);
    const result = await this.databaseClient.query<PatientsCountRow>(patientsCountByFiltersQuery, [
      clinicId,
      requestDto.patient_id ?? null,
      requestDto.is_active ?? null,
      namePattern,
      phonePattern,
      exactValue,
    ]);

    return Number(result.rows[0]?.total_count ?? 0);
  }

  async getByPatientIdAndClinicId(patientId: number, clinicId: number): Promise<PatientRepositoryRecord | null> {
    const result = await this.databaseClient.query<PatientRepositoryRecord>(patientsGetByIdQuery, [patientId, clinicId]);

    if (result.rowCount === 0) {
      return null;
    }

    const row = result.rows[0];

    return {
      patient_id: Number(row.patient_id),
      clinic_id: Number(row.clinic_id),
      patient_display_name: row.patient_display_name,
      cnp: row.cnp === null ? null : String(row.cnp),
      sex: row.sex === null ? null : row.sex,
      birth_date: row.birth_date === null ? null : String(row.birth_date),
      city: row.city === null ? null : String(row.city),
      phone_number: row.phone_number,
      email: row.email === null ? null : String(row.email),
      blood_type: row.blood_type === null ? null : String(row.blood_type),
      allergies: row.allergies === null ? null : String(row.allergies),
      chronic_conditions: row.chronic_conditions === null ? null : String(row.chronic_conditions),
      current_medication: row.current_medication === null ? null : String(row.current_medication),
      notes: row.notes === null ? null : String(row.notes),
      is_active: Boolean(row.is_active),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  /**
   * MED-VOICE-E2E-004E - pacientii activi ai clinicii cu acelasi telefon
   * (comparatie pe ultimele 9 cifre, ca in fluxul vocal). Maxim 2 randuri.
   */
  async getByClinicIdAndPhoneNumber(clinicId: number, phoneNumber: string): Promise<PatientRepositoryRecord[]> {
    const result = await this.databaseClient.query<PatientRepositoryRecord>(patientsByClinicIdAndPhoneQuery, [
      clinicId,
      phoneNumber,
    ]);

    return result.rows.map((row) => ({
      patient_id: Number(row.patient_id),
      clinic_id: Number(row.clinic_id),
      patient_display_name: row.patient_display_name,
      cnp: row.cnp === null ? null : String(row.cnp),
      sex: row.sex === null ? null : row.sex,
      birth_date: row.birth_date === null ? null : String(row.birth_date),
      city: row.city === null ? null : String(row.city),
      phone_number: row.phone_number,
      email: row.email === null ? null : String(row.email),
      blood_type: row.blood_type === null ? null : String(row.blood_type),
      allergies: row.allergies === null ? null : String(row.allergies),
      chronic_conditions: row.chronic_conditions === null ? null : String(row.chronic_conditions),
      current_medication: row.current_medication === null ? null : String(row.current_medication),
      notes: row.notes === null ? null : String(row.notes),
      is_active: Boolean(row.is_active),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    }));
  }

  /**
   * MED-DEDUPE-001: pacientul existent cu acelasi CNP sau cu acelasi telefon
   * (ultimele 9 cifre). Folosit inainte de creare/modificare, ca sa nu apara dubluri.
   */
  async findDuplicates(
    clinicId: number,
    cnp: string,
    phoneNumber: string,
    excludePatientId: number | null,
  ): Promise<Array<{ patient_id: number; patient_display_name: string }>> {
    const result = await this.databaseClient.query<{
      patient_id: number;
      patient_display_name: string;
    }>(patientsDuplicatesQuery, [clinicId, cnp, phoneNumber, excludePatientId]);

    return result.rows.map((row) => ({
      patient_id: Number(row.patient_id),
      patient_display_name: String(row.patient_display_name),
    }));
  }

  async createPatient(
    clinicId: number,
    requestDto: PatientsCreateInput,
    demographics: PersistedPatientDemographics | null,
  ): Promise<PatientRepositoryRecord> {
    const result = await this.databaseClient.query<PatientRepositoryRecord>(patientsCreateInsertQuery, [
      clinicId,
      requestDto.patient_display_name,
      demographics?.cnp ?? null,
      demographics?.sex ?? null,
      demographics?.birth_date ?? null,
      demographics?.city ?? null,
      requestDto.phone_number,
      requestDto.email ?? null,
      requestDto.blood_type ?? null,
      requestDto.allergies ?? null,
      requestDto.chronic_conditions ?? null,
      requestDto.current_medication ?? null,
      requestDto.notes ?? null,
      requestDto.is_active,
    ]);

    const row = result.rows[0];

    return {
      patient_id: Number(row.patient_id),
      clinic_id: Number(row.clinic_id),
      patient_display_name: row.patient_display_name,
      cnp: row.cnp === null ? null : String(row.cnp),
      sex: row.sex === null ? null : row.sex,
      birth_date: row.birth_date === null ? null : String(row.birth_date),
      city: row.city === null ? null : String(row.city),
      phone_number: row.phone_number,
      email: row.email === null ? null : String(row.email),
      blood_type: row.blood_type === null ? null : String(row.blood_type),
      allergies: row.allergies === null ? null : String(row.allergies),
      chronic_conditions: row.chronic_conditions === null ? null : String(row.chronic_conditions),
      current_medication: row.current_medication === null ? null : String(row.current_medication),
      notes: row.notes === null ? null : String(row.notes),
      is_active: Boolean(row.is_active),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  async updatePatient(
    patientId: number,
    clinicId: number,
    requestDto: PatientsUpdateRequestDto,
    demographics: PersistedPatientDemographics,
  ): Promise<PatientRepositoryRecord> {
    const result = await this.databaseClient.query<PatientRepositoryRecord>(patientsUpdateQuery, [
      patientId,
      clinicId,
      requestDto.patient_display_name,
      demographics.cnp,
      demographics.sex,
      demographics.birth_date,
      demographics.city,
      requestDto.phone_number,
      requestDto.email ?? null,
      requestDto.blood_type ?? null,
      requestDto.allergies ?? null,
      requestDto.chronic_conditions ?? null,
      requestDto.current_medication ?? null,
      requestDto.notes ?? null,
      requestDto.is_active,
    ]);

    const row = result.rows[0];

    return {
      patient_id: Number(row.patient_id),
      clinic_id: Number(row.clinic_id),
      patient_display_name: row.patient_display_name,
      cnp: row.cnp === null ? null : String(row.cnp),
      sex: row.sex === null ? null : row.sex,
      birth_date: row.birth_date === null ? null : String(row.birth_date),
      city: row.city === null ? null : String(row.city),
      phone_number: row.phone_number,
      email: row.email === null ? null : String(row.email),
      blood_type: row.blood_type === null ? null : String(row.blood_type),
      allergies: row.allergies === null ? null : String(row.allergies),
      chronic_conditions: row.chronic_conditions === null ? null : String(row.chronic_conditions),
      current_medication: row.current_medication === null ? null : String(row.current_medication),
      notes: row.notes === null ? null : String(row.notes),
      is_active: Boolean(row.is_active),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  /** MED-VISIT-SERVICES-001: seteaza doar emailul, fara validare de CNP. */
  async updatePatientEmail(patientId: number, clinicId: number, email: string | null): Promise<{ patient_id: number; email: string | null } | null> {
    const result = await this.databaseClient.query<{ patient_id: number | string; email: string | null }>(
      patientsUpdateEmailQuery,
      [patientId, clinicId, email],
    );
    const row = result.rows[0];

    if (row === undefined) {
      return null;
    }

    return { patient_id: Number(row.patient_id), email: row.email };
  }
}