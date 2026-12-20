import { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { CharacterSheet } from "../models/CharacterSheet.js";
import { User } from "../models/User.js";

export type CampaignMembershipRole = "owner" | "player";

export type CampaignMembershipSource = {
  ownerId: Types.ObjectId | string | { toString(): string };
  selectedPartyId?: Types.ObjectId | string | { toString(): string } | null;
};

export type CampaignPlayerRecord = {
  userId: string;
  nickname: string;
  email: string;
  emailVerifiedAt: string | null;
  characterIds: string[];
};

type CharacterOwnerSource = {
  _id: Types.ObjectId | string | { toString(): string };
  ownerId: Types.ObjectId | string | { toString(): string };
};

type CampaignPlayerUserSource = {
  _id: Types.ObjectId | string | { toString(): string };
  nickname?: string;
  email: string;
  emailVerifiedAt?: Date | string | null;
};

function toIdString(value: Types.ObjectId | string | { toString(): string }): string {
  return value.toString();
}

function toObjectId(value: Types.ObjectId | string | { toString(): string }): Types.ObjectId | null {
  const text = toIdString(value);

  if (!Types.ObjectId.isValid(text)) {
    return null;
  }

  return new Types.ObjectId(text);
}

export async function getCampaignMembershipRole(
  campaign: CampaignMembershipSource,
  userId: string
): Promise<CampaignMembershipRole | null> {
  if (toIdString(campaign.ownerId) === userId) {
    return "owner";
  }

  if (!campaign.selectedPartyId) {
    return null;
  }

  const userObjectId = toObjectId(userId);
  const partyObjectId = toObjectId(campaign.selectedPartyId);

  if (!userObjectId || !partyObjectId) {
    return null;
  }

  const ownedCharacter = await CharacterSheet.exists({
    ownerId: userObjectId,
    deletedAt: null,
    partyGroupId: partyObjectId
  }).exec();

  return ownedCharacter ? "player" : null;
}

export async function assertCampaignRole(
  campaign: CampaignMembershipSource,
  userId: string,
  requiredRole: CampaignMembershipRole
): Promise<CampaignMembershipRole> {
  const role = await getCampaignMembershipRole(campaign, userId);

  if (!role) {
    throw new AppError("Campaign was not found.", 404, "CAMPAIGN_NOT_FOUND");
  }

  if (requiredRole === "owner" && role !== "owner") {
    throw new AppError("GM access is required.", 403, "CAMPAIGN_OWNER_REQUIRED");
  }

  return role;
}

export async function listCampaignPlayers(
  campaign: CampaignMembershipSource
): Promise<CampaignPlayerRecord[]> {
  if (!campaign.selectedPartyId) {
    return [];
  }

  const partyObjectId = toObjectId(campaign.selectedPartyId);

  if (!partyObjectId) {
    return [];
  }

  const characters = (await CharacterSheet.find({
    partyGroupId: partyObjectId,
    deletedAt: null
  })
    .select("_id ownerId")
    .lean()
    .exec()) as CharacterOwnerSource[];

  const ownerId = toIdString(campaign.ownerId);
  const characterIdsByOwner = new Map<string, string[]>();

  characters.forEach((character) => {
    const characterOwnerId = toIdString(character.ownerId);

    if (characterOwnerId === ownerId) {
      return;
    }

    const characterIds = characterIdsByOwner.get(characterOwnerId) ?? [];
    characterIds.push(toIdString(character._id));
    characterIdsByOwner.set(characterOwnerId, characterIds);
  });

  if (characterIdsByOwner.size === 0) {
    return [];
  }

  const ownerObjectIds = [...characterIdsByOwner.keys()]
    .map((value) => toObjectId(value))
    .filter((value): value is Types.ObjectId => value !== null);

  const users = (await User.find({
    _id: { $in: ownerObjectIds },
    active: true
  })
    .select("_id nickname email emailVerifiedAt")
    .lean()
    .exec()) as CampaignPlayerUserSource[];

  return users
    .map((user) => {
      const userId = toIdString(user._id);

      return {
        userId,
        nickname: user.nickname ?? "",
        email: user.email,
        emailVerifiedAt: user.emailVerifiedAt
          ? new Date(user.emailVerifiedAt).toISOString()
          : null,
        characterIds: characterIdsByOwner.get(userId) ?? []
      };
    })
    .sort((left, right) => left.nickname.localeCompare(right.nickname));
}
