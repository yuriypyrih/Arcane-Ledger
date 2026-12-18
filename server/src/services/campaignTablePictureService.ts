import { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import {
  Campaign,
  type CampaignDocument,
  type CampaignTablePictureEntryRecord,
  type CampaignTablePictureRecord
} from "../models/Campaign.js";
import { publishCampaignEvent } from "./campaignEventBus.js";
import { normalizeExternalImageUrl } from "./externalImageUrl.js";

const TABLE_PICTURE_LIBRARY_LIMIT = 30;
const TABLE_PICTURE_TITLE_MAX_LENGTH = 80;
const TABLE_PICTURE_CAPTION_MAX_LENGTH = 120;
/** Pictures that ship with the app live under /pictures; nothing else is trusted as a path. */
const BUILT_IN_PICTURE_PATH = /^\/pictures\/[a-z0-9-]{1,60}\.(svg|png|jpg|jpeg|webp)$/;

/** A picture is either one of the app's own (a fixed path) or a plain https link. */
export function normalizeTablePictureUrl(value: unknown) {
  if (typeof value === "string" && BUILT_IN_PICTURE_PATH.test(value.trim())) {
    return value.trim();
  }

  const url = normalizeExternalImageUrl(value, {
    code: "INVALID_TABLE_PICTURE",
    field: "imageUrl",
    label: "Picture link"
  });

  if (!url) {
    throw new AppError("Choose a picture to show.", 400, "INVALID_TABLE_PICTURE", {
      field: "imageUrl"
    });
  }

  return url;
}

function normalizeText(value: unknown, field: string, maxLength: number, required: boolean) {
  const text = typeof value === "string" ? value.trim() : "";

  if (
    (required && text.length === 0) ||
    text.length > maxLength ||
    (value != null && typeof value !== "string")
  ) {
    throw new AppError(
      `${field} must be ${required ? "1" : "0"}-${maxLength} characters.`,
      400,
      "INVALID_TABLE_PICTURE",
      { field }
    );
  }

  return text;
}

export function toTablePictureRecord(picture: CampaignTablePictureRecord | null | undefined) {
  return picture
    ? {
        imageUrl: picture.imageUrl,
        caption: picture.caption ?? "",
        shownAt: picture.shownAt.toISOString()
      }
    : null;
}

export function toTablePictureLibraryRecords(
  pictures: CampaignTablePictureEntryRecord[] | undefined
) {
  return (pictures ?? []).map((picture) => ({
    id: picture.id,
    title: picture.title,
    imageUrl: picture.imageUrl
  }));
}

async function findOwnedCampaign(options: {
  campaignId: string;
  ownerId: Types.ObjectId;
}): Promise<CampaignDocument> {
  if (!Types.ObjectId.isValid(options.campaignId)) {
    throw new AppError("Campaign id is invalid.", 400, "INVALID_CAMPAIGN_ID");
  }

  const campaign = await Campaign.findOne({
    _id: new Types.ObjectId(options.campaignId),
    ownerId: options.ownerId
  }).exec();

  if (!campaign) {
    throw new AppError("Campaign was not found.", 404, "CAMPAIGN_NOT_FOUND");
  }

  return campaign;
}

function toEnvelope(campaign: CampaignDocument) {
  return {
    campaignId: campaign.id as string,
    patch: {
      tablePicture: toTablePictureRecord(campaign.tablePicture),
      tablePictures: toTablePictureLibraryRecords(campaign.tablePictures)
    }
  };
}

/** The GM shows a picture on the table view; whoever is watching it updates at once. */
export async function showCampaignTablePicture(options: {
  body: Record<string, unknown>;
  campaignId: string;
  ownerId: Types.ObjectId;
}) {
  const campaign = await findOwnedCampaign(options);

  campaign.tablePicture = {
    imageUrl: normalizeTablePictureUrl(options.body.imageUrl),
    caption: normalizeText(
      options.body.caption,
      "Caption",
      TABLE_PICTURE_CAPTION_MAX_LENGTH,
      false
    ),
    shownAt: new Date()
  };
  await campaign.save();
  publishCampaignEvent({ type: "table-picture.updated", campaignId: campaign.id as string });

  return toEnvelope(campaign);
}

export async function hideCampaignTablePicture(options: {
  campaignId: string;
  ownerId: Types.ObjectId;
}) {
  const campaign = await findOwnedCampaign(options);

  if (campaign.tablePicture) {
    campaign.tablePicture = null;
    await campaign.save();
    publishCampaignEvent({ type: "table-picture.updated", campaignId: campaign.id as string });
  }

  return toEnvelope(campaign);
}

/** Saves a picture link in the campaign's library so it can be shown again later. */
export async function saveCampaignTablePicture(options: {
  body: Record<string, unknown>;
  campaignId: string;
  ownerId: Types.ObjectId;
}) {
  const campaign = await findOwnedCampaign(options);
  const library = campaign.tablePictures ?? [];

  if (library.length >= TABLE_PICTURE_LIBRARY_LIMIT) {
    throw new AppError("The picture library is full.", 409, "TABLE_PICTURE_LIMIT_REACHED", {
      limit: TABLE_PICTURE_LIBRARY_LIMIT
    });
  }

  campaign.tablePictures = [
    ...library,
    {
      id: new Types.ObjectId().toString(),
      title: normalizeText(options.body.title, "Title", TABLE_PICTURE_TITLE_MAX_LENGTH, true),
      imageUrl: normalizeTablePictureUrl(options.body.imageUrl)
    }
  ];
  await campaign.save();

  return toEnvelope(campaign);
}

export async function removeCampaignTablePicture(options: {
  campaignId: string;
  ownerId: Types.ObjectId;
  pictureId: string;
}) {
  const campaign = await findOwnedCampaign(options);
  const library = campaign.tablePictures ?? [];
  const removed = library.find((picture) => picture.id === options.pictureId);

  if (!removed) {
    throw new AppError("Picture was not found.", 404, "TABLE_PICTURE_NOT_FOUND");
  }

  campaign.tablePictures = library.filter((picture) => picture.id !== options.pictureId);

  // A removed picture that is on the table right now comes down with it.
  const wasShown = campaign.tablePicture?.imageUrl === removed.imageUrl;

  if (wasShown) {
    campaign.tablePicture = null;
  }

  await campaign.save();

  if (wasShown) {
    publishCampaignEvent({ type: "table-picture.updated", campaignId: campaign.id as string });
  }

  return toEnvelope(campaign);
}
