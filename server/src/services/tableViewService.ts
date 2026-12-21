import { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { Campaign } from "../models/Campaign.js";
import { GameSession } from "../models/GameSession.js";
import { toMemberVisibleCampaignLiveEncounterTrackerDetailRecord } from "./campaignLiveEncounterTrackerService.js";
import { assertCampaignRole } from "./campaignMembershipService.js";
import { OBJECT_ID_PATTERN, assertSessionBody } from "./gameSessionInput.js";
import { publishSessionChanged } from "./sessionRealtime.js";
import { getPictureHost, normalizePictureTitle, normalizePictureUrl } from "./tablePictureInput.js";

export const MAX_PICTURE_LIBRARY_SIZE = 30;

async function loadCampaignFor(campaignId: string, userId: string, role: "owner" | "player") {
  if (!OBJECT_ID_PATTERN.test(campaignId)) {
    throw new AppError("Campaign id is invalid.", 400, "INVALID_CAMPAIGN_ID");
  }

  const campaign = await Campaign.findById(campaignId).exec();

  if (!campaign) {
    throw new AppError("Campaign was not found.", 404, "CAMPAIGN_NOT_FOUND");
  }

  // Outsiders get 404 and players get 403 on GM routes, the same as for sessions.
  const viewerRole = await assertCampaignRole(campaign, userId, role);

  return { campaign, viewerRole };
}

function toPictureRecord(entry: { _id?: Types.ObjectId; url: string; title: string }) {
  return {
    id: entry._id ? entry._id.toString() : "",
    url: entry.url,
    title: entry.title,
    host: getPictureHost(entry.url)
  };
}

function toCurrentPicture(current: { pictureId: string; url: string; title: string } | null | undefined) {
  return current
    ? { id: current.pictureId, url: current.url, title: current.title, host: getPictureHost(current.url) }
    : null;
}

/** GM only: the saved library and what is shown now. Players never see the library. */
export async function getPictureLibrary(options: { campaignId: string; userId: string }) {
  const { campaign } = await loadCampaignFor(options.campaignId, options.userId, "owner");

  return {
    max: MAX_PICTURE_LIBRARY_SIZE,
    current: toCurrentPicture(campaign.tablePicture),
    library: (campaign.tablePictureLibrary ?? []).map(toPictureRecord)
  };
}

export async function addPictureToLibrary(options: { campaignId: string; userId: string; payload: unknown }) {
  const body = assertSessionBody(options.payload);
  const { url } = normalizePictureUrl(body.url);
  const title = normalizePictureTitle(body.title);
  const { campaign } = await loadCampaignFor(options.campaignId, options.userId, "owner");
  const result = await Campaign.updateOne(
    {
      _id: campaign._id,
      [`tablePictureLibrary.${MAX_PICTURE_LIBRARY_SIZE - 1}`]: { $exists: false }
    },
    { $push: { tablePictureLibrary: { url, title } } }
  ).exec();

  if (result.matchedCount === 0) {
    throw new AppError(
      `The picture library is full (${MAX_PICTURE_LIBRARY_SIZE}). Delete one first.`,
      409,
      "PICTURE_LIBRARY_FULL"
    );
  }

  return getPictureLibrary(options);
}

export async function removePictureFromLibrary(options: { campaignId: string; userId: string; pictureId: string }) {
  if (!OBJECT_ID_PATTERN.test(options.pictureId)) {
    throw new AppError("Picture id is invalid.", 400, "INVALID_PICTURE_ID");
  }

  const { campaign } = await loadCampaignFor(options.campaignId, options.userId, "owner");

  await Campaign.updateOne(
    { _id: campaign._id },
    { $pull: { tablePictureLibrary: { _id: new Types.ObjectId(options.pictureId) } } }
  ).exec();
  // Deleting the picture that is on the table also takes it off the table.
  const cleared = await Campaign.updateOne(
    { _id: campaign._id, "tablePicture.pictureId": options.pictureId },
    { $set: { tablePicture: null } }
  ).exec();

  if (cleared.modifiedCount > 0) {
    await publishSessionChanged(campaign._id);
  }

  return getPictureLibrary(options);
}

/** GM shows a saved picture on the table, or hides the current one with `pictureId: null`. */
export async function setShownPicture(options: { campaignId: string; userId: string; payload: unknown }) {
  const body = assertSessionBody(options.payload);
  const { campaign } = await loadCampaignFor(options.campaignId, options.userId, "owner");

  if (body.pictureId === null) {
    await Campaign.updateOne({ _id: campaign._id }, { $set: { tablePicture: null } }).exec();
  } else {
    if (typeof body.pictureId !== "string" || !OBJECT_ID_PATTERN.test(body.pictureId)) {
      throw new AppError("Picture id is invalid.", 400, "INVALID_PICTURE_ID");
    }

    const entry = (campaign.tablePictureLibrary ?? []).find((item) => item._id?.toString() === body.pictureId);

    if (!entry) {
      throw new AppError("Picture was not found in the library.", 404, "PICTURE_NOT_FOUND");
    }

    // The shown picture is a copy, so players only ever receive this one entry.
    await Campaign.updateOne(
      { _id: campaign._id },
      { $set: { tablePicture: { pictureId: body.pictureId, url: entry.url, title: entry.title } } }
    ).exec();
  }

  await publishSessionChanged(campaign._id);

  return getPictureLibrary(options);
}

type TableEntry = {
  participantId: string;
  kind: "player" | "creature" | "companion";
  name: string;
  detail: string | null;
  active: boolean;
  status: string | null;
};

/**
 * Everything the read-only table view needs, for any member. Creature health follows the
 * campaign's visibility settings: a status label only when the GM allows it, never numbers.
 */
export async function getTableView(options: { campaignId: string; userId: string }) {
  const { campaign, viewerRole } = await loadCampaignFor(options.campaignId, options.userId, "player");
  const liveSession = await GameSession.findOne({ campaignId: campaign._id, status: "live" })
    .select("title")
    .lean()
    .exec();
  const tracker = await toMemberVisibleCampaignLiveEncounterTrackerDetailRecord(campaign);
  let combat: { round: number; order: TableEntry[] } | null = null;

  if (tracker && tracker.status.state === "valid") {
    combat = {
      round: tracker.roundNumber,
      order: tracker.initiativeOrder.map((participant): TableEntry => {
        const active = participant.participantId === tracker.activeParticipantId;

        if (participant.kind === "creature") {
          const creature = participant.creature as { name?: string; vitalityStatusLabel?: string };

          return {
            participantId: participant.participantId,
            kind: "creature",
            name: creature.name ?? "Creature",
            detail: null,
            active,
            status: creature.vitalityStatusLabel ?? null
          };
        }

        if (participant.kind === "party-companion") {
          return {
            participantId: participant.participantId,
            kind: "companion",
            name: participant.companion?.name ?? "Companion",
            detail: participant.summary?.name ?? null,
            active,
            status: null
          };
        }

        return {
          participantId: participant.participantId,
          kind: "player",
          name: participant.summary?.name ?? "Character",
          detail: participant.user?.nickname ?? null,
          active,
          status: null
        };
      })
    };
  }

  return {
    campaign: { id: campaign._id.toString(), name: campaign.name },
    viewerRole,
    session: liveSession ? { id: liveSession._id.toString(), title: liveSession.title } : null,
    picture: toCurrentPicture(campaign.tablePicture),
    combat
  };
}
