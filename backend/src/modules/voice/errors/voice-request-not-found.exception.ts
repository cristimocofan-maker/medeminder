import { AppException } from "../../../shared/exceptions/app.exception";

export class VoiceRequestNotFoundException extends AppException {
  constructor() {
    super(
      404,
      "VOICE_REQUEST_NOT_FOUND",
      "Cererea vocală nu a fost găsită.",
      [
        {
          field: "voice_request_id",
          error_code: "VOICE_REQUEST_NOT_FOUND",
          message: "Cererea vocală nu a fost găsită.",
        },
      ],
    );
  }
}
