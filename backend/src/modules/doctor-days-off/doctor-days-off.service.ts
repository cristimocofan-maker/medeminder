import type { AuthContext } from "../../shared/auth/auth.types";
import { AppException } from "../../shared/exceptions/app.exception";
import { ValidationException } from "../../shared/exceptions/validation.exception";
import { DoctorsNotFoundException } from "../doctors/errors/doctors-not-found.exception";
import { DoctorsRepository } from "../doctors/repositories/doctors.repository";
import { DoctorDaysOffRepository } from "./doctor-days-off.repository";
import type {
  DoctorDayOffCreateDto,
  DoctorDayOffDto,
  DoctorDaysOffListDto,
} from "./types/doctor-days-off.types";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const isValidIsoDate = (value: string): boolean => {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const todayIso = (): string => new Date().toISOString().slice(0, 10);

const addDaysIso = (dateIso: string, days: number): string =>
  new Date(Date.parse(`${dateIso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const MAX_RANGE_DAYS = 400;

const DEFAULT_DAY_OFF_NAME = "Concediu";

/**
 * MED-SCHED-OFF-001: zilele libere / de concediu alese de medic.
 *
 * Sursa (utilizator, 19.12.2026): „medicul trebuie sa selecteze zilele libere, sau de concediu
 * cand nu se fac programari”.
 *
 * O zi libera inchide medicul in TOATE locatiile si pentru agentul vocal (vezi
 * AppointmentAvailabilityService). Nu sterge programul recurent: doar ziua respectiva.
 */
export class DoctorDaysOffService {
  constructor(
    private readonly repository: DoctorDaysOffRepository,
    private readonly doctorsRepository: DoctorsRepository,
  ) {}

  async list(
    authContext: AuthContext,
    doctorId: number,
    fromParam?: string,
    toParam?: string,
  ): Promise<DoctorDaysOffListDto> {
    await this.ensureDoctorExists(authContext.clinic_id, doctorId);

    const from = fromParam ?? todayIso();
    const to = toParam ?? addDaysIso(from, 180);

    if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
      throw new ValidationException("Intervalul trebuie sa fie in format YYYY-MM-DD.", "from");
    }

    if (to < from) {
      throw new ValidationException("Data de sfarsit trebuie sa fie dupa data de inceput.", "to");
    }

    const zile = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

    if (zile > MAX_RANGE_DAYS) {
      throw new ValidationException(`Intervalul poate avea cel mult ${MAX_RANGE_DAYS} de zile.`, "to");
    }

    return {
      doctor_id: doctorId,
      from,
      to,
      days: await this.repository.listByDoctor(authContext.clinic_id, doctorId, from, to),
    };
  }

  async add(authContext: AuthContext, requestDto: DoctorDayOffCreateDto): Promise<DoctorDayOffDto> {
    const doctorId = Number(requestDto.doctor_id ?? 0);
    const dayDate = String(requestDto.day_date ?? "").trim();
    const nume = String(requestDto.name ?? DEFAULT_DAY_OFF_NAME).trim();

    if (!Number.isInteger(doctorId) || doctorId <= 0) {
      throw new ValidationException("doctor_id trebuie sa fie un medic valid.", "doctor_id");
    }

    if (!isValidIsoDate(dayDate)) {
      throw new ValidationException("day_date trebuie sa fie o data valida (YYYY-MM-DD).", "day_date");
    }

    if (nume === "") {
      throw new ValidationException("name trebuie sa descrie ziua (ex. „Concediu”, „Liber”).", "name");
    }

    if (nume.length > 160) {
      throw new ValidationException("name poate avea cel mult 160 de caractere.", "name");
    }

    await this.ensureDoctorExists(authContext.clinic_id, doctorId);

    return this.repository.upsert(authContext.clinic_id, doctorId, dayDate, nume);
  }

  async remove(authContext: AuthContext, doctorId: number, dayDate: string): Promise<{ removed: boolean }> {
    if (!isValidIsoDate(dayDate)) {
      throw new ValidationException("day_date trebuie sa fie o data valida (YYYY-MM-DD).", "day_date");
    }

    await this.ensureDoctorExists(authContext.clinic_id, doctorId);

    const removed = await this.repository.remove(authContext.clinic_id, doctorId, dayDate);

    return { removed };
  }

  /** Zilele libere ale medicului pe interval (set de date „YYYY-MM-DD”), pentru disponibilitate. */
  async listDayDates(clinicId: number, doctorId: number, fromIso: string, toIso: string): Promise<Set<string>> {
    const zile = await this.repository.listByDoctor(clinicId, doctorId, fromIso, toIso);

    return new Set(zile.map((zi) => zi.day_date));
  }

  private async ensureDoctorExists(clinicId: number, doctorId: number): Promise<void> {
    if (!Number.isInteger(doctorId) || doctorId <= 0) {
      throw new AppException(400, "VALIDATION_ERROR", "doctor_id invalid.", []);
    }

    const doctor = await this.doctorsRepository.getByDoctorIdAndClinicId(doctorId, clinicId);

    if (doctor === null) {
      throw new DoctorsNotFoundException();
    }
  }
}
