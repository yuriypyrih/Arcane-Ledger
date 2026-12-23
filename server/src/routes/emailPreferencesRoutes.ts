import express, { Router } from "express";
import {
  confirmUnsubscribe,
  showUnsubscribePage
} from "../controllers/emailPreferencesController.js";
import { emailUnsubscribeRateLimit } from "../middleware/rateLimiters.js";

// No login: the signed token in the email link is the credential. It is scoped to one user and
// one email type, and cannot be used as a login token.
const emailPreferencesRoutes = Router();

emailPreferencesRoutes.get("/unsubscribe", emailUnsubscribeRateLimit, showUnsubscribePage);
emailPreferencesRoutes.post(
  "/unsubscribe",
  emailUnsubscribeRateLimit,
  express.urlencoded({ extended: false, limit: "4kb" }),
  confirmUnsubscribe
);

export { emailPreferencesRoutes };
