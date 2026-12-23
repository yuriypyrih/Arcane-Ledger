import type { Request, Response } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import type { AuthenticatedLocals } from "../middleware/authMiddleware.js";
import {
  addPictureToLibrary,
  getPictureLibrary,
  getTableView,
  removePictureFromLibrary,
  setShownPicture
} from "../services/tableViewService.js";

type TableResponse = Response<unknown, AuthenticatedLocals>;

const ids = (request: Request, response: TableResponse) => ({
  campaignId: request.params.campaignId ?? "",
  userId: response.locals.authUser.id as string
});

export const getCampaignTableView = asyncHandler(async (request: Request, response: TableResponse) => {
  response.json(await getTableView(ids(request, response)));
});

export const getCampaignPictureLibrary = asyncHandler(async (request: Request, response: TableResponse) => {
  response.json(await getPictureLibrary(ids(request, response)));
});

export const addCampaignPicture = asyncHandler(async (request: Request, response: TableResponse) => {
  response.status(201).json(await addPictureToLibrary({ ...ids(request, response), payload: request.body }));
});

export const removeCampaignPicture = asyncHandler(async (request: Request, response: TableResponse) => {
  response.json(
    await removePictureFromLibrary({ ...ids(request, response), pictureId: request.params.pictureId ?? "" })
  );
});

export const setCampaignShownPicture = asyncHandler(async (request: Request, response: TableResponse) => {
  response.json(await setShownPicture({ ...ids(request, response), payload: request.body }));
});
