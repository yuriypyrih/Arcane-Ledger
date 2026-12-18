import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  collectAnalyticsEvents,
  getAnalyticsSummaryController
} from "../controllers/analyticsController.js";
import { filterAnalyticsBotRequest } from "../middleware/analyticsBotFilter.js";
import { requireAdmin, requireAuth } from "../middleware/authMiddleware.js";
import { createRedisRateLimitStore } from "../middleware/redisRateLimitStore.js";

const ANALYTICS_WINDOW_MS = 60 * 1000;

const analyticsRateLimit = rateLimit({
  windowMs: ANALYTICS_WINDOW_MS,
  limit: 120,
  store: createRedisRateLimitStore("analytics"),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: "RATE_LIMITED",
      message: "Too many analytics requests. Try again later."
    }
  }
});

const analyticsRoutes = Router();

analyticsRoutes.post("/events", analyticsRateLimit, filterAnalyticsBotRequest, collectAnalyticsEvents);
analyticsRoutes.get("/summary", requireAuth, requireAdmin, getAnalyticsSummaryController);

export { analyticsRoutes };
