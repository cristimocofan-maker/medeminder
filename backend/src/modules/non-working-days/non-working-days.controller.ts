import type { NextFunction, Request, Response } from "express";
import { extractAuthContext } from "../../shared/auth/auth.context";
import { buildSuccessResponse } from "../../shared/types/api-response.types";
import type { NonWorkingDaysService } from "./non-working-days.service";
import type { NonWorkingDayCreateDto } from "./types/non-working-days.types";

/** MED-SCHED-NWD-001: zilele nelucratoare ale clinicii (sarbatori legale + inchideri). */
export class NonWorkingDaysController {
  constructor(private readonly service: NonWorkingDaysService) {}

  async list(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const from = typeof request.query.from === "string" ? request.query.from : undefined;
      const to = typeof request.query.to === "string" ? request.query.to : undefined;
      const result = await this.service.list(authContext, from, to);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async create(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const result = await this.service.create(authContext, request.body as NonWorkingDayCreateDto);

      response.status(201).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async remove(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const result = await this.service.remove(authContext, Number(request.params.nonWorkingDayId));

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }
}
