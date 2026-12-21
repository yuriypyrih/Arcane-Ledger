import { Router } from "express";
import {
  getMyCombat,
  getMySessionBell,
  listMySessionCampaigns,
  streamMySessionEvents
} from "../controllers/userSessionController.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { eventStreamConnectRateLimit } from "../middleware/rateLimiters.js";

// Mounted at /sessions: views that span every campaign the signed-in user belongs to.
const userSessionRoutes = Router();

userSessionRoutes.get("/campaigns", requireAuth, listMySessionCampaigns);
userSessionRoutes.get("/combat", requireAuth, getMyCombat);
userSessionRoutes.get("/bell", requireAuth, getMySessionBell);
userSessionRoutes.get("/events", requireAuth, eventStreamConnectRateLimit, streamMySessionEvents);

export { userSessionRoutes };
