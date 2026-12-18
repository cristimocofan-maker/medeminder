import { Router } from "express";
import type { RequestHandler } from "express";
import { APPOINTMENT_HOLDS_ROUTE_PATHS } from "./constants/appointment-holds.constants";
import { AppointmentHoldsController } from "./controllers/appointment-holds.controller";

export const createAppointmentHoldsRouter = (
  appointmentHoldsController: AppointmentHoldsController,
  authMiddleware: RequestHandler,
): Router => {
  const router = Router();

  router.get(
    APPOINTMENT_HOLDS_ROUTE_PATHS.root,
    authMiddleware,
    appointmentHoldsController.listActiveHolds.bind(appointmentHoldsController),
  );

  router.post(
    APPOINTMENT_HOLDS_ROUTE_PATHS.root,
    authMiddleware,
    appointmentHoldsController.createHold.bind(appointmentHoldsController),
  );

  router.post(
    APPOINTMENT_HOLDS_ROUTE_PATHS.extend,
    authMiddleware,
    appointmentHoldsController.extendHold.bind(appointmentHoldsController),
  );

  router.delete(
    APPOINTMENT_HOLDS_ROUTE_PATHS.byId,
    authMiddleware,
    appointmentHoldsController.releaseHold.bind(appointmentHoldsController),
  );

  return router;
};
