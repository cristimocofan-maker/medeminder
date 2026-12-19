import { Router } from "express";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { extractAuthContext } from "../../shared/auth/auth.context";
import { buildSuccessResponse } from "../../shared/types/api-response.types";
import type { CallLogService } from "./call-log.service";

const dateOr = (value: unknown, fallback: string): string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback;

/** MED-CALLS-LOG-001: jurnalul apelurilor (manager/receptie), doar citire. */
export class CallLogController {
  constructor(private readonly service: CallLogService) {}

  async list(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const auth = extractAuthContext(request);
      const limit = Number(request.query.limit);
      const result = await this.service.list(auth.clinic_id, Number.isInteger(limit) && limit > 0 ? limit : 60);

      response.status(200).json(buildSuccessResponse({ items: result }, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /**
   * MED-CALLS-LOG-003: apelurile clinicii ca la platformă (data, ora, numărul, durata, rezultat,
   * iconițele de acțiune) — din conversațiile ElevenLabs ale agenților clinicii.
   */
  async calls(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const auth = extractAuthContext(request);
      const azi = new Date().toISOString().slice(0, 10);
      const acum30 = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
      const from = dateOr(request.query.from, acum30);
      const to = dateOr(request.query.to, azi);
      const page = Number(request.query.page);
      const pageSize = Number(request.query.page_size);
      const result = await this.service.calls(
        auth.clinic_id,
        from,
        to,
        Number.isInteger(page) && page > 0 ? page : 1,
        Number.isInteger(pageSize) && pageSize > 0 && pageSize <= 100 ? pageSize : 25,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }
}

export const createCallLogRouter = (
  controller: CallLogController,
  authMiddleware: RequestHandler,
  clinicManagerMiddleware: RequestHandler,
): Router => {
  const router = Router();

  router.get("/", authMiddleware, controller.list.bind(controller));
  // MED-CALLS-LOG-003: lista de apeluri ca la platformă — doar managerul clinicii.
  router.get("/calls", authMiddleware, clinicManagerMiddleware, controller.calls.bind(controller));

  return router;
};
