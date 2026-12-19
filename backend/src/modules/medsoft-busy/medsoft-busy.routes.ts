import { Router } from "express";
import type { RequestHandler } from "express";
import { MedsoftBusyController } from "./medsoft-busy.controller";

/** MED-SLOT-006: intervalele ocupate din MedSoft (agenda), pentru orice utilizator al clinicii. */
export const createMedsoftBusyRouter = (
  controller: MedsoftBusyController,
  authMiddleware: RequestHandler,
): Router => {
  const router = Router();

  router.get("/", authMiddleware, controller.list.bind(controller));

  return router;
};
