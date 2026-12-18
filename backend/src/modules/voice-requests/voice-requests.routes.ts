import { Router } from "express";
import type { RequestHandler } from "express";
import { VOICE_REQUESTS_ROUTE_PATHS } from "./constants/voice-requests.constants";
import { VoiceRequestsController } from "./controllers/voice-requests.controller";

export const createVoiceRequestsRouter = (
  voiceRequestsController: VoiceRequestsController,
  authMiddleware: RequestHandler,
): Router => {
  const router = Router();

  router.get(
    VOICE_REQUESTS_ROUTE_PATHS.root,
    authMiddleware,
    voiceRequestsController.voiceRequestsList.bind(voiceRequestsController),
  );

  router.get(
    VOICE_REQUESTS_ROUTE_PATHS.byId,
    authMiddleware,
    voiceRequestsController.voiceRequestsGetById.bind(voiceRequestsController),
  );

  router.patch(
    VOICE_REQUESTS_ROUTE_PATHS.status,
    authMiddleware,
    voiceRequestsController.voiceRequestsUpdateStatus.bind(voiceRequestsController),
  );

  return router;
};
