import type { Request, Response } from "express";
import { AppError } from "../errors/AppError.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import type { AuthenticatedLocals } from "../middleware/authMiddleware.js";
import {
  hideCampaignTablePicture,
  removeCampaignTablePicture,
  saveCampaignTablePicture,
  showCampaignTablePicture
} from "../services/campaignTablePictureService.js";

type Locals = Response<unknown, AuthenticatedLocals>;

function getBody(request: Request) {
  if (typeof request.body !== "object" || request.body === null || Array.isArray(request.body)) {
    throw new AppError("Request body must be a JSON object.", 400, "INVALID_TABLE_PICTURE");
  }

  return request.body as Record<string, unknown>;
}

export const showTablePicture = asyncHandler(async (request: Request, response: Locals) => {
  response.json(
    await showCampaignTablePicture({
      body: getBody(request),
      campaignId: request.params.campaignId ?? "",
      ownerId: response.locals.authUser._id
    })
  );
});

export const hideTablePicture = asyncHandler(async (request: Request, response: Locals) => {
  response.json(
    await hideCampaignTablePicture({
      campaignId: request.params.campaignId ?? "",
      ownerId: response.locals.authUser._id
    })
  );
});

export const saveTablePicture = asyncHandler(async (request: Request, response: Locals) => {
  response.status(201).json(
    await saveCampaignTablePicture({
      body: getBody(request),
      campaignId: request.params.campaignId ?? "",
      ownerId: response.locals.authUser._id
    })
  );
});

export const deleteTablePicture = asyncHandler(async (request: Request, response: Locals) => {
  response.json(
    await removeCampaignTablePicture({
      campaignId: request.params.campaignId ?? "",
      ownerId: response.locals.authUser._id,
      pictureId: request.params.pictureId ?? ""
    })
  );
});
