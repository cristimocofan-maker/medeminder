import { Router } from "express";
import type { RequestHandler } from "express";
import { CLINIC_SETTINGS_ROUTE_PATHS } from "./constants/clinic-settings.constants";
import { ClinicSettingsController } from "./controllers/clinic-settings.controller";

export const createClinicSettingsRouter = (
  clinicSettingsController: ClinicSettingsController,
  authMiddleware: RequestHandler,
  superAdminMiddleware: RequestHandler,
  clinicManagerMiddleware: RequestHandler,
): Router => {
  const router = Router();

  router.get(
    CLINIC_SETTINGS_ROUTE_PATHS.current,
    authMiddleware,
    clinicSettingsController.clinicSettingsGetCurrent.bind(clinicSettingsController),
  );
  // MED-RBAC-001: setările clinicii se schimbă doar de managerul clinicii.
  router.patch(
    CLINIC_SETTINGS_ROUTE_PATHS.current,
    authMiddleware,
    clinicManagerMiddleware,
    clinicSettingsController.clinicSettingsUpdateCurrent.bind(clinicSettingsController),
  );

  // MED-SAAS-001: testul de gateway se face doar din platforma (verificat in service).
  // MED-SMS-FLOW-002: SMS-ul catre un pacient (din fisa sau din programare) apartine clinicii,
  // deci ruta nu mai cere superadmin - autorizarea se decide in service, dupa patient_id/appointment_id.
  router.post(
    `${CLINIC_SETTINGS_ROUTE_PATHS.current}/send-test-sms`,
    authMiddleware,
    clinicSettingsController.clinicSettingsSendTestSms?.bind(clinicSettingsController),
  );
  router.get(
    `${CLINIC_SETTINGS_ROUTE_PATHS.current}/sms-history`,
    authMiddleware,
    clinicSettingsController.clinicSettingsListSmsHistory?.bind(clinicSettingsController),
  );

  return router;
};