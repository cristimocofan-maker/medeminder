import { Router } from "express";
import type { RequestHandler } from "express";
import { DoctorDaysOffController } from "./doctor-days-off.controller";

/**
 * MED-SCHED-OFF-001: /doctor-days-off - zilele libere / de concediu ale medicului.
 *
 * GET    /doctor-days-off/:doctor_id?from=YYYY-MM-DD&to=YYYY-MM-DD
 * POST   /doctor-days-off          { doctor_id, day_date, name? }
 * DELETE /doctor-days-off/:doctor_id/:day_date
 */
export const createDoctorDaysOffRouter = (
  controller: DoctorDaysOffController,
  authMiddleware: RequestHandler,
): Router => {
  const router = Router();

  router.get("/:doctor_id", authMiddleware, controller.list.bind(controller));
  router.post("/", authMiddleware, controller.add.bind(controller));
  router.delete("/:doctor_id/:day_date", authMiddleware, controller.remove.bind(controller));

  return router;
};
