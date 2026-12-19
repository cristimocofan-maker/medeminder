import { FieldNotAllowedException } from "../../../shared/exceptions/field-not-allowed.exception";
import { RequiredFieldMissingException } from "../../../shared/exceptions/required-field-missing.exception";
import { ValidationException } from "../../../shared/exceptions/validation.exception";
import { getFirstDisallowedKey } from "../../../shared/validators";
import type { AuthMeDoctorRequestDto } from "../dto/auth-me-doctor.request.dto";
import type { AuthLoginRequestDto } from "../dto/auth-login.request.dto";

export class AuthValidator {
  validateAuthLoginRequest(requestDto: AuthLoginRequestDto): void {
    const allowedKeys = ["email", "password"];
    const extraField = getFirstDisallowedKey(requestDto as unknown as Record<string, unknown>, allowedKeys);

    if (extraField !== null) {
      throw new FieldNotAllowedException(undefined, extraField);
    }

    if (requestDto.email === undefined || requestDto.email.trim() === "") {
      throw new RequiredFieldMissingException(undefined, "email");
    }

    if (!requestDto.email.includes("@")) {
      throw new ValidationException("Email invalid.", "email");
    }

    if (requestDto.password === undefined || requestDto.password.trim() === "") {
      throw new RequiredFieldMissingException(undefined, "password");
    }
  }

  /**
   * MED-RBAC-005: „sunt și medic” — câmpul `doctor_id` este obligatoriu ca cheie, dar poate fi
   * `null` (managerul NU este medic — nu este obligatoriu).
   */
  validateAuthMeDoctorRequest(requestDto: AuthMeDoctorRequestDto): void {
    const allowedKeys = ["doctor_id"];
    const extraField = getFirstDisallowedKey(requestDto as unknown as Record<string, unknown>, allowedKeys);

    if (extraField !== null) {
      throw new FieldNotAllowedException(undefined, extraField);
    }

    if (requestDto.doctor_id === undefined) {
      throw new RequiredFieldMissingException(undefined, "doctor_id");
    }

    if (requestDto.doctor_id !== null && (!Number.isInteger(requestDto.doctor_id) || requestDto.doctor_id <= 0)) {
      throw new ValidationException("Medicul ales nu este valid.", "doctor_id");
    }
  }
}