import type { NextFunction, Request, Response } from "express";
import { extractAuthContext } from "../../shared/auth/auth.context";
import { canEditDoctorSchedule } from "../../shared/auth/clinic-role";
import { AppException } from "../../shared/exceptions/app.exception";
import { InvalidIdException } from "../../shared/exceptions/invalid-id.exception";
import { buildSuccessResponse } from "../../shared/types/api-response.types";
import type { DoctorDaysOffService } from "./doctor-days-off.service";
import type { DoctorDayOffCreateDto } from "./types/doctor-days-off.types";

/** MED-SCHED-OFF-001: zilele libere / de concediu ale medicului. */
export class DoctorDaysOffController {
  constructor(private readonly service: DoctorDaysOffService) {}

  async list(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const doctorId = Number(request.params.doctor_id);

      if (!Number.isInteger(doctorId) || doctorId <= 0) {
        throw new InvalidIdException(undefined, "doctor_id");
      }

      const from = typeof request.query.from === "string" ? request.query.from : undefined;
      const to = typeof request.query.to === "string" ? request.query.to : undefined;
      const result = await this.service.list(authContext, doctorId, from, to);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async add(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const doctorIdCerut = Number((request.body as DoctorDayOffCreateDto | undefined)?.doctor_id ?? 0);

      // MED-RBAC-004: medicul isi poate marca zilele libere doar pe propriul program.
      if (!canEditDoctorSchedule(authContext, doctorIdCerut)) {
        throw new AppException(
          403,
          "FORBIDDEN",
          "Zilele libere ale altui medic nu pot fi modificate din contul de medic.",
          [],
        );
      }

      const result = await this.service.add(authContext, request.body as DoctorDayOffCreateDto);

      response.status(201).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async remove(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const doctorId = Number(request.params.doctor_id);

      if (!Number.isInteger(doctorId) || doctorId <= 0) {
        throw new InvalidIdException(undefined, "doctor_id");
      }

      // MED-RBAC-004: medicul isi poate scoate zilele libere doar de pe propriul program.
      if (!canEditDoctorSchedule(authContext, doctorId)) {
        throw new AppException(
          403,
          "FORBIDDEN",
          "Zilele libere ale altui medic nu pot fi modificate din contul de medic.",
          [],
        );
      }

      const result = await this.service.remove(authContext, doctorId, String(request.params.day_date ?? ""));

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }
}
