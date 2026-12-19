import { APPOINTMENT_STATUS_VALUES } from "../../../shared/enums/appointment-status.enum";
import { CONFIRMATION_STATUS_VALUES } from "../../../shared/enums/confirmation-status.enum";
import { InvalidEnumValueException } from "../../../shared/exceptions/invalid-enum-value.exception";
import { FieldNotAllowedException } from "../../../shared/exceptions/field-not-allowed.exception";
import { InvalidIdException } from "../../../shared/exceptions/invalid-id.exception";
import { RequiredFieldMissingException } from "../../../shared/exceptions/required-field-missing.exception";
import { ValidationException } from "../../../shared/exceptions/validation.exception";
import { parseIsoDateTime } from "../../../shared/filters/date-filter.utils";
import { resolveSortBy, resolveSortDirection } from "../../../shared/sorting/sorting.utils";
import { getFirstDisallowedKey } from "../../../shared/validators";
import { APPOINTMENTS_SORT_FIELDS } from "../constants/appointments.constants";
import type { AppointmentsConfirmRequestDto } from "../dto/appointments-confirm.request.dto";
import type { AppointmentsCreateRequestDto } from "../dto/appointments-create.request.dto";
import type { AppointmentsListRequestDto } from "../dto/appointments-list.request.dto";
import type { AppointmentsUpdateRequestDto } from "../dto/appointments-update.request.dto";

const CONFIRMABLE_CONFIRMATION_VALUES = ["Răspuns DA", "Răspuns NU", "Răspuns REPROGRAMEAZĂ"] as const;

export class AppointmentsValidator {
  validateAppointmentsListRequest(requestDto: AppointmentsListRequestDto): void {
    const allowedKeys = [
      "page",
      "page_size",
      "appointment_id",
      "doctor_id",
      "patient_id",
      "location_id",
      "appointment_status",
      "confirmation_status",
      "start_date_time_from",
      "start_date_time_to",
      "sort_by",
      "sort_direction",
    ];
    const extraField = getFirstDisallowedKey(requestDto as unknown as Record<string, unknown>, allowedKeys);

    if (extraField !== null) {
      throw new FieldNotAllowedException(undefined, extraField);
    }

    if (requestDto.page !== undefined) {
      if (!Number.isInteger(requestDto.page)) {
        throw new InvalidIdException(undefined, "page");
      }

      if (requestDto.page <= 0) {
        throw new ValidationException("page trebuie să fie mai mare decât 0.", "page");
      }
    }

    if (requestDto.page_size !== undefined) {
      if (!Number.isInteger(requestDto.page_size)) {
        throw new InvalidIdException(undefined, "page_size");
      }

      if (requestDto.page_size <= 0) {
        throw new ValidationException("page_size trebuie să fie mai mare decât 0.", "page_size");
      }
    }

    this.validateOptionalNumericId(requestDto.appointment_id, "appointment_id");
    this.validateOptionalNumericId(requestDto.location_id, "location_id");
    this.validateOptionalNumericId(requestDto.doctor_id, "doctor_id");
    this.validateOptionalNumericId(requestDto.patient_id, "patient_id");

    if (requestDto.appointment_status !== undefined && !APPOINTMENT_STATUS_VALUES.includes(requestDto.appointment_status)) {
      throw new InvalidEnumValueException(undefined, "appointment_status");
    }

    if (requestDto.confirmation_status !== undefined && !CONFIRMATION_STATUS_VALUES.includes(requestDto.confirmation_status)) {
      throw new InvalidEnumValueException(undefined, "confirmation_status");
    }

    const normalizedFrom = parseIsoDateTime(requestDto.start_date_time_from, "start_date_time_from");
    const normalizedTo = parseIsoDateTime(requestDto.start_date_time_to, "start_date_time_to");

    if (normalizedFrom !== undefined && normalizedTo !== undefined && new Date(normalizedTo) < new Date(normalizedFrom)) {
      throw new ValidationException("start_date_time_to trebuie să fie după start_date_time_from.", "start_date_time_to");
    }

    resolveSortBy(requestDto.sort_by, APPOINTMENTS_SORT_FIELDS, "appointment_id");
    resolveSortDirection(requestDto.sort_direction);
  }

  validateAppointmentsGetByIdParams(appointmentId: number): void {
    if (!Number.isInteger(appointmentId)) {
      throw new InvalidIdException(undefined, "appointment_id");
    }
  }

  validateAppointmentsCreateRequest(requestDto: AppointmentsCreateRequestDto & Record<string, unknown>): void {
    const allowedKeys = [
      "doctor_id",
      "patient_id",
      "new_patient",
      "start_date_time",
      "end_date_time",
      "appointment_notes",
      "hold_id",
      // MED-UX-WIZ-001: wizard-ul trimite locatia slotului ales (medicul poate avea program in
      // mai multe locatii in aceeasi zi). Fara ea in lista, POST /appointments raspundea
      // FIELD_NOT_ALLOWED si programarea din grila nu se putea salva.
      "location_id",
      // MED-VOICE-REQ-005: cererea vocală pe care o închide programarea creată din wizard.
      "voice_request_id",
    ];
    const extraField = getFirstDisallowedKey(requestDto as unknown as Record<string, unknown>, allowedKeys);

    if (extraField !== null) {
      throw new FieldNotAllowedException(undefined, extraField);
    }

    if (requestDto.hold_id !== undefined && requestDto.hold_id !== null) {
      if (!Number.isInteger(requestDto.hold_id) || requestDto.hold_id <= 0) {
        throw new InvalidIdException(undefined, "hold_id");
      }
    }

    if (requestDto.location_id !== undefined && requestDto.location_id !== null) {
      if (!Number.isInteger(requestDto.location_id) || requestDto.location_id <= 0) {
        throw new InvalidIdException(undefined, "location_id");
      }
    }

    if (requestDto.voice_request_id !== undefined && requestDto.voice_request_id !== null) {
      if (!Number.isInteger(requestDto.voice_request_id) || requestDto.voice_request_id <= 0) {
        throw new InvalidIdException(undefined, "voice_request_id");
      }
    }

    const hasNewPatient = requestDto.new_patient !== undefined && requestDto.new_patient !== null;

    if (hasNewPatient) {
      this.validateNewPatientDraft(requestDto.new_patient as unknown as Record<string, unknown>);

      if (requestDto.patient_id !== undefined && requestDto.patient_id !== null) {
        throw new ValidationException(
          "Trimiteti fie patient_id, fie new_patient, nu ambele.",
          "patient_id",
        );
      }
    }

    this.validateAppointmentWriteRequest(requestDto, { requirePatientId: !hasNewPatient });
  }

  private validateNewPatientDraft(draft: Record<string, unknown>): void {
    const allowedKeys = ["patient_display_name", "cnp", "city", "phone_number"];
    const extraField = getFirstDisallowedKey(draft, allowedKeys);

    if (extraField !== null) {
      throw new FieldNotAllowedException(undefined, `new_patient.${extraField}`);
    }

    if (typeof draft.patient_display_name !== "string" || draft.patient_display_name.trim().length < 2) {
      throw new ValidationException(
        "Numele pacientului nou este obligatoriu (minim 2 caractere).",
        "new_patient.patient_display_name",
      );
    }

    // MED-UX-WIZ-018: CNP-ul nu e obligatoriu la programare (se completeaza la recepție).
    // Daca e trimis și nu e gol, trebuie sa aiba exact 13 cifre.
    if (draft.cnp !== undefined && draft.cnp !== null) {
      if (typeof draft.cnp !== "string") {
        throw new ValidationException("CNP-ul pacientului nou trebuie sa aiba 13 cifre.", "new_patient.cnp");
      }

      const cnpTrim = draft.cnp.trim();

      if (cnpTrim !== "" && !/^\d{13}$/.test(cnpTrim)) {
        throw new ValidationException("CNP-ul pacientului nou trebuie sa aiba 13 cifre.", "new_patient.cnp");
      }
    }

    if (typeof draft.city !== "string" || draft.city.trim() === "") {
      throw new ValidationException("Localitatea pacientului nou este obligatorie.", "new_patient.city");
    }

    if (typeof draft.phone_number !== "string" || draft.phone_number.trim() === "") {
      throw new ValidationException("Telefonul pacientului nou este obligatoriu.", "new_patient.phone_number");
    }
  }

  validateAppointmentsUpdateRequest(requestDto: AppointmentsUpdateRequestDto): void {
    const allowedKeys = ["doctor_id", "patient_id", "start_date_time", "end_date_time", "appointment_notes"];
    const extraField = getFirstDisallowedKey(requestDto as unknown as Record<string, unknown>, allowedKeys);

    if (extraField !== null) {
      throw new FieldNotAllowedException(undefined, extraField);
    }

    this.validateAppointmentWriteRequest(requestDto);
  }

  validateAppointmentsConfirmRequest(requestDto: AppointmentsConfirmRequestDto): void {
    const allowedKeys = ["confirmation_status"];
    const extraField = getFirstDisallowedKey(requestDto as unknown as Record<string, unknown>, allowedKeys);

    if (extraField !== null) {
      throw new FieldNotAllowedException(undefined, extraField);
    }

    if (requestDto.confirmation_status === undefined || requestDto.confirmation_status === null) {
      throw new RequiredFieldMissingException(undefined, "confirmation_status");
    }

    if (!CONFIRMABLE_CONFIRMATION_VALUES.includes(requestDto.confirmation_status as (typeof CONFIRMABLE_CONFIRMATION_VALUES)[number])) {
      throw new InvalidEnumValueException(undefined, "confirmation_status");
    }
  }

  validateAppointmentsPublicToken(token: string): void {
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      throw new ValidationException("Link invalid.", "token");
    }
  }

  validateAppointmentsPublicRescheduleRequest(requestDto: { request_details?: unknown }): void {
    const allowedKeys = ["request_details"];
    const extraField = getFirstDisallowedKey(requestDto as Record<string, unknown>, allowedKeys);

    if (extraField !== null) {
      throw new FieldNotAllowedException(undefined, extraField);
    }

    if (requestDto.request_details !== undefined && typeof requestDto.request_details !== "string") {
      throw new ValidationException("Mesajul trebuie să fie text.", "request_details");
    }

    if (typeof requestDto.request_details === "string" && requestDto.request_details.length > 1000) {
      throw new ValidationException("Mesajul este prea lung.", "request_details");
    }
  }

  private validateOptionalNumericId(value: number | undefined, field: string): void {
    if (value !== undefined && !Number.isInteger(value)) {
      throw new InvalidIdException(undefined, field);
    }
  }

  private validateAppointmentWriteRequest(
    requestDto: AppointmentsCreateRequestDto | AppointmentsUpdateRequestDto,
    options: { requirePatientId?: boolean } = {},
  ): void {
    const requirePatientId = options.requirePatientId !== false;

    if (requestDto.doctor_id === undefined || requestDto.doctor_id === null) {
      throw new RequiredFieldMissingException(undefined, "doctor_id");
    }

    if (!Number.isInteger(requestDto.doctor_id)) {
      throw new InvalidIdException(undefined, "doctor_id");
    }

    if (requirePatientId) {
      if (requestDto.patient_id === undefined || requestDto.patient_id === null) {
        throw new RequiredFieldMissingException(undefined, "patient_id");
      }

      if (!Number.isInteger(requestDto.patient_id)) {
        throw new InvalidIdException(undefined, "patient_id");
      }
    }

    const normalizedStart = parseIsoDateTime(requestDto.start_date_time, "start_date_time");
    const normalizedEnd = parseIsoDateTime(requestDto.end_date_time, "end_date_time");

    if (normalizedStart === undefined) {
      throw new RequiredFieldMissingException(undefined, "start_date_time");
    }

    if (normalizedEnd === undefined) {
      throw new RequiredFieldMissingException(undefined, "end_date_time");
    }

    if (new Date(normalizedEnd) <= new Date(normalizedStart)) {
      throw new ValidationException("end_date_time trebuie să fie după start_date_time.", "end_date_time");
    }

    if (
      requestDto.appointment_notes !== undefined &&
      requestDto.appointment_notes !== null &&
      typeof requestDto.appointment_notes !== "string"
    ) {
      throw new ValidationException("appointment_notes trebuie să fie string sau null.", "appointment_notes");
    }
  }
}