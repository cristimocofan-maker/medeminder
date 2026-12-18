import { AppException } from "../../../shared/exceptions/app.exception";

export class VoiceRequestStatusConflictException extends AppException {
  constructor(currentStatus: string, handledBy: string | null) {
    const responsiblePart =
      handledBy === null ? "" : ` Responsabil: ${handledBy}.`;

    super(
      409,
      "VOICE_REQUEST_STATUS_CONFLICT",
      `Cererea are deja statusul "${currentStatus}".${responsiblePart} Reîncărcați lista.`,
      [
        {
          field: "status",
          error_code: "VOICE_REQUEST_STATUS_CONFLICT",
          message: `Cererea are deja statusul "${currentStatus}".`,
        },
      ],
    );
  }
}
