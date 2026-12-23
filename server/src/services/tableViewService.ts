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

/**
 * A character sheet only knows its party, so the table view also opens with a party id. That
 * resolves to the party's campaign with the most recent live encounter (or its selected party).
 */
async function resolveTableCampaignId(id: string) {
  if (!OBJECT_ID_PATTERN.test(id) || (await Campaign.exists({ _id: id }))) {
    return id;
  }

  const byEncounter = await Campaign.findOne({ "liveEncounterTracker.partyGroupId": id })
    .sort({ "liveEncounterTracker.updatedAt": -1 })
    .select("_id")
    .lean()
    .exec();
  const campaign =
    byEncounter ??
    (await Campaign.findOne({ selectedPartyId: id }).sort({ updatedAt: -1 }).select("_id").lean().exec());

  return campaign ? campaign._id.toString() : id;
}

export async function getTableView(options: { campaignId: string; userId: string }) {
  const { campaign, viewerRole } = await loadCampaignFor(
    await resolveTableCampaignId(options.campaignId),
    options.userId,
    "player"
  );
  const liveSession = await GameSession.findOne({ campaignId: campaign._id, status: "live" })
    .select("title")
    .lean()
    .exec();
  // The same projection players already get: creature numbers and defenses only where the GM allows it.
  const tracker = await toMemberVisibleCampaignLiveEncounterTrackerDetailRecord(campaign, options.userId);

  return {
    campaign: { id: campaign._id.toString(), name: campaign.name },
    viewerRole,
    session: liveSession ? { id: liveSession._id.toString(), title: liveSession.title } : null,
    picture: toCurrentPicture(campaign.tablePicture),
    tracker
  };
}
