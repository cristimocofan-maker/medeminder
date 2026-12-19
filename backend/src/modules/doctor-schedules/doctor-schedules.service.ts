import type { AuthContext } from "../../shared/auth/auth.types";
import { AppException } from "../../shared/exceptions/app.exception";
import { DoctorsNotFoundException } from "../doctors/errors/doctors-not-found.exception";
import { DoctorsRepository } from "../doctors/repositories/doctors.repository";
import type { CreateOrUpdateDoctorScheduleDto } from "./dto/create-or-update-doctor-schedule.dto";
import type { DoctorScheduleDayResponseDto, DoctorSchedulesResponseDto } from "./dto/doctor-schedule-response.dto";
import {
  describeScheduleRecurrenceRo,
  firstConflictDateIso,
  MIXED_LOCATION_MIN_GAP_MINUTES,
  weekdayNameRo,
} from "./doctor-schedules.recurrence";
import { DoctorSchedulesRepository } from "./doctor-schedules.repository";

/** "2027-04-12" -> "12.04.2027" */
const formatIsoDateRo = (dateIso: string): string => {
  const [an, luna, zi] = dateIso.split("-");

  return `${zi}.${luna}.${an}`;
};

/** "08:30" -> 510 */
const toMinutes = (value: string): number => {
  const [hours, minutes] = value.split(":").map(Number);

  return hours * 60 + minutes;
};

export class DoctorSchedulesService {
  constructor(
    private readonly doctorSchedulesRepository: DoctorSchedulesRepository,
    private readonly doctorsRepository: DoctorsRepository,
  ) {}

  /**
   * MED-AGENDA-001: fereastra de lucru pentru grila agendei — pe zilele saptamanii, din
   * programul recurent. Se foloseste ca grila sa arate doar orele in care exista program.
   */
  async getWorkingWindow(
    authContext: AuthContext,
    doctorId: number | null,
  ): Promise<{
    days: Array<{ weekday: number; start_minutes: number; end_minutes: number }>;
    start_minutes: number;
    end_minutes: number;
  }> {
    if (doctorId !== null) {
      await this.ensureDoctorExists(authContext.clinic_id, doctorId);
    }

    const rows = await this.doctorSchedulesRepository.getWorkingWindow(authContext.clinic_id, doctorId);
    const days = rows.map((row) => ({
      weekday: row.weekday,
      start_minutes: toMinutes(row.start_time),
      end_minutes: toMinutes(row.end_time),
    }));

    return {
      days,
      start_minutes: days.length === 0 ? 0 : Math.min(...days.map((day) => day.start_minutes)),
      end_minutes: days.length === 0 ? 0 : Math.max(...days.map((day) => day.end_minutes)),
    };
  }

  async getDoctorSchedules(
    authContext: AuthContext,
    doctorId: number,
    locationId?: number,
  ): Promise<DoctorSchedulesResponseDto> {
    await this.ensureDoctorExists(authContext.clinic_id, doctorId);

    if (locationId !== undefined) {
      await this.ensureLocationExists(authContext.clinic_id, locationId);
    }

    return {
      doctor_id: doctorId,
      schedules: await this.doctorSchedulesRepository.getByDoctorIdAndClinicId(
        authContext.clinic_id,
        doctorId,
        locationId,
      ),
    };
  }

  async upsertDoctorSchedule(
    authContext: AuthContext,
    doctorId: number,
    weekday: number,
    requestDto: CreateOrUpdateDoctorScheduleDto,
  ): Promise<DoctorScheduleDayResponseDto> {
    await this.ensureDoctorExists(authContext.clinic_id, doctorId);
    await this.ensureLocationExists(authContext.clinic_id, requestDto.location_id);

    // MED-SCHED-REC-002: acelasi medic nu poate avea program, in aceeasi zi a saptamanii, in doua
    // locatii care cad in aceleasi zile calendaristice (sursa: cererea utilizatorului din 19.12.2026:
    // „pot sa fie la aceleasi ore dar cu siguranta nu si in aceeasi zi”).
    if (requestDto.is_active === true) {
      await this.assertNoSameDayConflict(authContext.clinic_id, doctorId, weekday, requestDto);
    }

    return this.doctorSchedulesRepository.upsertByDoctorIdAndWeekday(
      authContext.clinic_id,
      doctorId,
      weekday,
      requestDto,
    );
  }

  private async assertNoSameDayConflict(
    clinicId: number,
    doctorId: number,
    weekday: number,
    requestDto: CreateOrUpdateDoctorScheduleDto,
  ): Promise<void> {
    const existente = await this.doctorSchedulesRepository.getByDoctorIdAndClinicId(clinicId, doctorId);

    const conflict = existente
      .filter((program) => program.is_active === true && program.location_id !== requestDto.location_id)
      .map((program) => ({
        program,
        data: firstConflictDateIso(program, { ...requestDto, weekday, is_active: requestDto.is_active }),
      }))
      .find((intrare) => intrare.data !== null);

    if (conflict === undefined) {
      return;
    }

    const numeLocatie = await this.doctorSchedulesRepository.locationName(clinicId, conflict.program.location_id);
    const mesaj =
      `Medicul are deja program ${weekdayNameRo(weekday)} la locația „${numeLocatie ?? `#${conflict.program.location_id}`}” ` +
      `(${conflict.program.start_time}–${conflict.program.end_time}, ${describeScheduleRecurrenceRo(conflict.program)}) ` +
      `care se suprapune pe aceeași zi (prima suprapunere: ${formatIsoDateRo(conflict.data as string)}). ` +
      `Un medic poate lucra în două locații în aceeași zi doar cu cel puțin ${MIXED_LOCATION_MIN_GAP_MINUTES} de minute ` +
      `între programe; modifică orele sau recurența, ori șterge mai întâi acea zi.`;

    throw new AppException(409, "SCHEDULE_CONFLICT", mesaj, [
      { field: "weekday", error_code: "SCHEDULE_CONFLICT", message: mesaj },
    ]);
  }

  async deleteDoctorSchedule(
    authContext: AuthContext,
    doctorId: number,
    weekday: number,
    locationId: number,
  ): Promise<{ removed: boolean }> {
    await this.ensureDoctorExists(authContext.clinic_id, doctorId);

    const removed = await this.doctorSchedulesRepository.deleteByDoctorWeekdayAndLocation(
      authContext.clinic_id,
      doctorId,
      weekday,
      locationId,
    );

    return { removed };
  }

  private async ensureLocationExists(clinicId: number, locationId: number): Promise<void> {
    const exista = await this.doctorSchedulesRepository.locationBelongsToClinic(clinicId, locationId);

    if (!exista) {
      throw new AppException(404, "LOCATION_NOT_FOUND", "Locatia nu exista in clinica.", []);
    }
  }

  private async ensureDoctorExists(clinicId: number, doctorId: number): Promise<void> {
    const doctor = await this.doctorsRepository.getByDoctorIdAndClinicId(doctorId, clinicId);

    if (doctor === null) {
      throw new DoctorsNotFoundException();
    }
  }
}