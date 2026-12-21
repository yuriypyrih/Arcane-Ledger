import { Router } from "express";
import {
  approveCampaignInitiative,
  getCampaignInitiative,
  requestCampaignInitiative,
  submitCampaignInitiative
} from "../controllers/liveCombatController.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { sessionInteractionRateLimit } from "../middleware/rateLimiters.js";

// Mounted at /campaigns/:campaignId/combat.
const liveCombatRoutes = Router({ mergeParams: true });

liveCombatRoutes.get("/initiative", requireAuth, getCampaignInitiative);
liveCombatRoutes.post("/initiative/request", requireAuth, sessionInteractionRateLimit, requestCampaignInitiative);
liveCombatRoutes.post("/initiative/approve-all", requireAuth, sessionInteractionRateLimit, approveCampaignInitiative);
liveCombatRoutes.put("/initiative/:characterId", requireAuth, sessionInteractionRateLimit, submitCampaignInitiative);
liveCombatRoutes.post("/initiative/:characterId/approve", requireAuth, sessionInteractionRateLimit, approveCampaignInitiative);

export { liveCombatRoutes };
