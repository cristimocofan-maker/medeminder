import type { NextFunction, Request, Response } from "express";
import { extractAuthContext } from "../../shared/auth/auth.context";
import { buildSuccessResponse } from "../../shared/types/api-response.types";
import type { MedsoftBusyQueryService } from "./medsoft-busy.service";

const dateOrDefault = (value: unknown, fallback: string): string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback;

/** MED-SLOT-006: blocurile ocupate din MedSoft, pentru agenda clinicii (doar citire). */
export class MedsoftBusyController {
  constructor(private readonly service: MedsoftBusyQueryService) {}

  async list(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const auth = extractAuthContext(request);
      const azi = new Date().toISOString().slice(0, 10);
      const from = dateOrDefault(request.query.from, azi);
      const to = dateOrDefault(request.query.to, from);
      const doctorId = Number(request.query.doctor_id);
      const result = await this.service.listBlocks(
        auth.clinic_id,
        from,
        to,
        Number.isInteger(doctorId) && doctorId > 0 ? doctorId : null,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }
}
