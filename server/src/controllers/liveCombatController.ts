import type { Request, Response } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import type { AuthenticatedLocals } from "../middleware/authMiddleware.js";
import {
  approveInitiative,
  getInitiativeBoard,
  requestInitiative,
  startSessionEncounter,
  submitInitiative
} from "../services/liveCombatService.js";

type CombatResponse = Response<unknown, AuthenticatedLocals>;

const userOf = (response: CombatResponse) => response.locals.authUser.id as string;
const campaignOf = (request: Request) => request.params.campaignId ?? "";

export const startCampaignSessionEncounter = asyncHandler(async (request: Request, response: CombatResponse) => {
  response.status(201).json(
    await startSessionEncounter({
      campaignId: campaignOf(request),
      sessionId: request.params.sessionId ?? "",
      userId: userOf(response),
      payload: request.body
    })
  );
});

export const getCampaignInitiative = asyncHandler(async (request: Request, response: CombatResponse) => {
  response.json(await getInitiativeBoard({ campaignId: campaignOf(request), userId: userOf(response) }));
});

export const requestCampaignInitiative = asyncHandler(async (request: Request, response: CombatResponse) => {
  response.json(await requestInitiative({ campaignId: campaignOf(request), userId: userOf(response) }));
});

export const submitCampaignInitiative = asyncHandler(async (request: Request, response: CombatResponse) => {
  response.json(
    await submitInitiative({
      campaignId: campaignOf(request),
      userId: userOf(response),
      characterId: request.params.characterId ?? "",
      payload: request.body
    })
  );
});

export const approveCampaignInitiative = asyncHandler(async (request: Request, response: CombatResponse) => {
  response.json(
    await approveInitiative({
      campaignId: campaignOf(request),
      userId: userOf(response),
      characterId: request.params.characterId ?? null,
      payload: request.body
    })
  );
});
