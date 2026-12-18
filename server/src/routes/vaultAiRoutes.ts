import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  getVaultAiStatusHandler,
  listVaultAiOperations,
  quickCaptureVault,
  undoVaultAiOperation
} from "../controllers/vaultAiController.js";
import type { VaultLocals } from "../middleware/requireVaultOwner.js";

const AI_WINDOW_MS = 10 * 60 * 1000;

/** Per signed-in user (not per IP): model calls cost money, so a few bursts per window are enough. */
const quickCaptureRateLimit = rateLimit({
  windowMs: AI_WINDOW_MS,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (_request, response) => (response.locals as VaultLocals).authUser._id.toString(),
  message: {
    error: {
      code: "RATE_LIMITED",
      message: "Too many Quick Capture requests. Try again in a few minutes."
    }
  }
});

/** Mounted at /campaigns/:campaignId/vault/ai after authentication and the owner check. */
const vaultAiRoutes = Router({ mergeParams: true });

vaultAiRoutes.get("/status", getVaultAiStatusHandler);
vaultAiRoutes.post("/quick-capture", quickCaptureRateLimit, quickCaptureVault);
vaultAiRoutes.get("/operations", listVaultAiOperations);
vaultAiRoutes.post("/operations/:operationId/undo", undoVaultAiOperation);

export { vaultAiRoutes };
