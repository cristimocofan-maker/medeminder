import type { NextFunction, Request, Response } from "express";
import { extractAuthContext } from "../../../shared/auth/auth.context";
import { buildSuccessResponse } from "../../../shared/types/api-response.types";
import { APPOINTMENT_HOLD_REQUEST_KEY_HEADER } from "../constants/appointment-holds.constants";
import type { AppointmentHoldResponseDto } from "../dto/appointment-hold.response.dto";
import { AppointmentHoldsService } from "../services/appointment-holds.service";
import { AppointmentHoldsValidator } from "../validators/appointment-holds.validator";

export class AppointmentHoldsController {
  constructor(
    private readonly appointmentHoldsService: AppointmentHoldsService,
    private readonly appointmentHoldsValidator: AppointmentHoldsValidator,
  ) {}

  async createHold(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const requestKey = this.appointmentHoldsValidator.validateRequestKey(request.header(APPOINTMENT_HOLD_REQUEST_KEY_HEADER));
      const payload = this.appointmentHoldsValidator.validateCreateRequest(request.body);

      const result = await this.appointmentHoldsService.createHold(authContext, requestKey, payload);

      response
        .status(result.reused ? 200 : 201)
        .json(
          buildSuccessResponse<AppointmentHoldResponseDto>(
            this.appointmentHoldsService.toResponseDto(result.hold),
            response.locals.requestId as string,
          ),
        );
    } catch (error) {
      next(error);
    }
  }

  async extendHold(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const holdId = this.appointmentHoldsValidator.validateHoldId(request.params.hold_id);

      const hold = await this.appointmentHoldsService.extendHold(authContext, holdId);

      response
        .status(200)
        .json(buildSuccessResponse(this.appointmentHoldsService.toResponseDto(hold), response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async releaseHold(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const holdId = this.appointmentHoldsValidator.validateHoldId(request.params.hold_id);

      const hold = await this.appointmentHoldsService.releaseHold(authContext, holdId);

      response
        .status(200)
        .json(buildSuccessResponse(this.appointmentHoldsService.toResponseDto(hold), response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async listActiveHolds(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const query = this.appointmentHoldsValidator.validateListRequest(request.query as Record<string, unknown>);

      const holds = await this.appointmentHoldsService.listActiveHolds(
        authContext,
        query.doctor_id,
        query.date_from,
        query.date_to,
      );

      response
        .status(200)
        .json(
          buildSuccessResponse(
            { items: holds.map((hold) => this.appointmentHoldsService.toResponseDto(hold)) },
            response.locals.requestId as string,
          ),
        );
    } catch (error) {
      next(error);
    }
  }
}
