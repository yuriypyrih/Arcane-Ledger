import { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import {
  Campaign,
  type CampaignLiveEncounterInitiativeRequestRecord
} from "../models/Campaign.js";
import { CharacterSheet } from "../models/CharacterSheet.js";
import { GameSession } from "../models/GameSession.js";
import { User } from "../models/User.js";
import { startCampaignLiveEncounterTracker } from "./campaignLiveEncounterTrackerService.js";
import { assertCampaignRole, type CampaignMembershipRole } from "./campaignMembershipService.js";
import { OBJECT_ID_PATTERN, assertSessionBody } from "./gameSessionInput.js";
import { submitMemberLiveEncounterInitiative } from "./liveEncounterPlayerInitiativeService.js";
import { publishSessionChanged } from "./sessionRealtime.js";

const MIN_INITIATIVE_TOTAL = -20;
const MAX_INITIATIVE_TOTAL = 100;
const TRACKER_PATH = "liveEncounterTracker";
const REQUESTS_PATH = `${TRACKER_PATH}.initiativeRequests`;

function invalid(message: string): never {
  throw new AppError(message, 400, "INVALID_LIVE_COMBAT_INPUT");
}

function invalidState(message: string, code = "LIVE_COMBAT_INVALID_STATE"): never {
  throw new AppError(message, 409, code);
}

function assertId(value: string, label: string) {
  if (!OBJECT_ID_PATTERN.test(value)) {
    invalid(`${label} is invalid.`);
  }
}

export function normalizeInitiativeTotal(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < MIN_INITIATIVE_TOTAL ||
    value > MAX_INITIATIVE_TOTAL
  ) {
    invalid(`Initiative must be a whole number from ${MIN_INITIATIVE_TOTAL} to ${MAX_INITIATIVE_TOTAL}.`);
  }

  return value;
}

async function loadCampaign(campaignId: string, userId: string, role: CampaignMembershipRole) {
  assertId(campaignId, "Campaign id");

  const campaign = await Campaign.findById(campaignId)
    .select("name ownerId selectedPartyId liveEncounterTracker")
    .lean()
    .exec();

  if (!campaign) {
    throw new AppError("Campaign was not found.", 404, "CAMPAIGN_NOT_FOUND");
  }

  const viewerRole = await assertCampaignRole(campaign, userId, role);

  return { campaign, viewerRole, campaignObjectId: campaign._id };
}

type RequestsSource = {
  partyMembers: Array<{ kind: string; characterId?: string }>;
  partyGroupId: Types.ObjectId;
  initiativeRequests?: CampaignLiveEncounterInitiativeRequestRecord[];
};

/** Adds an "initiative requested" entry for each player character that has none yet. */
async function openInitiativeRequests(
  campaignObjectId: Types.ObjectId,
  campaignOwnerId: Types.ObjectId,
  tracker: RequestsSource
) {
  const existing = new Set((tracker.initiativeRequests ?? []).map((entry) => entry.characterId));
  const characterIds = tracker.partyMembers
    .filter((member) => member.kind === "party-member" && member.characterId)
    .map((member) => member.characterId as string)
    .filter((id) => OBJECT_ID_PATTERN.test(id) && !existing.has(id));

  if (characterIds.length === 0) {
    return;
  }

  const characters = await CharacterSheet.find({
    _id: { $in: characterIds.map((id) => new Types.ObjectId(id)) },
    partyGroupId: tracker.partyGroupId,
    deletedAt: null,
    ownerId: { $ne: campaignOwnerId }
  })
    .select("_id ownerId")
    .lean()
    .exec();
  const now = new Date();
  const additions: CampaignLiveEncounterInitiativeRequestRecord[] = characters.map((character) => ({
    characterId: character._id.toString(),
    ownerId: character.ownerId,
    status: "requested",
    total: null,
    updatedAt: now
  }));

  if (additions.length === 0) {
    return;
  }

  await Campaign.updateOne(
    { _id: campaignObjectId, [TRACKER_PATH]: { $ne: null } },
    { $push: { [REQUESTS_PATH]: { $each: additions } } }
  ).exec();
}

/** GM starts the existing live encounter tracker from a live session. */
export async function startSessionEncounter(options: {
  campaignId: string;
  sessionId: string;
  userId: string;
  payload: unknown;
}) {
  const body = assertSessionBody(options.payload);
  const preparedEncounterId = typeof body.preparedEncounterId === "string" ? body.preparedEncounterId.trim() : "";

  if (!preparedEncounterId) {
    invalid("Prepared encounter id is required.");
  }

  const requestInitiative = body.requestInitiative !== false;

  assertId(options.sessionId, "Session id");

  const { campaign, campaignObjectId } = await loadCampaign(options.campaignId, options.userId, "owner");
  const session = await GameSession.findOne({ _id: options.sessionId, campaignId: campaignObjectId })
    .select("status")
    .lean()
    .exec();

  if (!session) {
    throw new AppError("Session was not found.", 404, "SESSION_NOT_FOUND");
  }

  if (session.status !== "live") {
    invalidState("An encounter can only be started during a live session.", "SESSION_INVALID_STATE");
  }

  await startCampaignLiveEncounterTracker({
    campaignId: options.campaignId,
    ownerId: new Types.ObjectId(options.userId),
    payload: { preparedEncounterId }
  });
  await GameSession.updateOne(
    { _id: options.sessionId },
    { $addToSet: { linkedEncounterIds: preparedEncounterId } }
  ).exec();

  if (requestInitiative) {
    const fresh = await Campaign.findById(campaignObjectId).select("liveEncounterTracker").lean().exec();

    if (fresh?.liveEncounterTracker) {
      await openInitiativeRequests(campaignObjectId, campaign.ownerId, fresh.liveEncounterTracker);
    }
  }

  await publishSessionChanged(campaignObjectId);

  return getInitiativeBoard({ campaignId: options.campaignId, userId: options.userId });
}

export async function requestInitiative(options: { campaignId: string; userId: string }) {
  const { campaign, campaignObjectId } = await loadCampaign(options.campaignId, options.userId, "owner");

  if (!campaign.liveEncounterTracker) {
    invalidState("There is no live encounter.", "LIVE_ENCOUNTER_NOT_FOUND");
  }

  await openInitiativeRequests(campaignObjectId, campaign.ownerId, campaign.liveEncounterTracker!);
  await publishSessionChanged(campaignObjectId);

  return getInitiativeBoard(options);
}

/**
 * A player submits the total they rolled. A first roll goes straight into the initiative order
 * (the GM can still correct it in the tracker). A later roll is only a request: the tracker shows
 * it on the character's card and the GM approves or denies it there.
 */
export async function submitInitiative(options: {
  campaignId: string;
  userId: string;
  characterId: string;
  payload: unknown;
}) {
  assertId(options.characterId, "Character id");

  const total = normalizeInitiativeTotal(assertSessionBody(options.payload).total);
  const { campaign, campaignObjectId } = await loadCampaign(options.campaignId, options.userId, "player");
  const result = await Campaign.updateOne(
    {
      _id: campaignObjectId,
      [REQUESTS_PATH]: {
        $elemMatch: {
          characterId: options.characterId,
          ownerId: new Types.ObjectId(options.userId),
          status: { $in: ["requested", "submitted"] }
        }
      }
    },
    {
      $set: {
        [`${REQUESTS_PATH}.$.status`]: "submitted",
        [`${REQUESTS_PATH}.$.total`]: total,
        [`${REQUESTS_PATH}.$.updatedAt`]: new Date()
      }
    }
  ).exec();

  if (result.matchedCount === 0) {
    invalidState("Initiative is not requested for this character.", "INITIATIVE_NOT_REQUESTED");
  }

  const partyGroupId = campaign.liveEncounterTracker?.partyGroupId;

  if (partyGroupId) {
    // Applies the roll (or stores a re-roll for GM approval) and closes the request on a first roll.
    await submitMemberLiveEncounterInitiative({
      ownerId: new Types.ObjectId(options.userId),
      partyGroupId: partyGroupId.toString(),
      payload: { characterId: options.characterId, initiative: total },
      campaignId: campaignObjectId
    });
  }

  await publishSessionChanged(campaignObjectId);

  return getInitiativeBoard({ campaignId: options.campaignId, userId: options.userId });
}

/** GM approves one submitted roll (optionally correcting the number) or all submitted rolls. */
export async function approveInitiative(options: {
  campaignId: string;
  userId: string;
  characterId: string | null;
  payload: unknown;
}) {
  const body = options.payload === undefined ? {} : assertSessionBody(options.payload);
  const { campaignObjectId } = await loadCampaign(options.campaignId, options.userId, "owner");
  const now = new Date();

  if (options.characterId === null) {
    // Approve all: only rolls the players have already submitted.
    const tracker = await Campaign.findById(campaignObjectId).select("liveEncounterTracker").lean().exec();
    const requests = tracker?.liveEncounterTracker?.initiativeRequests ?? [];

    for (const entry of requests) {
      if (entry.status === "submitted") {
        await Campaign.updateOne(
          { _id: campaignObjectId, [REQUESTS_PATH]: { $elemMatch: { characterId: entry.characterId, status: "submitted" } } },
          { $set: { [`${REQUESTS_PATH}.$.status`]: "approved", [`${REQUESTS_PATH}.$.updatedAt`]: now } }
        ).exec();
      }
    }
  } else {
    assertId(options.characterId, "Character id");

    const override = body.total === undefined ? undefined : normalizeInitiativeTotal(body.total);
    const filter =
      override === undefined
        ? { characterId: options.characterId, status: "submitted" }
        : { characterId: options.characterId, status: { $in: ["requested", "submitted"] } };
    const result = await Campaign.updateOne(
      { _id: campaignObjectId, [REQUESTS_PATH]: { $elemMatch: filter } },
      {
        $set: {
          [`${REQUESTS_PATH}.$.status`]: "approved",
          ...(override === undefined ? {} : { [`${REQUESTS_PATH}.$.total`]: override }),
          [`${REQUESTS_PATH}.$.updatedAt`]: now
        }
      }
    ).exec();

    if (result.matchedCount === 0) {
      invalidState("There is no submitted roll to approve for this character.", "INITIATIVE_NOT_SUBMITTED");
    }
  }

  await publishSessionChanged(campaignObjectId);

  return getInitiativeBoard({ campaignId: options.campaignId, userId: options.userId });
}

type BoardEntry = {
  characterId: string;
  characterName: string;
  nickname: string;
  status: CampaignLiveEncounterInitiativeRequestRecord["status"];
  total: number | null;
};

/**
 * The GM sees every request. A player only ever sees their own entries, so other players'
 * rolls stay private until the GM puts them in the order.
 */
export async function getInitiativeBoard(options: { campaignId: string; userId: string }) {
  const { campaign, viewerRole } = await loadCampaign(options.campaignId, options.userId, "player");
  const tracker = campaign.liveEncounterTracker;

  if (!tracker) {
    return { active: false, round: null as number | null, requests: [] as BoardEntry[] };
  }

  const all = tracker.initiativeRequests ?? [];
  const visible = viewerRole === "owner" ? all : all.filter((entry) => entry.ownerId.toString() === options.userId);
  const [characters, users] = await Promise.all([
    CharacterSheet.find({ _id: { $in: visible.map((entry) => new Types.ObjectId(entry.characterId)) } })
      .select("summary.name")
      .lean()
      .exec(),
    User.find({ _id: { $in: visible.map((entry) => entry.ownerId) } }).select("nickname").lean().exec()
  ]);
  const nameByCharacter = new Map(characters.map((character) => [character._id.toString(), character.summary?.name ?? ""]));
  const nicknameByUser = new Map(users.map((user) => [user._id.toString(), user.nickname ?? ""]));
  const requests: BoardEntry[] = visible
    .map((entry) => ({
      characterId: entry.characterId,
      characterName: nameByCharacter.get(entry.characterId) || "Character",
      nickname: nicknameByUser.get(entry.ownerId.toString()) ?? "",
      status: entry.status,
      total: entry.total ?? null
    }))
    .sort((left, right) => {
      const leftRolled = left.total === null ? Number.NEGATIVE_INFINITY : left.total;
      const rightRolled = right.total === null ? Number.NEGATIVE_INFINITY : right.total;

      return rightRolled - leftRolled || left.characterName.localeCompare(right.characterName);
    });

  return { active: true, round: tracker.roundNumber ?? 1, requests };
}

/** Characters move from the party list into the initiative order once they have an initiative. */
function findActivePartyMember(tracker: {
  activeParticipantId?: string | null;
  partyMembers: Array<{ kind: string; characterId?: string; participantId: string }>;
  initiativeOrder: Array<{ kind: string; characterId?: string; participantId: string }>;
}) {
  if (!tracker.activeParticipantId) {
    return null;
  }

  return (
    [...tracker.initiativeOrder, ...tracker.partyMembers].find(
      (ref) => ref.kind === "party-member" && ref.participantId === tracker.activeParticipantId
    ) ?? null
  );
}

export type MyCombatPrompt = { campaignId: string; campaignName: string; characterId: string; characterName: string };

/** What the signed-in player must do now, across every campaign they play in. */
export async function getMyCombat(userId: string, campaignIds: string[]) {
  const empty = { prompts: [] as MyCombatPrompt[], yourTurn: [] as Array<MyCombatPrompt & { round: number }> };

  if (campaignIds.length === 0) {
    return empty;
  }

  const userObjectId = new Types.ObjectId(userId);
  const campaigns = await Campaign.find({
    _id: { $in: campaignIds.map((id) => new Types.ObjectId(id)) },
    ownerId: { $ne: userObjectId },
    liveEncounterTracker: { $ne: null }
  })
    .select("name liveEncounterTracker")
    .lean()
    .exec();
  const characterIds = new Set<string>();

  campaigns.forEach((campaign) => {
    const tracker = campaign.liveEncounterTracker;

    (tracker?.initiativeRequests ?? []).forEach((entry) => {
      if (entry.ownerId.toString() === userId) {
        characterIds.add(entry.characterId);
      }
    });
    const activeRef = tracker ? findActivePartyMember(tracker) : null;

    if (activeRef?.characterId) {
      characterIds.add(activeRef.characterId);
    }
  });

  const owned = await CharacterSheet.find({
    _id: { $in: [...characterIds].filter((id) => OBJECT_ID_PATTERN.test(id)).map((id) => new Types.ObjectId(id)) },
    ownerId: userObjectId,
    deletedAt: null
  })
    .select("summary.name")
    .lean()
    .exec();
  const nameByCharacter = new Map(owned.map((character) => [character._id.toString(), character.summary?.name ?? "Character"]));
  const result = empty;

  campaigns.forEach((campaign) => {
    const tracker = campaign.liveEncounterTracker;

    if (!tracker) {
      return;
    }

    const base = { campaignId: campaign._id.toString(), campaignName: campaign.name };

    (tracker.initiativeRequests ?? []).forEach((entry) => {
      if (entry.ownerId.toString() === userId && entry.status === "requested" && nameByCharacter.has(entry.characterId)) {
        result.prompts.push({ ...base, characterId: entry.characterId, characterName: nameByCharacter.get(entry.characterId)! });
      }
    });

    const active = findActivePartyMember(tracker);

    if (active?.characterId && nameByCharacter.has(active.characterId)) {
      result.yourTurn.push({
        ...base,
        characterId: active.characterId,
        characterName: nameByCharacter.get(active.characterId)!,
        round: tracker.roundNumber ?? 1
      });
    }
  });

  return result;
}
