import { Router } from "express";
import type { RequestHandler } from "express";
import { SUPERADMIN_ROUTE_PATHS } from "./constants/superadmin.constants";
import { SuperadminController } from "./controllers/superadmin.controller";
import type { ClinicIntegrationsController } from "./controllers/clinic-integrations.controller";

/**
 * MED-SAAS-001: rutele zonei de platforma.
 *
 * `authMiddleware` valideaza tokenul, `superAdminMiddleware` verifica dreptul de
 * administrare a platformei. Ambele sunt obligatorii pe fiecare ruta.
 */
export const createSuperadminRouter = (
  superadminController: SuperadminController,
  clinicIntegrationsController: ClinicIntegrationsController,
  authMiddleware: RequestHandler,
  superAdminMiddleware: RequestHandler,
): Router => {
  const router = Router();

  router.use(authMiddleware, superAdminMiddleware);

  router.get(SUPERADMIN_ROUTE_PATHS.overview, superadminController.overview.bind(superadminController));
  // MED-CALLS-001: sumarul tuturor apelurilor vocale (agent, apelant, rezultat, eroare).
  router.get(SUPERADMIN_ROUTE_PATHS.calls, superadminController.calls.bind(superadminController));
  router.get(SUPERADMIN_ROUTE_PATHS.usageReport, superadminController.usageReport.bind(superadminController));
  router.get(SUPERADMIN_ROUTE_PATHS.clinics, superadminController.listClinics.bind(superadminController));
  router.post(SUPERADMIN_ROUTE_PATHS.clinics, superadminController.createClinic.bind(superadminController));
  router.get(SUPERADMIN_ROUTE_PATHS.clinicById, superadminController.getClinic.bind(superadminController));
  router.patch(SUPERADMIN_ROUTE_PATHS.clinicById, superadminController.updateClinic.bind(superadminController));
  router.put(
    SUPERADMIN_ROUTE_PATHS.clinicVoiceAgent,
    superadminController.updateClinicVoiceAgent.bind(superadminController),
  );
  router.get(SUPERADMIN_ROUTE_PATHS.voiceAgents, superadminController.voiceAgents.bind(superadminController));
  // MED-SAAS-004: mesageria platformei (gateway SMS global pentru toate clinicile).
  router.get(
    SUPERADMIN_ROUTE_PATHS.messagingSms,
    superadminController.getPlatformSmsMessaging.bind(superadminController),
  );
  router.patch(
    SUPERADMIN_ROUTE_PATHS.messagingSms,
    superadminController.updatePlatformSmsMessaging.bind(superadminController),
  );
  router.post(
    SUPERADMIN_ROUTE_PATHS.messagingSmsTest,
    superadminController.testPlatformSms.bind(superadminController),
  );
  // MED-SAAS-009: setarile tehnice ale clinicii, editate doar din platforma.
  router.get(
    SUPERADMIN_ROUTE_PATHS.clinicTechnicalSettings,
    superadminController.getClinicTechnicalSettings.bind(superadminController),
  );
  router.patch(
    SUPERADMIN_ROUTE_PATHS.clinicTechnicalSettings,
    superadminController.updateClinicTechnicalSettings.bind(superadminController),
  );
  router.get(
    SUPERADMIN_ROUTE_PATHS.clinicSmsGateway,
    superadminController.getClinicSmsGateway.bind(superadminController),
  );
  router.patch(
    SUPERADMIN_ROUTE_PATHS.clinicSmsGateway,
    superadminController.updateClinicSmsGateway.bind(superadminController),
  );
  router.post(
    SUPERADMIN_ROUTE_PATHS.clinicSmsGatewayTest,
    superadminController.testClinicSms.bind(superadminController),
  );
  router.get(
    SUPERADMIN_ROUTE_PATHS.clinicFinancial,
    superadminController.financial.bind(superadminController),
  );
  router.get(
    SUPERADMIN_ROUTE_PATHS.clinicReadiness,
    superadminController.readiness.bind(superadminController),
  );
  router.get(
    SUPERADMIN_ROUTE_PATHS.clinicUsageCsv,
    superadminController.exportCsv.bind(superadminController),
  );
  router.get(SUPERADMIN_ROUTE_PATHS.clinicUsers, superadminController.listUsers.bind(superadminController));
  router.post(SUPERADMIN_ROUTE_PATHS.clinicUsers, superadminController.createUser.bind(superadminController));
  router.patch(
    SUPERADMIN_ROUTE_PATHS.clinicUserById,
    superadminController.updateUser.bind(superadminController),
  );
  router.post(
    SUPERADMIN_ROUTE_PATHS.clinicImpersonate,
    superadminController.impersonate.bind(superadminController),
  );
  router.get(SUPERADMIN_ROUTE_PATHS.clinicInvoices, superadminController.listInvoices.bind(superadminController));
  router.post(SUPERADMIN_ROUTE_PATHS.clinicInvoices, superadminController.createInvoice.bind(superadminController));
  router.get(SUPERADMIN_ROUTE_PATHS.invoiceLines, superadminController.invoiceLines.bind(superadminController));
  router.get(
    SUPERADMIN_ROUTE_PATHS.invoiceDocument,
    superadminController.invoiceDocument.bind(superadminController),
  );
  router.post(
    SUPERADMIN_ROUTE_PATHS.invoiceSendEmail,
    superadminController.invoiceSendEmail.bind(superadminController),
  );
  router.get(
    SUPERADMIN_ROUTE_PATHS.invoiceDeliveries,
    superadminController.invoiceDeliveries.bind(superadminController),
  );
  router.get(SUPERADMIN_ROUTE_PATHS.invoicesCoverage, superadminController.invoiceCoverage.bind(superadminController));
  // MED-BILL-020: facturile tuturor clinicilor, pentru pagina de platforma „Facturi”.
  router.get(SUPERADMIN_ROUTE_PATHS.invoicesPlatform, superadminController.platformInvoices.bind(superadminController));
  router.post(
    SUPERADMIN_ROUTE_PATHS.invoicesMonthly,
    superadminController.generateMonthlyInvoices.bind(superadminController),
  );
  router.patch(
    SUPERADMIN_ROUTE_PATHS.clinicInvoiceById,
    superadminController.updateInvoice.bind(superadminController),
  );
  router.get(SUPERADMIN_ROUTE_PATHS.pricing, superadminController.listPricing.bind(superadminController));
  router.post(SUPERADMIN_ROUTE_PATHS.pricingRefresh, superadminController.refreshPricing.bind(superadminController));
  router.get(SUPERADMIN_ROUTE_PATHS.pricingHistory, superadminController.pricingHistory.bind(superadminController));
  router.post(SUPERADMIN_ROUTE_PATHS.usageReprice, superadminController.repriceUsage.bind(superadminController));
  router.put(SUPERADMIN_ROUTE_PATHS.pricing, superadminController.updatePricing.bind(superadminController));
  router.get(SUPERADMIN_ROUTE_PATHS.plans, superadminController.plansOverview.bind(superadminController));
  router.post(SUPERADMIN_ROUTE_PATHS.plans, superadminController.createPlan.bind(superadminController));
  router.patch(SUPERADMIN_ROUTE_PATHS.planById, superadminController.updatePlan.bind(superadminController));
  router.put(SUPERADMIN_ROUTE_PATHS.planAddon, superadminController.updatePlanAddon.bind(superadminController));
  router.put(
    SUPERADMIN_ROUTE_PATHS.clinicServices,
    superadminController.assignServices.bind(superadminController),
  );
  router.post(
    SUPERADMIN_ROUTE_PATHS.usageSync,
    superadminController.syncVoiceUsage.bind(superadminController),
  );

  // MED-INTEG-005: locatiile clinicii (selectorul pentru integrarile pe locatie, doar platforma).
  router.get(
    SUPERADMIN_ROUTE_PATHS.clinicLocations,
    clinicIntegrationsController.listLocations.bind(clinicIntegrationsController),
  );

  // MED-INTEG-005: conexiunile API ale clinicii, PE LOCATIE (MedSoft - programari online).
  router.get(
    SUPERADMIN_ROUTE_PATHS.clinicIntegrations,
    clinicIntegrationsController.list.bind(clinicIntegrationsController),
  );
  router.put(
    SUPERADMIN_ROUTE_PATHS.clinicIntegrationByProvider,
    clinicIntegrationsController.save.bind(clinicIntegrationsController),
  );
  router.post(
    SUPERADMIN_ROUTE_PATHS.clinicIntegrationTest,
    clinicIntegrationsController.test.bind(clinicIntegrationsController),
  );
  // MED-INTEG-003: previzualizare doar-citire (fara nicio scriere in sistemul clinicii).
  router.get(
    SUPERADMIN_ROUTE_PATHS.clinicIntegrationPreview,
    clinicIntegrationsController.preview.bind(clinicIntegrationsController),
  );
  router.delete(
    SUPERADMIN_ROUTE_PATHS.clinicIntegrationByProvider,
    clinicIntegrationsController.remove.bind(clinicIntegrationsController),
  );

  return router;
};
