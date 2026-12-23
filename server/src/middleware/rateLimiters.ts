import type { Request, Response } from "express";
import { ipKeyGenerator, rateLimit, type RateLimitRequestHandler } from "express-rate-limit";
import type { AuthenticatedLocals } from "./authMiddleware.js";
import { createRedisRateLimitStore } from "./redisRateLimitStore.js";

const MINUTE_MS = 60 * 1000;
const SESSION_MUTATION_WINDOW_MS = 15 * MINUTE_MS;
const SESSION_MUTATION_LIMIT = 60;
const SESSION_INTERACTION_WINDOW_MS = 5 * MINUTE_MS;
const SESSION_INTERACTION_LIMIT = 60;
const TABLE_PICTURE_WRITE_WINDOW_MS = MINUTE_MS;
const TABLE_PICTURE_WRITE_LIMIT = 30;
const EVENT_STREAM_CONNECT_WINDOW_MS = MINUTE_MS;
const EVENT_STREAM_CONNECT_LIMIT = 30;
const EMAIL_UNSUBSCRIBE_WINDOW_MS = 15 * MINUTE_MS;
const EMAIL_UNSUBSCRIBE_LIMIT = 30;
export const OPEN_EVENT_STREAM_LIMIT_PER_USER = 5;

type AuthenticatedResponse = Response<unknown, Partial<AuthenticatedLocals>>;

type RateLimitPolicy = {
  name: string;
  windowMs: number;
  limit: number;
  buildKey: (request: Request, response: AuthenticatedResponse) => string;
};

function getUserKey(scope: string, request: Request, response: AuthenticatedResponse) {
  const userId = response.locals.authUser?.id;

  if (userId) {
    return `${scope}:user:${userId}`;
  }

  return `${scope}:ip:${ipKeyGenerator(request.ip ?? "unknown")}`;
}

function getCampaignKey(scope: string, request: Request) {
  const campaignId =
    typeof request.params?.campaignId === "string" ? request.params.campaignId : "unknown";

  return `${scope}:campaign:${campaignId}`;
}

export function createPolicyRateLimit(policy: RateLimitPolicy): RateLimitRequestHandler {
  return rateLimit({
    windowMs: policy.windowMs,
    limit: policy.limit,
    standardHeaders: true,
    legacyHeaders: false,
    store: createRedisRateLimitStore(policy.name),
    keyGenerator: (request, response) =>
      policy.buildKey(request, response as AuthenticatedResponse),
    handler: (_request, response) => {
      response.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many requests. Please try again later."
        }
      });
    }
  });
}

export const sessionMutationRateLimit = createPolicyRateLimit({
  name: "session-mutations",
  windowMs: SESSION_MUTATION_WINDOW_MS,
  limit: SESSION_MUTATION_LIMIT,
  buildKey: (request, response) => getUserKey("session-mutations", request, response)
});

export const sessionInteractionRateLimit = createPolicyRateLimit({
  name: "session-interactions",
  windowMs: SESSION_INTERACTION_WINDOW_MS,
  limit: SESSION_INTERACTION_LIMIT,
  buildKey: (request, response) => getUserKey("session-interactions", request, response)
});

export const tablePictureWriteRateLimit = createPolicyRateLimit({
  name: "table-picture-writes",
  windowMs: TABLE_PICTURE_WRITE_WINDOW_MS,
  limit: TABLE_PICTURE_WRITE_LIMIT,
  buildKey: (request) => getCampaignKey("table-picture-writes", request)
});

export const eventStreamConnectRateLimit = createPolicyRateLimit({
  name: "event-stream-connects",
  windowMs: EVENT_STREAM_CONNECT_WINDOW_MS,
  limit: EVENT_STREAM_CONNECT_LIMIT,
  buildKey: (request, response) => getUserKey("event-stream-connects", request, response)
});

export const emailUnsubscribeRateLimit = createPolicyRateLimit({
  name: "email-unsubscribe",
  windowMs: EMAIL_UNSUBSCRIBE_WINDOW_MS,
  limit: EMAIL_UNSUBSCRIBE_LIMIT,
  buildKey: (request, response) => getUserKey("email-unsubscribe", request, response)
});
