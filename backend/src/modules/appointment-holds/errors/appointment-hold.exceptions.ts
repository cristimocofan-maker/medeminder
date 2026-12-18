import { AppException } from "../../../shared/exceptions/app.exception";

export class AppointmentHoldConflictException extends AppException {
  constructor(message: string, field = "start_date_time") {
    super(409, "APPOINTMENT_HOLD_CONFLICT", message, [
      { field, error_code: "APPOINTMENT_HOLD_CONFLICT", message },
    ]);
  }
}

export class AppointmentHoldExpiredException extends AppException {
  constructor(message = "Rezervarea temporara a expirat. Alegeti din nou intervalul.") {
    super(409, "APPOINTMENT_HOLD_EXPIRED", message, [
      { field: "hold_id", error_code: "APPOINTMENT_HOLD_EXPIRED", message },
    ]);
  }
}

export class AppointmentHoldNotFoundException extends AppException {
  constructor() {
    super(404, "APPOINTMENT_HOLD_NOT_FOUND", "Rezervarea temporara nu a fost gasita.", [
      { field: "hold_id", error_code: "APPOINTMENT_HOLD_NOT_FOUND", message: "Rezervarea temporara nu a fost gasita." },
    ]);
  }
}
