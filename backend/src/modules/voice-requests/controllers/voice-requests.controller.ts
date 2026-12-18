import type { NextFunction, Request, Response } from "express";
import { extractAuthContext } from "../../../shared/auth/auth.context";
import { InvalidIdException } from "../../../shared/exceptions/invalid-id.exception";
import { buildSuccessResponse } from "../../../shared/types/api-response.types";
import type { VoiceRequestsGetByIdResponseDto } from "../dto/voice-requests-get-by-id.response.dto";
import type { VoiceRequestsListResponseDto } from "../dto/voice-requests-list.response.dto";
import { VoiceRequestsService } from "../services/voice-requests.service";
import type { VoiceRequestsListRequestDto } from "../types/voice-requests.types";
import { VoiceRequestsValidator } from "../validators/voice-requests.validator";

const parseOptionalNumber = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  return Number(value);
};

export class VoiceRequestsController {
  constructor(
    private readonly voiceRequestsService: VoiceRequestsService,
    private readonly voiceRequestsValidator: VoiceRequestsValidator,
  ) {}

  async voiceRequestsList(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const rawQuery = request.query as Record<string, unknown>;
      const requestDto = {
        ...rawQuery,
        page: parseOptionalNumber(rawQuery.page),
        page_size: parseOptionalNumber(rawQuery.page_size),
        status: rawQuery.status as VoiceRequestsListRequestDto["status"],
        created_from: rawQuery.created_from as string | undefined,
        created_to: rawQuery.created_to as string | undefined,
      } as VoiceRequestsListRequestDto & Record<string, unknown>;

      const validatedRequestDto = this.voiceRequestsValidator.validateVoiceRequestsListRequest(requestDto);

      const result: VoiceRequestsListResponseDto = await this.voiceRequestsService.voiceRequestsList(
        authContext,
        validatedRequestDto as VoiceRequestsListRequestDto,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async voiceRequestsGetById(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const voiceRequestId = Number(request.params.voice_request_id);

      if (!Number.isInteger(voiceRequestId) || voiceRequestId <= 0) {
        throw new InvalidIdException(undefined, "voice_request_id");
      }

      const result: VoiceRequestsGetByIdResponseDto = await this.voiceRequestsService.voiceRequestsGetById(
        authContext,
        voiceRequestId,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async voiceRequestsUpdateStatus(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const voiceRequestId = this.voiceRequestsValidator.validateVoiceRequestIdParam(
        request.params.voice_request_id,
      );
      const requestDto = this.voiceRequestsValidator.validateVoiceRequestsStatusUpdateRequest(request.body);

      const result: VoiceRequestsGetByIdResponseDto = await this.voiceRequestsService.voiceRequestsUpdateStatus(
        authContext,
        voiceRequestId,
        requestDto,
      );

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }
}
