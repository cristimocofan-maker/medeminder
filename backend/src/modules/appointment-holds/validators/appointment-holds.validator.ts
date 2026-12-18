import { InvalidIdException } from "../../../shared/exceptions/invalid-id.exception";
import { ValidationException } from "../../../shared/exceptions/validation.exception";
import { parseIsoDateTime } from "../../../shared/filters/date-filter.utils";
import { getFirstDisallowedKey } from "../../../shared/validators";
import {
  APPOINTMENT_HOLD_CREATE_ALLOWED_KEYS,
  APPOINTMENT_HOLD_KEY_PATTERN,
  APPOINTMENT_HOLD_LIST_ALLOWED_KEYS,
} from "../constants/appointment-holds.constants";

export interface ValidatedHoldCreateRequest {
  doctor_id: number;
  start_date_time: string;
  end_date_time: string;
}

export interface ValidatedHoldListRequest {
  doctor_id: number;
  date_from: string;
  date_to: string;
}

const MAX_HOLD_WINDOW_HOURS = 24;
const MAX_HOLD_LIST_WINDOW_HOURS = 24 * 62;

const validatePositiveInteger = (value: unknown, field: string): number => {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new InvalidIdException(undefined, field);
  }

  return parsed;
};

const validateInterval = (start: string, end: string, maxHours: number, endField: string): void => {
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw new ValidationException("Intervalul orar nu este valid.", endField);
  }

  if (endMs <= startMs) {
    throw new ValidationException(`${endField} trebuie sa fie dupa data de inceput.`, endField);
  }

  if (endMs - startMs > maxHours * 60 * 60 * 1000) {
    throw new ValidationException(
      `Intervalul nu poate depasi ${maxHours} ore.`,
      endField,
    );
  }
};

export class AppointmentHoldsValidator {
  validateRequestKey(rawValue: unknown): string {
    if (typeof rawValue !== "string" || !APPOINTMENT_HOLD_KEY_PATTERN.test(rawValue.trim())) {
      throw new ValidationException(
        "Headerul X-Request-Key este obligatoriu (1-128 caractere din [A-Za-z0-9._:-]).",
        "x-request-key",
      );
    }

    return rawValue.trim();
  }

  validateHoldId(rawValue: unknown): number {
    return validatePositiveInteger(rawValue, "hold_id");
  }

  validateCreateRequest(rawBody: unknown): ValidatedHoldCreateRequest {
    if (rawBody === null || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      throw new ValidationException("Corpul cererii trebuie sa fie un obiect JSON.", "body");
    }

    const body = rawBody as Record<string, unknown>;
    const extraField = getFirstDisallowedKey(body, [...APPOINTMENT_HOLD_CREATE_ALLOWED_KEYS]);

    if (extraField !== null) {
      throw new ValidationException(`Campul ${extraField} nu este permis pentru aceasta operatie.`, extraField);
    }

    const doctorId = validatePositiveInteger(body.doctor_id, "doctor_id");

    if (typeof body.start_date_time !== "string" || typeof body.end_date_time !== "string") {
      throw new ValidationException("Intervalul orar este obligatoriu.", "start_date_time");
    }

    const startDateTime = parseIsoDateTime(body.start_date_time, "start_date_time");
    const endDateTime = parseIsoDateTime(body.end_date_time, "end_date_time");

    if (startDateTime === undefined || endDateTime === undefined) {
      throw new ValidationException("Intervalul orar este obligatoriu.", "start_date_time");
    }

    validateInterval(startDateTime, endDateTime, MAX_HOLD_WINDOW_HOURS, "end_date_time");

    return { doctor_id: doctorId, start_date_time: startDateTime, end_date_time: endDateTime };
  }

  validateListRequest(rawQuery: Record<string, unknown>): ValidatedHoldListRequest {
    const extraField = getFirstDisallowedKey(rawQuery, [...APPOINTMENT_HOLD_LIST_ALLOWED_KEYS]);

    if (extraField !== null) {
      throw new ValidationException(`Parametrul ${extraField} nu este permis.`, extraField);
    }

    const doctorId = validatePositiveInteger(rawQuery.doctor_id, "doctor_id");

    if (typeof rawQuery.date_from !== "string" || typeof rawQuery.date_to !== "string") {
      throw new ValidationException("date_from si date_to sunt obligatorii.", "date_from");
    }

    const dateFrom = parseIsoDateTime(rawQuery.date_from, "date_from");
    const dateTo = parseIsoDateTime(rawQuery.date_to, "date_to");

    if (dateFrom === undefined || dateTo === undefined) {
      throw new ValidationException("date_from si date_to sunt obligatorii.", "date_from");
    }

    validateInterval(dateFrom, dateTo, MAX_HOLD_LIST_WINDOW_HOURS, "date_to");

    return { doctor_id: doctorId, date_from: dateFrom, date_to: dateTo };
  }
}
