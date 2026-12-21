import { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { Campaign } from "../models/Campaign.js";
import { GameSession, type GameSessionDocument } from "../models/GameSession.js";
import {
  assertCampaignRole,
  listCampaignPlayers,
  type CampaignMembershipRole,
  type CampaignMembershipSource,
  type CampaignPlayerRecord
} from "./campaignMembershipService.js";
import {
  OBJECT_ID_PATTERN,
  normalizeAttendedUserIds,
  normalizeAvailabilityAnswer,
  normalizeCreateGameSessionPayload,
  normalizeHiddenFlag,
  normalizeUpdateGameSessionPayload
} from "./gameSessionInput.js";
import {
  notifyPlayersOfNewSession,
  notifyPlayersOfReschedule,
  type SessionEmailCampaign
} from "./gameSessionEmailService.js";
import { toGameSessionRecord, type GameSessionViewer } from "./gameSessionRecords.js";
import { campaignTopic, publishRealtimeEvent } from "./realtimeEventBus.js";

type CampaignAccess = {
  campaign: CampaignMembershipSource;
  emailCampaign: SessionEmailCampaign;
  campaignObjectId: Types.ObjectId;
  viewer: GameSessionViewer;
};

function sessionNotFound() {
  return new AppError("Session was not found.", 404, "SESSION_NOT_FOUND");
}

function invalidState(message: string) {
  return new AppError(message, 409, "SESSION_INVALID_STATE");
}

function revisionConflict() {
  return new AppError(
    "This session was changed by someone else. Reload and try again.",
    409,
    "SESSION_REVISION_CONFLICT"
  );
}

function isDuplicateKeyError(error: unknown) {
  return (
    typeof error === "object" && error !== null && (error as { code?: unknown }).code === 11000
  );
}

async function loadCampaignAccess(
  campaignId: string,
  userId: string,
  requiredRole: CampaignMembershipRole
): Promise<CampaignAccess> {
  if (!OBJECT_ID_PATTERN.test(campaignId)) {
    throw new AppError("Campaign id is invalid.", 400, "INVALID_CAMPAIGN_ID");
  }

  const campaign = await Campaign.findById(campaignId).select("name ownerId selectedPartyId").lean().exec();

  if (!campaign) {
    throw new AppError("Campaign was not found.", 404, "CAMPAIGN_NOT_FOUND");
  }

  // Membership is derived on every request: outsiders get 404, players get 403 on GM routes.
  const role = await assertCampaignRole(campaign, userId, requiredRole);

  return {
    campaign,
    emailCampaign: {
      id: campaign._id.toString(),
      name: campaign.name,
      ownerId: campaign.ownerId,
      selectedPartyId: campaign.selectedPartyId
    },
    campaignObjectId: campaign._id,
    viewer: { userId, role }
  };
}

async function findSessionDocument(campaignObjectId: Types.ObjectId, sessionId: string) {
  if (!OBJECT_ID_PATTERN.test(sessionId)) {
    throw sessionNotFound();
  }

  const session = await GameSession.findOne({ _id: sessionId, campaignId: campaignObjectId }).exec();

  if (!session) {
    throw sessionNotFound();
  }

  return session;
}

async function publishSessionChanged(campaignObjectId: Types.ObjectId) {
  try {
    await publishRealtimeEvent({
      type: "session.changed",
      topics: [campaignTopic(campaignObjectId.toString())]
    });
  } catch (error) {
    // Events are hints. A failed publish must never fail the write that already succeeded.
    console.warn("Could not publish a session event.", error);
  }
}

function toEmailSession(session: GameSessionDocument) {
  return {
    id: session.id,
    title: session.title,
    scheduledAt: new Date(session.scheduledAt),
    durationMinutes: session.durationMinutes
  };
}

async function respondWithSession(access: CampaignAccess, session: GameSessionDocument) {
  const players = await listCampaignPlayers(access.campaign);

  return { session: toGameSessionRecord(session, access.viewer, players) };
}

export async function listGameSessions(options: { campaignId: string; userId: string }) {
  const access = await loadCampaignAccess(options.campaignId, options.userId, "player");
  const [sessions, players] = await Promise.all([
    GameSession.find({ campaignId: access.campaignObjectId }).sort({ scheduledAt: -1 }).exec(),
    listCampaignPlayers(access.campaign)
  ]);
  const records = sessions.map((session) => toGameSessionRecord(session, access.viewer, players));

  if (access.viewer.role === "owner") {
    return { sessions: records };
  }

  const userObjectId = new Types.ObjectId(options.userId);

  return {
    sessions: records,
    ownAttendedCount: sessions.filter(
      (session) =>
        session.status === "ended" &&
        session.attendedUserIds.some((attendedId) => attendedId.equals(userObjectId))
    ).length
  };
}

export async function getGameSession(options: {
  campaignId: string;
  sessionId: string;
  userId: string;
}) {
  const access = await loadCampaignAccess(options.campaignId, options.userId, "player");
  const session = await findSessionDocument(access.campaignObjectId, options.sessionId);

  return respondWithSession(access, session);
}

export async function createGameSession(options: {
  campaignId: string;
  userId: string;
  payload: unknown;
}) {
  const access = await loadCampaignAccess(options.campaignId, options.userId, "owner");
  const payload = normalizeCreateGameSessionPayload(options.payload);
  const session = await GameSession.create({
    campaignId: access.campaignObjectId,
    title: payload.title,
    scheduledAt: payload.scheduledAt,
    durationMinutes: payload.durationMinutes
  });

  await publishSessionChanged(access.campaignObjectId);
  void notifyPlayersOfNewSession(access.emailCampaign, toEmailSession(session));

  return respondWithSession(access, session);
}

/**
 * GM edit with a revision guard. A new `scheduledAt` applies at once and clears all
 * availability answers. Ended sessions only accept recap edits.
 */
export async function updateGameSession(options: {
  campaignId: string;
  sessionId: string;
  userId: string;
  payload: unknown;
}) {
  const access = await loadCampaignAccess(options.campaignId, options.userId, "owner");
  const payload = normalizeUpdateGameSessionPayload(options.payload);
  const current = await findSessionDocument(access.campaignObjectId, options.sessionId);

  if (current.revision !== payload.revision) {
    throw revisionConflict();
  }

  if (current.status === "cancelled") {
    throw invalidState("A cancelled session cannot be edited.");
  }

  if (payload.scheduledAt !== undefined && current.status !== "planned") {
    throw invalidState("Only a planned session can be rescheduled.");
  }

  if (
    current.status === "ended" &&
    (payload.title !== undefined || payload.durationMinutes !== undefined)
  ) {
    throw invalidState("An ended session only allows recap edits.");
  }

  if (payload.recap !== undefined && current.status === "planned") {
    throw invalidState("A recap can be written once the session has started.");
  }

  const changes: Record<string, unknown> = {};

  if (payload.title !== undefined) {
    changes.title = payload.title;
  }

  if (payload.durationMinutes !== undefined) {
    changes.durationMinutes = payload.durationMinutes;
  }

  if (payload.recap !== undefined) {
    changes.recap = payload.recap;
  }

  if (
    payload.scheduledAt !== undefined &&
    payload.scheduledAt.getTime() !== new Date(current.scheduledAt).getTime()
  ) {
    changes.scheduledAt = payload.scheduledAt;
    changes.availability = [];
  }

  const updated = await GameSession.findOneAndUpdate(
    { _id: current._id, campaignId: access.campaignObjectId, revision: payload.revision },
    { $set: changes, $inc: { revision: 1 } },
    { new: true, runValidators: true }
  ).exec();

  if (!updated) {
    throw revisionConflict();
  }

  await publishSessionChanged(access.campaignObjectId);

  if (changes.scheduledAt !== undefined) {
    void notifyPlayersOfReschedule(access.emailCampaign, toEmailSession(updated));
  }

  return respondWithSession(access, updated);
}

export async function cancelGameSession(options: {
  campaignId: string;
  sessionId: string;
  userId: string;
}) {
  const access = await loadCampaignAccess(options.campaignId, options.userId, "owner");
  const current = await findSessionDocument(access.campaignObjectId, options.sessionId);

  if (current.status === "cancelled") {
    return respondWithSession(access, current);
  }

  if (current.status === "live") {
    throw invalidState("A live session cannot be cancelled. End it instead.");
  }

  if (current.status === "ended") {
    throw invalidState("An ended session cannot be cancelled.");
  }

  const updated = await GameSession.findOneAndUpdate(
    { _id: current._id, campaignId: access.campaignObjectId, status: "planned" },
    { $set: { status: "cancelled" }, $inc: { revision: 1 } },
    { new: true }
  ).exec();

  if (!updated) {
    // The status changed between the read and the write; report the current truth.
    return cancelGameSession(options);
  }

  await publishSessionChanged(access.campaignObjectId);

  return respondWithSession(access, updated);
}

export async function startGameSession(options: {
  campaignId: string;
  sessionId: string;
  userId: string;
}) {
  const access = await loadCampaignAccess(options.campaignId, options.userId, "owner");
  const current = await findSessionDocument(access.campaignObjectId, options.sessionId);

  if (current.status === "live") {
    return respondWithSession(access, current);
  }

  if (current.status !== "planned") {
    throw invalidState("Only a planned session can be started.");
  }

  let updated: GameSessionDocument | null;

  try {
    updated = await GameSession.findOneAndUpdate(
      { _id: current._id, campaignId: access.campaignObjectId, status: "planned" },
      { $set: { status: "live" }, $inc: { revision: 1 } },
      { new: true }
    ).exec();
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError(
        "Another session is already live in this campaign.",
        409,
        "SESSION_ALREADY_LIVE"
      );
    }

    throw error;
  }

  if (!updated) {
    return startGameSession(options);
  }

  await publishSessionChanged(access.campaignObjectId);

  return respondWithSession(access, updated);
}

export async function endGameSession(options: {
  campaignId: string;
  sessionId: string;
  userId: string;
}) {
  const access = await loadCampaignAccess(options.campaignId, options.userId, "owner");
  const current = await findSessionDocument(access.campaignObjectId, options.sessionId);

  if (current.status === "ended") {
    return respondWithSession(access, current);
  }

  if (current.status !== "live") {
    throw invalidState("Only a live session can be ended.");
  }

  // Attendance starts from the players who answered "yes" and are still in the party.
  // The GM corrects it afterwards.
  const players = await listCampaignPlayers(access.campaign);
  const playerIds = new Set(players.map((player) => player.userId));
  const attendedUserIds = current.availability
    .filter((entry) => entry.answer === "yes" && playerIds.has(entry.userId.toString()))
    .map((entry) => entry.userId);

  const updated = await GameSession.findOneAndUpdate(
    { _id: current._id, campaignId: access.campaignObjectId, status: "live" },
    { $set: { status: "ended", attendedUserIds }, $inc: { revision: 1 } },
    { new: true }
  ).exec();

  if (!updated) {
    return endGameSession(options);
  }

  await publishSessionChanged(access.campaignObjectId);

  return respondWithSession(access, updated);
}

export async function setGameSessionAvailability(options: {
  campaignId: string;
  sessionId: string;
  userId: string;
  payload: unknown;
}) {
  const access = await loadCampaignAccess(options.campaignId, options.userId, "player");

  if (access.viewer.role !== "player") {
    throw new AppError(
      "Only players answer availability.",
      403,
      "SESSION_PLAYER_REQUIRED"
    );
  }

  const answer = normalizeAvailabilityAnswer(options.payload);
  const current = await findSessionDocument(access.campaignObjectId, options.sessionId);

  if (current.status !== "planned") {
    throw new AppError(
      "Availability is only open for planned sessions.",
      409,
      "SESSION_AVAILABILITY_CLOSED"
    );
  }

  const userObjectId = new Types.ObjectId(options.userId);
  const filter = { _id: current._id, campaignId: access.campaignObjectId, status: "planned" as const };
  const replaced = await GameSession.updateOne(
    { ...filter, "availability.userId": userObjectId },
    { $set: { "availability.$.answer": answer } }
  ).exec();

  if (replaced.matchedCount === 0) {
    const added = await GameSession.updateOne(
      { ...filter, "availability.userId": { $ne: userObjectId } },
      { $push: { availability: { userId: userObjectId, answer } } }
    ).exec();

    if (added.matchedCount === 0) {
      // A parallel request from the same user added the entry first; replace it.
      await GameSession.updateOne(
        { ...filter, "availability.userId": userObjectId },
        { $set: { "availability.$.answer": answer } }
      ).exec();
    }
  }

  const updated = await findSessionDocument(access.campaignObjectId, options.sessionId);

  await publishSessionChanged(access.campaignObjectId);

  return respondWithSession(access, updated);
}

export async function setGameSessionHidden(options: {
  campaignId: string;
  sessionId: string;
  userId: string;
  payload: unknown;
}) {
  const access = await loadCampaignAccess(options.campaignId, options.userId, "player");
  const hidden = normalizeHiddenFlag(options.payload);
  const current = await findSessionDocument(access.campaignObjectId, options.sessionId);
  const userObjectId = new Types.ObjectId(options.userId);

  await GameSession.updateOne(
    { _id: current._id },
    hidden ? { $addToSet: { hiddenByUserIds: userObjectId } } : { $pull: { hiddenByUserIds: userObjectId } }
  ).exec();

  const updated = await findSessionDocument(access.campaignObjectId, options.sessionId);

  return respondWithSession(access, updated);
}

export async function setGameSessionAttendance(options: {
  campaignId: string;
  sessionId: string;
  userId: string;
  payload: unknown;
}) {
  const access = await loadCampaignAccess(options.campaignId, options.userId, "owner");
  const attendedUserIds = normalizeAttendedUserIds(options.payload);
  const current = await findSessionDocument(access.campaignObjectId, options.sessionId);

  if (current.status !== "live" && current.status !== "ended") {
    throw invalidState("Attendance can be set once the session has started.");
  }

  const players: CampaignPlayerRecord[] = await listCampaignPlayers(access.campaign);
  const playerIds = new Set(players.map((player) => player.userId));

  if (attendedUserIds.some((userId) => !playerIds.has(userId))) {
    throw new AppError(
      "Attendance can only list players of this campaign.",
      400,
      "SESSION_INVALID_ATTENDEE"
    );
  }

  const updated = await GameSession.findOneAndUpdate(
    { _id: current._id, campaignId: access.campaignObjectId },
    { $set: { attendedUserIds: attendedUserIds.map((userId) => new Types.ObjectId(userId)) } },
    { new: true }
  ).exec();

  if (!updated) {
    throw sessionNotFound();
  }

  await publishSessionChanged(access.campaignObjectId);

  return respondWithSession(access, updated);
}

export async function deleteCampaignGameSessions(campaignId: Types.ObjectId | string) {
  await GameSession.deleteMany({ campaignId }).exec();
}

export async function dismissRecapReminder(options: {
  campaignId: string;
  sessionId: string;
  userId: string;
}) {
  const access = await loadCampaignAccess(options.campaignId, options.userId, "owner");
  const current = await findSessionDocument(access.campaignObjectId, options.sessionId);

  if (current.status !== "ended") {
    throw invalidState("Only an ended session has a recap reminder.");
  }

  await GameSession.updateOne({ _id: current._id }, { $set: { recapReminderDismissedAt: new Date() } }).exec();

  const updated = await findSessionDocument(access.campaignObjectId, options.sessionId);

  await publishSessionChanged(access.campaignObjectId);

  return respondWithSession(access, updated);
}
