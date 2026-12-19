import type { NextFunction, Request, Response } from "express";
import { extractAuthContext } from "../../../shared/auth/auth.context";
import { buildSuccessResponse } from "../../../shared/types/api-response.types";
import { SuperadminService, resolvePeriod } from "../services/superadmin.service";
import { listElevenLabsAgents } from "../services/voice-agents.service";

const parseClinicId = (value: string): number => {
  const clinicId = Number(value);

  return Number.isInteger(clinicId) && clinicId > 0 ? clinicId : 0;
};

/**
 * MED-SAAS-001: API-ul zonei de platforma.
 *
 * Toate rutele sunt in spatele `superAdminMiddleware`; datele nu sunt filtrate dupa
 * clinic_id din token, ci dupa clinicile alese explicit de administratorul platformei.
 */
export class SuperadminController {
  constructor(private readonly superadminService: SuperadminService) {}

  async overview(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const result = await this.superadminService.overview(
        authContext,
        request.query.from as string | undefined,
        request.query.to as string | undefined,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async listClinics(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.listClinics(
        request.query.from as string | undefined,
        request.query.to as string | undefined,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async getClinic(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.getClinic(
        parseClinicId(request.params.clinicId),
        request.query.from as string | undefined,
        request.query.to as string | undefined,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async createClinic(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const result = await this.superadminService.createClinic(authContext, request.body);

      response.status(201).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async updateClinic(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.updateClinic(parseClinicId(request.params.clinicId), request.body);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-VOICE-ASSIGN-001: agentul vocal + numarul de telefon alocat clinicii. */
  async updateClinicVoiceAgent(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const result = await this.superadminService.updateClinicVoiceAgent(
        parseClinicId(request.params.clinicId),
        request.body,
        authContext,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async financial(request: Request, response: Response, next: NextFunction): Promise<void> {    try {
      const limit = request.query.limit === undefined ? 100 : Number(request.query.limit);
      const result = await this.superadminService.financial(
        parseClinicId(request.params.clinicId),
        request.query.from as string | undefined,
        request.query.to as string | undefined,
        Number.isFinite(limit) ? limit : 100,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-ONB-001: checklist-ul "gata de pacienti" pentru o clinica. */
  async readiness(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.clinicReadiness(parseClinicId(request.params.clinicId));

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-VOICE-PICK-001: lista agentilor vocali din contul ElevenLabs. */
  async voiceAgents(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await listElevenLabsAgents(request.query.refresh === "1");

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /**
   * MED-CALLS-001: sumarul apelurilor (agent, apelant, rezultat, motivul erorii).
   * Datele vin din ElevenLabs; `from`/`to` sunt zile (YYYY-MM-DD).
   */
  async calls(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const perioada = resolvePeriod(
        request.query.from as string | undefined,
        request.query.to as string | undefined,
      );
      const pagina = Number(request.query.page ?? 1);
      const marime = Number(request.query.page_size ?? 25);
      const result = await this.superadminService.callsSummary(
        perioada.from,
        perioada.to,
        Number.isInteger(pagina) && pagina > 0 ? pagina : 1,
        Number.isInteger(marime) && marime > 0 && marime <= 100 ? marime : 25,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-SAAS-004: setarile globale de SMS (gateway-ul folosit implicit de toate clinicile). */
  async getPlatformSmsMessaging(_request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.getPlatformSmsMessaging();

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async updatePlatformSmsMessaging(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.updatePlatformSmsMessaging(request.body);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-SAAS-004: SMS de test trimis cu gateway-ul global al platformei. */
  async testPlatformSms(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.sendPlatformTestSms({
        phone_number: String(request.body.phone_number ?? ""),
        message: String(request.body.message ?? ""),
      });

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-SAAS-009: setarile tehnice ale clinicii (se vad si se schimba doar din platforma). */
  async getClinicTechnicalSettings(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.getClinicTechnicalSettings(
        parseClinicId(request.params.clinicId),
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async updateClinicTechnicalSettings(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.updateClinicTechnicalSettings(
        parseClinicId(request.params.clinicId),
        request.body ?? {},
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-SAAS-003: gateway-ul SMS al clinicii (credentialele se vad doar in platforma). */
  async getClinicSmsGateway(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.getClinicSmsGateway(parseClinicId(request.params.clinicId));

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async updateClinicSmsGateway(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.updateClinicSmsGateway(
        parseClinicId(request.params.clinicId),
        request.body,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-SAAS-003: trimiterea unui SMS de test pentru clinica aleasa. */
  async testClinicSms(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.sendClinicTestSms(parseClinicId(request.params.clinicId), {
        phone_number: String(request.body.phone_number ?? ""),
        message: String(request.body.message ?? ""),
        template_key: request.body.template_key === undefined ? null : String(request.body.template_key),
      });

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-BILL-019: documentul facturii (HTML pregatit pentru tiparire / PDF). */
  async invoiceDocument(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.invoiceDocument(
        parseClinicId(request.params.clinicId),
        Number(request.params.invoiceId),
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-BILL-024: trimiterea facturii pe email, la cerere. */
  async invoiceSendEmail(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const body = (request.body ?? {}) as { to?: unknown };
      const result = await this.superadminService.sendInvoiceEmail(
        parseClinicId(request.params.clinicId),
        Number(request.params.invoiceId),
        {
          createdBy: authContext.user_id,
          to: typeof body.to === "string" ? body.to : undefined,
        },
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-BILL-024: istoricul trimiterilor unei facturi. */
  async invoiceDeliveries(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.invoiceDeliveries(
        parseClinicId(request.params.clinicId),
        Number(request.params.invoiceId),
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async listUsers(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.listClinicUsers(parseClinicId(request.params.clinicId));

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async createUser(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const result = await this.superadminService.createClinicUser(
        authContext,
        parseClinicId(request.params.clinicId),
        request.body,
      );

      response.status(201).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async updateUser(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const userId = Number(request.params.userId);

      const result = await this.superadminService.updateClinicUser(
        authContext,
        parseClinicId(request.params.clinicId),
        Number.isInteger(userId) ? userId : 0,
        request.body,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async impersonate(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const result = await this.superadminService.impersonate(authContext, parseClinicId(request.params.clinicId));

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async usageReport(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.usageReport(
        request.query.from as string | undefined,
        request.query.to as string | undefined,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async listInvoices(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.listInvoices(parseClinicId(request.params.clinicId));

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async createInvoice(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.createInvoice(parseClinicId(request.params.clinicId), request.body);

      response.status(201).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async updateInvoice(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const invoiceId = Number(request.params.invoiceId);
      const body = request.body as { status?: string };
      const result = await this.superadminService.updateInvoiceStatus(
        parseClinicId(request.params.clinicId),
        Number.isInteger(invoiceId) ? invoiceId : 0,
        body.status ?? "",
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async plansOverview(_request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.plansOverview();

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async createPlan(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.savePlan(null, request.body);

      response.status(201).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async updatePlan(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const planId = Number(request.params.planId);
      const result = await this.superadminService.savePlan(Number.isInteger(planId) ? planId : 0, request.body);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-BILL-008: pretul si cota unui add-on (per programare) al unui abonament. */
  async updatePlanAddon(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const planId = Number(request.params.planId);
      const result = await this.superadminService.savePlanAddon(
        Number.isInteger(planId) ? planId : 0,
        String(request.params.serviceKey ?? ""),
        request.body,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-BILL-011: emiterea automata a facturilor pe luna anterioara. */
  async generateMonthlyInvoices(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const referenceDate = typeof request.body?.reference_date === "string" ? request.body.reference_date : undefined;
      // MED-BILL-020: din fisa clinicii se emite DOAR pentru clinica respectiva; fara clinic_id
      // (schedulerul automat) se emit facturile pentru toate clinicile.
      const rawClinicId = request.body?.clinic_id;
      const clinicId =
        rawClinicId === undefined || rawClinicId === null || String(rawClinicId).trim() === ""
          ? undefined
          : Number(rawClinicId);
      const result = await this.superadminService.generateMonthlyInvoices(referenceDate, clinicId);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-BILL-020: lista facturilor emise pe toate clinicile (pagina de platforma). */
  async platformInvoices(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.platformInvoices({
        clinic_id: typeof request.query.clinic_id === "string" ? request.query.clinic_id : null,
        status: typeof request.query.status === "string" ? request.query.status : null,
        search: typeof request.query.search === "string" ? request.query.search : null,
      });

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-BILL-011: acoperirea facturarii (consum vs facturat) pe perioada. */
  async invoiceCoverage(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const from = typeof request.query.from === "string" ? request.query.from : undefined;
      const to = typeof request.query.to === "string" ? request.query.to : undefined;
      // MED-BILL-020: fisa clinicii cere acoperirea doar pentru clinica ei.
      const clinicId = typeof request.query.clinic_id === "string" ? Number(request.query.clinic_id) : undefined;
      const result = await this.superadminService.invoiceCoverage(from, to, clinicId);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** Liniile unei facturi (abonament, depasiri, add-on-uri). */
  async invoiceLines(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const clinicId = Number(request.params.clinicId);
      const invoiceId = Number(request.params.invoiceId);
      const result = await this.superadminService.invoiceLines(
        Number.isInteger(clinicId) ? clinicId : 0,
        Number.isInteger(invoiceId) ? invoiceId : 0,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async assignServices(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.assignClinicServices(
        parseClinicId(request.params.clinicId),
        request.body,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async listPricing(_request: Request, response: Response, next: NextFunction): Promise<void> {
    try {      const result = await this.superadminService.listPricing();

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async updatePricing(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const body = request.body as { pricing?: Array<{ price_key: string; unit_cost: number; is_active?: boolean }> };
      const result = await this.superadminService.updatePricing(authContext, body.pricing ?? []);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async refreshPricing(_request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.superadminService.refreshPricing();

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async pricingHistory(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const priceKey = typeof request.query.price_key === "string" && request.query.price_key !== "" ? request.query.price_key : null;
      const limitRaw = Number(request.query.limit ?? 100);
      const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 500) : 100;
      const result = await this.superadminService.pricingHistory(priceKey, limit);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async repriceUsage(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const from = typeof request.query.from === "string" ? request.query.from : undefined;
      const to = typeof request.query.to === "string" ? request.query.to : undefined;
      const result = await this.superadminService.repriceUsage(from, to);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async syncVoiceUsage(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const days = Number(request.query.days ?? 14);
      const result = await this.superadminService.syncVoiceUsage(Number.isFinite(days) ? Math.min(Math.max(days, 1), 60) : 14);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async exportCsv(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const period = resolvePeriod(
        request.query.from as string | undefined,
        request.query.to as string | undefined,
      );
      const clinicId = parseClinicId(request.params.clinicId);
      const csv = await this.superadminService.exportCsv(clinicId, period.from, period.to);

      response.setHeader("Content-Type", "text/csv; charset=utf-8");
      response.setHeader(
        "Content-Disposition",
        `attachment; filename="consum-clinica-${clinicId}-${period.from}_${period.to}.csv"`,
      );
      response.status(200).send(`\uFEFF${csv}`);
    } catch (error) {
      next(error);
    }
  }
}
