import type { Request, Response } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import type { AuthenticatedLocals } from "../middleware/authMiddleware.js";
import {
  cancelGameSession,
  createGameSession,
  dismissRecapReminder,
  endGameSession,
  getGameSession,
  listGameSessions,
  setGameSessionAttendance,
  setGameSessionAvailability,
  setGameSessionHidden,
  startGameSession,
  updateGameSession
} from "../services/gameSessionService.js";

type SessionResponse = Response<unknown, AuthenticatedLocals>;

function readIds(request: Request, response: SessionResponse) {
  return {
    campaignId: request.params.campaignId ?? "",
    sessionId: request.params.sessionId ?? "",
    userId: response.locals.authUser.id as string
  };
}

export const listCampaignGameSessions = asyncHandler(
  async (request: Request, response: SessionResponse) => {
    const { campaignId, userId } = readIds(request, response);

    response.json(await listGameSessions({ campaignId, userId }));
  }
);

export const createCampaignGameSession = asyncHandler(
  async (request: Request, response: SessionResponse) => {
    const { campaignId, userId } = readIds(request, response);

    response.status(201).json(await createGameSession({ campaignId, userId, payload: request.body }));
  }
);

export const getCampaignGameSession = asyncHandler(
  async (request: Request, response: SessionResponse) => {
    response.json(await getGameSession(readIds(request, response)));
  }
);

export const updateCampaignGameSession = asyncHandler(
  async (request: Request, response: SessionResponse) => {
    response.json(await updateGameSession({ ...readIds(request, response), payload: request.body }));
  }
);

export const cancelCampaignGameSession = asyncHandler(
  async (request: Request, response: SessionResponse) => {
    response.json(await cancelGameSession(readIds(request, response)));
  }
);

export const startCampaignGameSession = asyncHandler(
  async (request: Request, response: SessionResponse) => {
    response.json(await startGameSession(readIds(request, response)));
  }
);

export const endCampaignGameSession = asyncHandler(
  async (request: Request, response: SessionResponse) => {
    response.json(await endGameSession(readIds(request, response)));
  }
);

export const setCampaignGameSessionAvailability = asyncHandler(
  async (request: Request, response: SessionResponse) => {
    response.json(
      await setGameSessionAvailability({ ...readIds(request, response), payload: request.body })
    );
  }
);

export const setCampaignGameSessionHidden = asyncHandler(
  async (request: Request, response: SessionResponse) => {
    response.json(await setGameSessionHidden({ ...readIds(request, response), payload: request.body }));
  }
);

export const setCampaignGameSessionAttendance = asyncHandler(
  async (request: Request, response: SessionResponse) => {
    response.json(
      await setGameSessionAttendance({ ...readIds(request, response), payload: request.body })
    );
  }
);

export const dismissCampaignGameSessionRecapReminder = asyncHandler(
  async (request: Request, response: SessionResponse) => {
    response.json(await dismissRecapReminder(readIds(request, response)));
  }
);
