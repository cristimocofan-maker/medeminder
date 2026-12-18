import { CHANNEL_TYPE_VALUES } from "../../../shared/enums/channel-type.enum";
import { FieldNotAllowedException } from "../../../shared/exceptions/field-not-allowed.exception";
import { InvalidEnumValueException } from "../../../shared/exceptions/invalid-enum-value.exception";
import { RequiredFieldMissingException } from "../../../shared/exceptions/required-field-missing.exception";
import { ValidationException } from "../../../shared/exceptions/validation.exception";
import { getFirstDisallowedKey } from "../../../shared/validators";
import type { ClinicSettingsUpdateRequestDto } from "../dto/clinic-settings-update.request.dto";

export class ClinicSettingsValidator {
  validateClinicSettingsUpdateRequest(requestDto: ClinicSettingsUpdateRequestDto): void {
    const allowedKeys = [
      "timezone",
      "default_channel_type",
      "appointment_reminder_hours_before",
      "follow_up_delay_days",
      "sms_template_confirmation",
      "sms_template_reminder",
      "sms_template_reschedule",
      "sms_template_cancel",
      "sms_template_follow_up",
      "sms_provider_name",
      "sms_sender_name",
      "sms_username",
      "sms_password",
      "sms_token",
      "sms_is_primary_gateway",
      "sms_patient_action_base_path",
      "sms_test_number",
      "sms_test_message",
    ];
    const extraField = getFirstDisallowedKey(requestDto as unknown as Record<string, unknown>, allowedKeys);

    if (extraField !== null) {
      throw new FieldNotAllowedException(undefined, extraField);
    }

    if (requestDto.timezone === undefined || requestDto.timezone === null || requestDto.timezone.trim() === "") {
      throw new RequiredFieldMissingException(undefined, "timezone");
    }

    if (requestDto.timezone.length > 100) {
      throw new ValidationException("timezone trebuie să aibă cel mult 100 de caractere.", "timezone");
    }

    if (requestDto.default_channel_type === undefined || requestDto.default_channel_type === null) {
      throw new RequiredFieldMissingException(undefined, "default_channel_type");
    }

    if (!CHANNEL_TYPE_VALUES.includes(requestDto.default_channel_type)) {
      throw new InvalidEnumValueException(undefined, "default_channel_type");
    }

    if (!Number.isInteger(requestDto.appointment_reminder_hours_before)) {
      throw new ValidationException(
        "appointment_reminder_hours_before trebuie să fie număr întreg.",
        "appointment_reminder_hours_before",
      );
    }

    if (
      requestDto.appointment_reminder_hours_before < 1 ||
      requestDto.appointment_reminder_hours_before > 168
    ) {
      throw new ValidationException(
        "appointment_reminder_hours_before trebuie să fie între 1 și 168.",
        "appointment_reminder_hours_before",
      );
    }

    if (!Number.isInteger(requestDto.follow_up_delay_days)) {
      throw new ValidationException("follow_up_delay_days trebuie să fie număr întreg.", "follow_up_delay_days");
    }

    if (requestDto.follow_up_delay_days < 0 || requestDto.follow_up_delay_days > 365) {
      throw new ValidationException("follow_up_delay_days trebuie să fie între 0 și 365.", "follow_up_delay_days");
    }

    if (requestDto.sms_provider_name !== undefined && requestDto.sms_provider_name !== null && requestDto.sms_provider_name.length > 255) {
      throw new ValidationException("sms_provider_name trebuie să aibă cel mult 255 de caractere.", "sms_provider_name");
    }

    if (requestDto.sms_sender_name !== undefined && requestDto.sms_sender_name !== null && requestDto.sms_sender_name.length > 255) {
      throw new ValidationException("sms_sender_name trebuie să aibă cel mult 255 de caractere.", "sms_sender_name");
    }

    if (requestDto.sms_username !== undefined && requestDto.sms_username !== null && requestDto.sms_username.length > 255) {
      throw new ValidationException("sms_username trebuie să aibă cel mult 255 de caractere.", "sms_username");
    }

    if (requestDto.sms_password !== undefined && requestDto.sms_password !== null && requestDto.sms_password.length > 1024) {
      throw new ValidationException("sms_password este prea lung.", "sms_password");
    }

    if (requestDto.sms_token !== undefined && requestDto.sms_token !== null && requestDto.sms_token.length > 2048) {
      throw new ValidationException("sms_token este prea lung.", "sms_token");
    }

    if (requestDto.sms_test_number !== undefined && requestDto.sms_test_number !== null && requestDto.sms_test_number.length > 32) {
      throw new ValidationException("sms_test_number este prea lung.", "sms_test_number");
    }

    if (requestDto.sms_test_message !== undefined && requestDto.sms_test_message !== null && requestDto.sms_test_message.length > 4096) {
      throw new ValidationException("sms_test_message este prea lung.", "sms_test_message");
    }

    if (requestDto.sms_patient_action_base_path !== undefined && requestDto.sms_patient_action_base_path !== null && requestDto.sms_patient_action_base_path.length > 255) {
      throw new ValidationException("sms_patient_action_base_path trebuie să aibă cel mult 255 de caractere.", "sms_patient_action_base_path");
    }

    const templateFields = [
      "sms_template_confirmation",
      "sms_template_reminder",
      "sms_template_reschedule",
      "sms_template_cancel",
      "sms_template_follow_up",
    ] as const;

    templateFields.forEach((fieldName) => {
      const value = requestDto[fieldName];

      if (value !== undefined && value !== null && value.length > 4000) {
        throw new ValidationException(`${fieldName} este prea lung.`, fieldName);
      }
    });
  }
}