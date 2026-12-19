import { Router } from "express";
import type { RequestHandler } from "express";
import { APPOINTMENTS_ROUTE_PATHS } from "./constants/appointments.constants";
import { AppointmentsController } from "./controllers/appointments.controller";

export const createAppointmentsRouter = (
  appointmentsController: AppointmentsController,
  authMiddleware: RequestHandler,
): Router => {
  const router = Router();

  router.get(APPOINTMENTS_ROUTE_PATHS.publicConfirm, appointmentsController.appointmentsPublicConfirm.bind(appointmentsController));
  router.get(APPOINTMENTS_ROUTE_PATHS.publicCancel, appointmentsController.appointmentsPublicCancel.bind(appointmentsController));
  router.get(
    APPOINTMENTS_ROUTE_PATHS.publicReschedule,
    appointmentsController.appointmentsPublicRescheduleGet.bind(appointmentsController),
  );
  router.post(
    APPOINTMENTS_ROUTE_PATHS.publicReschedule,
    appointmentsController.appointmentsPublicReschedulePost.bind(appointmentsController),
  );
  router.get(APPOINTMENTS_ROUTE_PATHS.root, authMiddleware, appointmentsController.appointmentsList.bind(appointmentsController));
  // MED-SCALE-001: ruta de sumar trebuie inregistrata inainte de /:appointment_id.
  router.get(
    APPOINTMENTS_ROUTE_PATHS.summary,
    authMiddleware,
    appointmentsController.appointmentsSummary.bind(appointmentsController),
  );
  router.get(APPOINTMENTS_ROUTE_PATHS.byId, authMiddleware, appointmentsController.appointmentsGetById.bind(appointmentsController));
  // MED-SMS-LINK-006/007: contextul SMS pentru programare (linkuri scurte + adresa locatiei).
  router.get(
    APPOINTMENTS_ROUTE_PATHS.shortLinks,
    authMiddleware,
    appointmentsController.appointmentsSmsContext.bind(appointmentsController),
  );
  router.post(APPOINTMENTS_ROUTE_PATHS.root, authMiddleware, appointmentsController.appointmentsCreate.bind(appointmentsController));
  router.patch(APPOINTMENTS_ROUTE_PATHS.byId, authMiddleware, appointmentsController.appointmentsUpdate.bind(appointmentsController));
  router.patch(
    APPOINTMENTS_ROUTE_PATHS.confirm,
    authMiddleware,
    appointmentsController.appointmentsConfirm.bind(appointmentsController),
  );
  // MED-FLOW-004: anularea programarii din clinica (receptie/manager).
  router.post(
    APPOINTMENTS_ROUTE_PATHS.cancel,
    authMiddleware,
    appointmentsController.appointmentsCancel.bind(appointmentsController),
  );
  router.post(
    APPOINTMENTS_ROUTE_PATHS.checkIn,
    authMiddleware,
    appointmentsController.appointmentsCheckIn.bind(appointmentsController),
  );
  router.delete(
    APPOINTMENTS_ROUTE_PATHS.checkIn,
    authMiddleware,
    appointmentsController.appointmentsUndoCheckIn.bind(appointmentsController),
  );
  router.post(
    APPOINTMENTS_ROUTE_PATHS.doctorSheetPrinted,
    authMiddleware,
    appointmentsController.appointmentsMarkDoctorSheetPrinted.bind(appointmentsController),
  );
  router.post(
    APPOINTMENTS_ROUTE_PATHS.startConsult,
    authMiddleware,
    appointmentsController.appointmentsStartConsult.bind(appointmentsController),
  );
  router.delete(
    APPOINTMENTS_ROUTE_PATHS.startConsult,
    authMiddleware,
    appointmentsController.appointmentsUndoStartConsult.bind(appointmentsController),
  );
  router.post(
    APPOINTMENTS_ROUTE_PATHS.finalizeConsult,
    authMiddleware,
    appointmentsController.appointmentsFinalizeConsult.bind(appointmentsController),
  );
  router.post(
    APPOINTMENTS_ROUTE_PATHS.reopenConsult,
    authMiddleware,
    appointmentsController.appointmentsReopenConsult.bind(appointmentsController),
  );
  router.post(
    APPOINTMENTS_ROUTE_PATHS.finalize,
    authMiddleware,
    appointmentsController.appointmentsFinalize.bind(appointmentsController),
  );

  return router;
};