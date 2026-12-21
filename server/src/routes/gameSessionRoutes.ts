import { Router } from "express";
import {
  cancelCampaignGameSession,
  createCampaignGameSession,
  dismissCampaignGameSessionRecapReminder,
  endCampaignGameSession,
  getCampaignGameSession,
  listCampaignGameSessions,
  setCampaignGameSessionAttendance,
  setCampaignGameSessionAvailability,
  setCampaignGameSessionHidden,
  startCampaignGameSession,
  updateCampaignGameSession
} from "../controllers/gameSessionController.js";
import { startCampaignSessionEncounter } from "../controllers/liveCombatController.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { sessionInteractionRateLimit, sessionMutationRateLimit } from "../middleware/rateLimiters.js";

// Mounted at /campaigns/:campaignId/sessions. Rate limits run after auth so they key on the user.
const gameSessionRoutes = Router({ mergeParams: true });

gameSessionRoutes.get("/", requireAuth, listCampaignGameSessions);
gameSessionRoutes.post("/", requireAuth, sessionMutationRateLimit, createCampaignGameSession);
gameSessionRoutes.get("/:sessionId", requireAuth, getCampaignGameSession);
gameSessionRoutes.patch("/:sessionId", requireAuth, sessionMutationRateLimit, updateCampaignGameSession);
gameSessionRoutes.post("/:sessionId/cancel", requireAuth, sessionMutationRateLimit, cancelCampaignGameSession);
gameSessionRoutes.post("/:sessionId/start", requireAuth, sessionMutationRateLimit, startCampaignGameSession);
gameSessionRoutes.post("/:sessionId/end", requireAuth, sessionMutationRateLimit, endCampaignGameSession);
gameSessionRoutes.patch(
  "/:sessionId/attendance",
  requireAuth,
  sessionMutationRateLimit,
  setCampaignGameSessionAttendance
);
gameSessionRoutes.put(
  "/:sessionId/availability",
  requireAuth,
  sessionInteractionRateLimit,
  setCampaignGameSessionAvailability
);
gameSessionRoutes.put(
  "/:sessionId/hidden",
  requireAuth,
  sessionInteractionRateLimit,
  setCampaignGameSessionHidden
);
gameSessionRoutes.post(
  "/:sessionId/encounter",
  requireAuth,
  sessionInteractionRateLimit,
  startCampaignSessionEncounter
);
gameSessionRoutes.post(
  "/:sessionId/recap-reminder/dismiss",
  requireAuth,
  sessionInteractionRateLimit,
  dismissCampaignGameSessionRecapReminder
);

export { gameSessionRoutes };
