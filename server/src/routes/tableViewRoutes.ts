import { Router } from "express";
import {
  addCampaignPicture,
  getCampaignPictureLibrary,
  getCampaignTableView,
  removeCampaignPicture,
  setCampaignShownPicture
} from "../controllers/tableViewController.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { tablePictureWriteRateLimit } from "../middleware/rateLimiters.js";

// Mounted at /campaigns/:campaignId/table.
const tableViewRoutes = Router({ mergeParams: true });

tableViewRoutes.get("/", requireAuth, getCampaignTableView);
tableViewRoutes.get("/pictures", requireAuth, getCampaignPictureLibrary);
tableViewRoutes.post("/pictures", requireAuth, tablePictureWriteRateLimit, addCampaignPicture);
tableViewRoutes.delete("/pictures/:pictureId", requireAuth, tablePictureWriteRateLimit, removeCampaignPicture);
tableViewRoutes.put("/picture", requireAuth, tablePictureWriteRateLimit, setCampaignShownPicture);

export { tableViewRoutes };
