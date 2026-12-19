import type { NextFunction, Request, Response } from "express";
import { extractAuthContext } from "../../shared/auth/auth.context";
import { canEditDoctorSchedule } from "../../shared/auth/clinic-role";
import { AppException } from "../../shared/exceptions/app.exception";
import { InvalidIdException } from "../../shared/exceptions/invalid-id.exception";
import { ValidationException } from "../../shared/exceptions/validation.exception";
import { buildSuccessResponse } from "../../shared/types/api-response.types";
import type { CreateOrUpdateDoctorScheduleDto } from "./dto/create-or-update-doctor-schedule.dto";
import type { DoctorScheduleDayResponseDto, DoctorSchedulesResponseDto } from "./dto/doctor-schedule-response.dto";
import { isoWeekdayOfIsoDate, weekdayNameRo } from "./doctor-schedules.recurrence";
import { DoctorSchedulesService } from "./doctor-schedules.service";

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const parseTimeToMinutes = (value: string): number => {
  const [hours, minutes] = value.split(":").map(Number);

  return hours * 60 + minutes;
};

const isValidIsoDate = (value: string): boolean => {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export class DoctorSchedulesController {
  constructor(private readonly doctorSchedulesService: DoctorSchedulesService) {}

  /** MED-AGENDA-001: fereastra de lucru pentru grila agendei (toata clinica sau un medic). */
  async doctorSchedulesGetWorkingWindow(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const doctorQuery = request.query.doctor_id;
      const doctorId = doctorQuery === undefined || String(doctorQuery).trim() === "" ? null : Number(doctorQuery);

      if (doctorId !== null && (!Number.isInteger(doctorId) || doctorId <= 0)) {
        throw new InvalidIdException(undefined, "doctor_id");
      }

      const result = await this.doctorSchedulesService.getWorkingWindow(authContext, doctorId);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async doctorSchedulesGetByDoctorId(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const doctorId = Number(request.params.doctor_id);

      this.validateDoctorId(doctorId);

      const locationQuery = request.query.location_id;
      const locationId = locationQuery === undefined ? undefined : Number(locationQuery);

      if (locationId !== undefined && (!Number.isInteger(locationId) || locationId <= 0)) {
        throw new InvalidIdException(undefined, "location_id");
      }

      const result: DoctorSchedulesResponseDto = await this.doctorSchedulesService.getDoctorSchedules(
        authContext,
        doctorId,
        locationId,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async doctorSchedulesPutByDoctorIdAndWeekday(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const doctorId = Number(request.params.doctor_id);
      const weekday = Number(request.params.weekday);
      const requestDto: CreateOrUpdateDoctorScheduleDto = request.body;

      this.validateDoctorId(doctorId);
      this.validateWeekday(weekday);
      this.validateRequest(requestDto, weekday);
      this.ensurePoateModificaProgramul(authContext, doctorId);

      const result: DoctorScheduleDayResponseDto = await this.doctorSchedulesService.upsertDoctorSchedule(
        authContext,
        doctorId,
        weekday,
        requestDto,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** Sterge programul unui medic pentru o zi si o locatie (cand nu mai lucreaza acolo). */
  async doctorSchedulesDelete(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const doctorId = Number(request.params.doctor_id);
      const weekday = Number(request.params.weekday);
      const locationId = Number(request.params.location_id);

      this.validateDoctorId(doctorId);
      this.validateWeekday(weekday);

      if (!Number.isInteger(locationId) || locationId <= 0) {
        throw new InvalidIdException(undefined, "location_id");
      }

      this.ensurePoateModificaProgramul(authContext, doctorId);

      const result = await this.doctorSchedulesService.deleteDoctorSchedule(
        authContext,
        doctorId,
        weekday,
        locationId,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  private validateDoctorId(doctorId: number): void {
    if (!Number.isInteger(doctorId) || doctorId <= 0) {
      throw new InvalidIdException(undefined, "doctor_id");
    }
  }

  /** MED-RBAC-004: medicul isi modifica doar propriul program; managerul/platforma, pe oricare. */
  private ensurePoateModificaProgramul(authContext: { user_role_label: string; doctor_id?: number | null; is_super_admin?: boolean }, doctorId: number): void {
    if (!canEditDoctorSchedule(authContext, doctorId)) {
      throw new AppException(
        403,
        "FORBIDDEN",
        "Programul altui medic nu poate fi modificat din contul de medic. Intră cu contul managerului clinicii.",
        [],
      );
    }
  }

  private validateWeekday(weekday: number): void {
    if (!Number.isInteger(weekday)) {
      throw new InvalidIdException(undefined, "weekday");
    }

    if (weekday < 1 || weekday > 7) {
      throw new ValidationException("weekday trebuie să fie între 1 și 7.", "weekday");
    }
  }

  private validateRequest(requestDto: CreateOrUpdateDoctorScheduleDto, weekday: number): void {
    if (!Number.isInteger(requestDto.location_id) || requestDto.location_id <= 0) {
      throw new ValidationException("location_id trebuie sa fie o locatie valida a clinicii.", "location_id");
    }

    if (!TIME_PATTERN.test(requestDto.start_time)) {
      throw new ValidationException("start_time trebuie să fie în format HH:mm.", "start_time");
    }

    if (!TIME_PATTERN.test(requestDto.end_time)) {
      throw new ValidationException("end_time trebuie să fie în format HH:mm.", "end_time");
    }

    if (
      !Number.isInteger(requestDto.appointment_duration_minutes) ||
      requestDto.appointment_duration_minutes <= 0
    ) {
      throw new ValidationException(
        "appointment_duration_minutes trebuie să fie un număr întreg mai mare decât 0.",
        "appointment_duration_minutes",
      );
    }

    if (typeof requestDto.is_active !== "boolean") {
      throw new ValidationException("is_active trebuie să fie boolean.", "is_active");
    }

    if (parseTimeToMinutes(requestDto.end_time) <= parseTimeToMinutes(requestDto.start_time)) {
      throw new ValidationException("end_time trebuie să fie după start_time.", "end_time");
    }

    // MED-SCHED-REC-001: recurenta (saptamanal / din N in N saptamani / lunar).
    const weeks = requestDto.recurrence_weeks === undefined ? 1 : Number(requestDto.recurrence_weeks);

    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) {
      throw new ValidationException(
        "recurrence_weeks trebuie să fie un număr întreg între 1 și 12.",
        "recurrence_weeks",
      );
    }

    const monthWeek =
      requestDto.recurrence_month_week === undefined || requestDto.recurrence_month_week === null
        ? null
        : Number(requestDto.recurrence_month_week);

    if (monthWeek !== null) {
      if (!Number.isInteger(monthWeek) || monthWeek < 1 || monthWeek > 5) {
        throw new ValidationException(
          "recurrence_month_week trebuie să fie între 1 și 4 (a N-a zi din lună) sau 5 (ultima).",
          "recurrence_month_week",
        );
      }

      if (weeks > 1) {
        throw new ValidationException(
          "Regula lunară nu se poate combina cu „din N în N săptămâni”.",
          "recurrence_month_week",
        );
      }
    }

    const anchorRaw = requestDto.recurrence_anchor_date;
    const anchor = anchorRaw === undefined || anchorRaw === null ? null : String(anchorRaw).trim();

    if (anchor !== null && anchor !== "") {
      if (!isValidIsoDate(anchor)) {
        throw new ValidationException(
          "recurrence_anchor_date trebuie să fie o dată validă (YYYY-MM-DD).",
          "recurrence_anchor_date",
        );
      }

      if (isoWeekdayOfIsoDate(anchor) !== weekday) {
        throw new ValidationException(
          `Data de început (${anchor}) trebuie să cadă într-o zi de ${weekdayNameRo(weekday)}.`,
          "recurrence_anchor_date",
        );
      }
    } else if (weeks > 1) {
      throw new ValidationException(
        "Pentru „din N în N săptămâni” este obligatorie data primei apariții (recurrence_anchor_date).",
        "recurrence_anchor_date",
      );
    }

    // valorile normalizate ajung in service/repository (fara siruri goale)
    requestDto.recurrence_weeks = weeks;
    requestDto.recurrence_month_week = monthWeek;
    requestDto.recurrence_anchor_date = anchor === null || anchor === "" ? null : anchor;
  }
}