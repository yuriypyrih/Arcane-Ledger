import type { Request, Response } from "express";
import { AppError } from "../errors/AppError.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import type { AuthenticatedLocals } from "../middleware/authMiddleware.js";
import { OPEN_EVENT_STREAM_LIMIT_PER_USER } from "../middleware/rateLimiters.js";
import { subscribeToRealtimeEvents } from "../services/realtimeEventBus.js";
import {
  getMyCombatOverview,
  getSessionBell,
  listSessionCampaigns,
  listUserCampaignTopics
} from "../services/sessionOverviewService.js";

const HEARTBEAT_MS = 25_000;
// Streams end after this long so the topic list is rebuilt when memberships change.
// Browsers reconnect on their own and refetch, so nothing is missed.
const MAX_STREAM_LIFETIME_MS = 5 * 60 * 1000;

// Counted per server process. With several instances the real limit is per instance.
const openStreamsByUser = new Map<string, number>();

type UserResponse = Response<unknown, AuthenticatedLocals>;

export const listMySessionCampaigns = asyncHandler(async (_request: Request, response: UserResponse) => {
  response.json({ campaigns: await listSessionCampaigns(response.locals.authUser.id as string) });
});

export const getMyCombat = asyncHandler(async (_request: Request, response: UserResponse) => {
  response.json(await getMyCombatOverview(response.locals.authUser.id as string));
});

export const getMySessionBell = asyncHandler(async (_request: Request, response: UserResponse) => {
  response.json(await getSessionBell(response.locals.authUser.id as string));
});

/**
 * Server-Sent Events. Each event is only a hint (type, topics, time). The client refetches
 * the data it needs, so no campaign data ever travels on this stream.
 */
export const streamMySessionEvents = asyncHandler(async (request: Request, response: UserResponse) => {
  const userId = response.locals.authUser.id as string;
  const open = openStreamsByUser.get(userId) ?? 0;

  if (open >= OPEN_EVENT_STREAM_LIMIT_PER_USER) {
    throw new AppError("Too many open event streams.", 429, "EVENT_STREAM_LIMIT");
  }

  const topics = await listUserCampaignTopics(userId);

  openStreamsByUser.set(userId, open + 1);
  response.status(200).set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
  response.flushHeaders();
  response.write("retry: 3000\n\n");
  response.write("event: ready\ndata: {}\n\n");

  const unsubscribe = subscribeToRealtimeEvents(topics, (event) => {
    response.write(`event: realtime\ndata: ${JSON.stringify(event)}\n\n`);
  });
  const heartbeat = setInterval(() => response.write(": keep-alive\n\n"), HEARTBEAT_MS);
  const lifetime = setTimeout(() => response.end(), MAX_STREAM_LIFETIME_MS);
  let cleanedUp = false;

  const cleanup = () => {
    if (cleanedUp) {
      return;
    }

    cleanedUp = true;
    clearInterval(heartbeat);
    clearTimeout(lifetime);
    unsubscribe();

    const remaining = (openStreamsByUser.get(userId) ?? 1) - 1;

    if (remaining <= 0) {
      openStreamsByUser.delete(userId);
    } else {
      openStreamsByUser.set(userId, remaining);
    }
  };

  request.on("close", cleanup);
  response.on("close", cleanup);
});
