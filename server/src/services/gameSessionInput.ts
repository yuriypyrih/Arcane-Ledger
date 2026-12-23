import { AppError } from "../errors/AppError.js";
import { GAME_SESSION_ANSWERS, type GameSessionAnswer } from "../models/GameSession.js";

const MAX_TITLE_LENGTH = 120;
const MIN_DURATION_MINUTES = 15;
const MAX_DURATION_MINUTES = 720;
const DEFAULT_DURATION_MINUTES = 180;
const MAX_RECAP_LENGTH = 20000;
const MIN_SCHEDULED_YEAR = 2000;
const MAX_SCHEDULED_YEAR = 2100;

export const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

export type CreateGameSessionPayload = {
  title: string;
  scheduledAt: Date;
  durationMinutes: number;
};

export type UpdateGameSessionPayload = {
  revision: number;
  title?: string;
  scheduledAt?: Date;
  durationMinutes?: number;
  recap?: string;
};

function invalid(message: string): never {
  throw new AppError(message, 400, "INVALID_SESSION_INPUT");
}

export function assertSessionBody(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    invalid("Request body must be a JSON object.");
  }

  return value as Record<string, unknown>;
}

function normalizeTitle(value: unknown) {
  if (typeof value !== "string") {
    invalid("Session title is required.");
  }

  const title = value.trim();

  if (title.length < 1 || title.length > MAX_TITLE_LENGTH) {
    invalid(`Session title must be 1 to ${MAX_TITLE_LENGTH} characters.`);
  }

  return title;
}

function normalizeScheduledAt(value: unknown) {
  if (typeof value !== "string") {
    invalid("Session time must be an ISO date-time string.");
  }

  const scheduledAt = new Date(value);
  const year = scheduledAt.getUTCFullYear();

  if (
    Number.isNaN(scheduledAt.getTime()) ||
    year < MIN_SCHEDULED_YEAR ||
    year > MAX_SCHEDULED_YEAR
  ) {
    invalid("Session time is not a valid date-time.");
  }

  return scheduledAt;
}

function normalizeDuration(value: unknown) {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < MIN_DURATION_MINUTES ||
    value > MAX_DURATION_MINUTES
  ) {
    invalid(
      `Session duration must be a whole number of minutes from ${MIN_DURATION_MINUTES} to ${MAX_DURATION_MINUTES}.`
    );
  }

  return value;
}

function normalizeRecap(value: unknown) {
  if (typeof value !== "string") {
    invalid("Session recap must be text.");
  }

  const recap = value.trim();

  if (recap.length > MAX_RECAP_LENGTH) {
    invalid(`Session recap must be at most ${MAX_RECAP_LENGTH} characters.`);
  }

  return recap;
}

export function normalizeRevision(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    invalid("Session revision is required.");
  }

  return value;
}

export function normalizeCreateGameSessionPayload(value: unknown): CreateGameSessionPayload {
  const body = assertSessionBody(value);

  return {
    title: normalizeTitle(body.title),
    scheduledAt: normalizeScheduledAt(body.scheduledAt),
    durationMinutes:
      body.durationMinutes === undefined
        ? DEFAULT_DURATION_MINUTES
        : normalizeDuration(body.durationMinutes)
  };
}

export function normalizeUpdateGameSessionPayload(value: unknown): UpdateGameSessionPayload {
  const body = assertSessionBody(value);
  const payload: UpdateGameSessionPayload = { revision: normalizeRevision(body.revision) };

  if (body.title !== undefined) {
    payload.title = normalizeTitle(body.title);
  }

  if (body.scheduledAt !== undefined) {
    payload.scheduledAt = normalizeScheduledAt(body.scheduledAt);
  }

  if (body.durationMinutes !== undefined) {
    payload.durationMinutes = normalizeDuration(body.durationMinutes);
  }

  if (body.recap !== undefined) {
    payload.recap = normalizeRecap(body.recap);
  }

  if (Object.keys(payload).length === 1) {
    invalid("Nothing to update.");
  }

  return payload;
}

export function normalizeAvailabilityAnswer(value: unknown): GameSessionAnswer {
  const body = assertSessionBody(value);
  const answer = body.answer;

  if (
    typeof answer !== "string" ||
    !(GAME_SESSION_ANSWERS as readonly string[]).includes(answer)
  ) {
    invalid("Availability answer must be yes, maybe or no.");
  }

  return answer as GameSessionAnswer;
}

export function normalizeHiddenFlag(value: unknown) {
  const body = assertSessionBody(value);

  if (typeof body.hidden !== "boolean") {
    invalid("Hidden flag must be true or false.");
  }

  return body.hidden;
}

export function normalizeAttendedUserIds(value: unknown) {
  const body = assertSessionBody(value);
  const ids = body.attendedUserIds;

  if (
    !Array.isArray(ids) ||
    ids.length > 200 ||
    ids.some((id) => typeof id !== "string" || !OBJECT_ID_PATTERN.test(id))
  ) {
    invalid("Attendance must be a list of user ids.");
  }

  return [...new Set(ids as string[])];
}
