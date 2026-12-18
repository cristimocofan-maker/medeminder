import type { NextFunction, Request, Response } from "express";
import { extractAuthContext } from "../../../shared/auth/auth.context";
import { buildSuccessResponse } from "../../../shared/types/api-response.types";
import type { ClinicSettingsGetResponseDto } from "../dto/clinic-settings-get.response.dto";
import type { ClinicSettingsUpdateRequestDto } from "../dto/clinic-settings-update.request.dto";
import type { ClinicSettingsUpdateResponseDto } from "../dto/clinic-settings-update.response.dto";
import { ClinicSettingsService } from "../services/clinic-settings.service";
import { ClinicSettingsValidator } from "../validators/clinic-settings.validator";

export class ClinicSettingsController {
  constructor(
    private readonly clinicSettingsService: ClinicSettingsService,
    private readonly clinicSettingsValidator: ClinicSettingsValidator,
  ) {}

  async clinicSettingsGetCurrent(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const result: ClinicSettingsGetResponseDto = await this.clinicSettingsService.clinicSettingsGetCurrent(authContext);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async clinicSettingsUpdateCurrent(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const requestDto: ClinicSettingsUpdateRequestDto = request.body;

      this.clinicSettingsValidator.validateClinicSettingsUpdateRequest(requestDto);

      const result: ClinicSettingsUpdateResponseDto = await this.clinicSettingsService.clinicSettingsUpdateCurrent(
        authContext,
        requestDto,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async clinicSettingsSendTestSms(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const body = request.body as { phone_number?: string; message?: string; patient_id?: number; appointment_id?: number; template_key?: string };
      const phone = body.phone_number ?? null;
      const message = body.message ?? null;

      if (phone === null || message === null) {
        response.status(400).json({ success: false, error_code: "VALIDATION_ERROR", message: "phone_number and message are required", field_errors: [], request_id: response.locals.requestId });
        return;
      }

      const result = await this.clinicSettingsService.sendTestSms(authContext, {
        phone,
        message,
        patient_id: body.patient_id,
        appointment_id: body.appointment_id,
        template_key: body.template_key ?? null,
      });

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async clinicSettingsListSmsHistory(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const patientId = Number(request.query.patient_id);

      if (!Number.isInteger(patientId) || patientId <= 0) {
        response.status(400).json({ success: false, error_code: "VALIDATION_ERROR", message: "patient_id must be a positive integer", field_errors: [], request_id: response.locals.requestId });
        return;
      }

      const result = await this.clinicSettingsService.listSmsHistory(authContext, patientId);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }
}