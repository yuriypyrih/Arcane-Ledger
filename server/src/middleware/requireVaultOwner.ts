import type { NextFunction, Request, Response } from "express";
import { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { Campaign } from "../models/Campaign.js";
import type { AuthenticatedLocals } from "./authMiddleware.js";
import type { VaultContext } from "../services/vaultValidation.js";

export type VaultLocals = AuthenticatedLocals & { vault: VaultContext };

/**
 * Only the campaign owner (GM) may touch vault data. A missing campaign and a campaign owned by
 * someone else answer identically so campaign existence does not leak.
 */
export function requireVaultOwner(
  request: Request,
  response: Response<unknown, VaultLocals>,
  next: NextFunction
) {
  const campaignId = request.params.campaignId ?? "";

  if (!Types.ObjectId.isValid(campaignId) || campaignId.length !== 24) {
    next(new AppError("Campaign id is invalid.", 400, "INVALID_CAMPAIGN_ID"));
    return;
  }

  const ownerId = response.locals.authUser._id;

  void Campaign.exists({ _id: new Types.ObjectId(campaignId), ownerId })
    .exec()
    .then((campaign) => {
      if (!campaign) {
        throw new AppError("Campaign was not found.", 404, "CAMPAIGN_NOT_FOUND");
      }

      response.locals.vault = { campaignId: new Types.ObjectId(campaignId), ownerId };
      next();
    })
    .catch(next);
}
