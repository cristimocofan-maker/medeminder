import { InvalidIdException } from "../../../shared/exceptions/invalid-id.exception";
import { ValidationException } from "../../../shared/exceptions/validation.exception";
import { InvalidEnumValueException } from "../../../shared/exceptions/invalid-enum-value.exception";
import { parseIsoDateTime } from "../../../shared/filters/date-filter.utils";
import { getFirstDisallowedKey } from "../../../shared/validators";
import {
  VOICE_REJECTION_REASON_MAX_LENGTH,
  VOICE_REJECTION_REASON_MIN_LENGTH,
  VOICE_REQUESTS_LIST_ALLOWED_KEYS,
  VOICE_REQUESTS_SORT_VALUES,
  VOICE_REQUESTS_STATUS_UPDATE_ALLOWED_KEYS,
  VOICE_REQUESTS_TARGET_STATUS_VALUES,
  VOICE_REQUEST_STATUS_VALUES,
} from "../constants/voice-requests.constants";
import type {
  VoiceRequestStatus,
  VoiceRequestsListRequestDto,
  VoiceRequestsStatusUpdateRequestDto,
} from "../types/voice-requests.types";

interface ValidatedVoiceRequestsListRequestDto {
  page?: number;
  page_size?: number;
  status?: VoiceRequestStatus;
  created_from?: string;
  created_to?: string;
  sort?: "newest" | "oldest";
}

export class VoiceRequestsValidator {
  validateVoiceRequestIdParam(rawValue: unknown): number {
    const parsed = Number(rawValue);

    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new InvalidIdException(undefined, "voice_request_id");
    }

    return parsed;
  }

  validateVoiceRequestsStatusUpdateRequest(rawBody: unknown): VoiceRequestsStatusUpdateRequestDto {
    if (rawBody === null || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      throw new ValidationException("Corpul cererii trebuie să fie un obiect JSON.", "body");
    }

    const body = rawBody as Record<string, unknown>;
    const extraField = getFirstDisallowedKey(body, [...VOICE_REQUESTS_STATUS_UPDATE_ALLOWED_KEYS]);

    if (extraField !== null) {
      throw new ValidationException(`Câmpul ${extraField} nu este permis pentru această operație.`, extraField);
    }

    if (typeof body.status !== "string" || body.status.trim() === "") {
      throw new ValidationException("Câmpul status este obligatoriu.", "status");
    }

    const nextStatus = body.status.trim().toLowerCase();

    if (!(VOICE_REQUEST_STATUS_VALUES as readonly string[]).includes(nextStatus)) {
      throw new InvalidEnumValueException("status nu este o valoare permisă.", "status");
    }

    if (!(VOICE_REQUESTS_TARGET_STATUS_VALUES as readonly string[]).includes(nextStatus)) {
      throw new ValidationException(
        `Statusul "${nextStatus}" nu poate fi setat prin această operație. Permise: ${VOICE_REQUESTS_TARGET_STATUS_VALUES.join(", ")}.`,
        "status",
      );
    }

    const rawReason = body.rejection_reason;
    const isRejection = nextStatus === "refuzat";

    if (!isRejection && rawReason !== undefined) {
      throw new ValidationException(
        "rejection_reason este permis doar când statusul devine refuzat.",
        "rejection_reason",
      );
    }

    if (!isRejection) {
      return { status: nextStatus as VoiceRequestStatus };
    }

    if (typeof rawReason !== "string") {
      throw new ValidationException("Motivul refuzului este obligatoriu.", "rejection_reason");
    }

    const reason = rawReason.trim();

    if (reason.length < VOICE_REJECTION_REASON_MIN_LENGTH) {
      throw new ValidationException(
        `Motivul refuzului trebuie să aibă minim ${VOICE_REJECTION_REASON_MIN_LENGTH} caractere.`,
        "rejection_reason",
      );
    }

    if (reason.length > VOICE_REJECTION_REASON_MAX_LENGTH) {
      throw new ValidationException(
        `Motivul refuzului depășește ${VOICE_REJECTION_REASON_MAX_LENGTH} caractere.`,
        "rejection_reason",
      );
    }

    return { status: "refuzat", rejection_reason: reason };
  }
  validateVoiceRequestsListRequest(requestDto: VoiceRequestsListRequestDto): ValidatedVoiceRequestsListRequestDto {
    const extraField = getFirstDisallowedKey(
      requestDto as unknown as Record<string, unknown>,
      [...VOICE_REQUESTS_LIST_ALLOWED_KEYS],
    );

    if (extraField !== null) {
      throw new ValidationException(`Câmpul ${extraField} nu este permis pentru această resursă.`, extraField);
    }

    if (requestDto.page !== undefined) {
      if (!Number.isInteger(requestDto.page) || requestDto.page <= 0) {
        throw new InvalidIdException(undefined, "page");
      }
    }

    if (requestDto.page_size !== undefined) {
      if (!Number.isInteger(requestDto.page_size) || requestDto.page_size <= 0) {
        throw new ValidationException("page_size trebuie să fie mai mare decât 0.", "page_size");
      }
    }

    if (requestDto.status !== undefined && requestDto.status !== null) {
      const normalizedStatus = String(requestDto.status).trim().toLowerCase();

      if (!(VOICE_REQUEST_STATUS_VALUES as readonly string[]).includes(normalizedStatus)) {
        throw new InvalidEnumValueException("status nu este o valoare permisă.", "status");
      }
    }

    if (requestDto.sort !== undefined && requestDto.sort !== null) {
      const normalizedSort = String(requestDto.sort).trim().toLowerCase();

      if (!(VOICE_REQUESTS_SORT_VALUES as readonly string[]).includes(normalizedSort)) {
        throw new InvalidEnumValueException("sort nu este o valoare permisă.", "sort");
      }
    }

    const createdFrom = parseIsoDateTime(requestDto.created_from, "created_from");
    const createdTo = parseIsoDateTime(requestDto.created_to, "created_to");

    if (createdFrom !== undefined && createdTo !== undefined) {
      if (new Date(createdFrom).getTime() > new Date(createdTo).getTime()) {
        throw new ValidationException("created_from este după created_to.", "created_from");
      }
    }

    const validated: ValidatedVoiceRequestsListRequestDto = {};

    if (requestDto.page !== undefined) {
      validated.page = requestDto.page;
    }

    if (requestDto.page_size !== undefined) {
      validated.page_size = requestDto.page_size;
    }

    if (requestDto.status !== undefined && requestDto.status !== null) {
      validated.status = String(requestDto.status).trim().toLowerCase() as VoiceRequestStatus;
    }

    if (createdFrom !== undefined) {
      validated.created_from = createdFrom;
    }

    if (createdTo !== undefined) {
      validated.created_to = createdTo;
    }

    if (requestDto.sort !== undefined && requestDto.sort !== null) {
      validated.sort = String(requestDto.sort).trim().toLowerCase() as "newest" | "oldest";
    }

    return validated;
  }
}
