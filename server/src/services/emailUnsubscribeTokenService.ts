import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { getAppConfig } from "../config/env.js";
import { AppError } from "../errors/AppError.js";
import type { UserPreferences } from "../types/preferences.js";

export const UNSUBSCRIBE_KINDS = ["newSession", "reschedule"] as const;
export type UnsubscribeKind = (typeof UNSUBSCRIBE_KINDS)[number];

export const UNSUBSCRIBE_PREFERENCE_BY_KIND = {
  newSession: "emailNewSession",
  reschedule: "emailReschedule"
} as const satisfies Record<UnsubscribeKind, keyof UserPreferences>;

const UNSUBSCRIBE_AUDIENCE = "arcane-ledger:email-unsubscribe";

export type VerifiedUnsubscribeToken = {
  userId: string;
  kind: UnsubscribeKind;
};

/**
 * Login tokens are plain JWTs signed with JWT_SECRET and accepted for any `sub`.
 * Unsubscribe tokens therefore use a key derived for this purpose only: a token from an
 * email link can never be used as a login, and a login token can never unsubscribe anyone.
 */
function getUnsubscribeSecret(): string {
  const { jwtSecret } = getAppConfig();

  if (!jwtSecret) {
    throw new AppError("Missing JWT_SECRET environment variable.", 500, "MISSING_JWT_SECRET");
  }

  return crypto.createHmac("sha256", jwtSecret).update("email-unsubscribe:v1").digest("hex");
}

export function signUnsubscribeToken(userId: string, kind: UnsubscribeKind): string {
  return jwt.sign({ kind }, getUnsubscribeSecret(), {
    subject: userId,
    audience: UNSUBSCRIBE_AUDIENCE
  });
}

function invalidToken() {
  return new AppError(
    "This unsubscribe link is not valid.",
    400,
    "INVALID_UNSUBSCRIBE_TOKEN"
  );
}

export function verifyUnsubscribeToken(token: unknown): VerifiedUnsubscribeToken {
  if (typeof token !== "string" || token.length === 0 || token.length > 1000) {
    throw invalidToken();
  }

  let decoded: string | jwt.JwtPayload;

  try {
    decoded = jwt.verify(token, getUnsubscribeSecret(), { audience: UNSUBSCRIBE_AUDIENCE });
  } catch {
    throw invalidToken();
  }

  if (
    typeof decoded === "string" ||
    typeof decoded.sub !== "string" ||
    !(UNSUBSCRIBE_KINDS as readonly unknown[]).includes(decoded.kind)
  ) {
    throw invalidToken();
  }

  return { userId: decoded.sub, kind: decoded.kind as UnsubscribeKind };
}
