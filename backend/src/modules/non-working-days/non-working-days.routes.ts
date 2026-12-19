import { Router } from "express";
import type { RequestHandler } from "express";
import { NonWorkingDaysController } from "./non-working-days.controller";

/**
 * MED-SCHED-NWD-001: /non-working-days - zilele in care clinica nu lucreaza.
 *
 * GET    /non-working-days?from=YYYY-MM-DD&to=YYYY-MM-DD
 * POST   /non-working-days   { day_date, name, location_id?, is_working_day? }
 * DELETE /non-working-days/:nonWorkingDayId
 */
export const createNonWorkingDaysRouter = (
  controller: NonWorkingDaysController,
  authMiddleware: RequestHandler,
): Router => {
  const router = Router();

  router.get("/", authMiddleware, controller.list.bind(controller));
  router.post("/", authMiddleware, controller.create.bind(controller));
  router.delete("/:nonWorkingDayId", authMiddleware, controller.remove.bind(controller));

  return router;
};
