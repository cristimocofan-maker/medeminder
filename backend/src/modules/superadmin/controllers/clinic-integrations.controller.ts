import type { NextFunction, Request, Response } from "express";
import { AppException } from "../../../shared/exceptions/app.exception";
import { buildSuccessResponse } from "../../../shared/types/api-response.types";
import type { ClinicIntegrationsService } from "../services/clinic-integrations.service";
import type { ClinicIntegrationSavePayload } from "../types/clinic-integrations.types";

const parseClinicId = (value: unknown): number => {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new AppException(400, "INVALID_CLINIC_ID", "Identificatorul clinicii nu este valid.");
  }

  return parsed;
};

const parseLocationId = (value: unknown): number => {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new AppException(400, "INVALID_LOCATION_ID", "Identificatorul locatiei nu este valid.");
  }

  return parsed;
};

/**
 * MED-INTEG-005: conexiunile API ale clinicii, PE LOCATIE, administrate din platforma.
 * Rutele stau sub garda de superadmin (vezi superadmin.routes.ts) — clientul nu le vede.
 */
export class ClinicIntegrationsController {
  constructor(private readonly service: ClinicIntegrationsService) {}

  /** MED-INTEG-005: locatiile clinicii, pentru selectorul de integrare din platforma. */
  async listLocations(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.service.listLocations(parseClinicId(request.params.clinicId));

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async list(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.service.list(
        parseClinicId(request.params.clinicId),
        parseLocationId(request.params.locationId),
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async save(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const body = request.body ?? {};
      const payload: ClinicIntegrationSavePayload = {
        base_url: String(body.base_url ?? ""),
        client_path: String(body.client_path ?? ""),
        is_active: body.is_active === true,
        config:
          body.config !== null && typeof body.config === "object"
            ? (body.config as Record<string, unknown>)
            : {},
      };

      if (body.api_key !== undefined && body.api_key !== null) {
        payload.api_key = String(body.api_key);
      }

      const result = await this.service.save(
        parseClinicId(request.params.clinicId),
        parseLocationId(request.params.locationId),
        String(request.params.provider ?? ""),
        payload,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async test(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.service.test(
        parseClinicId(request.params.clinicId),
        parseLocationId(request.params.locationId),
        String(request.params.provider ?? ""),
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-INTEG-003: previzualizare STRICT CITIRE — nu scrie nimic in sistemul clinicii. */
  async preview(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.service.preview(
        parseClinicId(request.params.clinicId),
        parseLocationId(request.params.locationId),
        String(request.params.provider ?? ""),
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async remove(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.service.remove(
        parseClinicId(request.params.clinicId),
        parseLocationId(request.params.locationId),
        String(request.params.provider ?? ""),
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }
}
