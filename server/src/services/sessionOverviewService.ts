import { Types } from "mongoose";
import { Campaign } from "../models/Campaign.js";
import { CharacterSheet } from "../models/CharacterSheet.js";
import { GameSession, type GameSessionAnswer } from "../models/GameSession.js";
import { User } from "../models/User.js";
import {
  listCampaignPlayers,
  type CampaignMembershipRole,
  type CampaignMembershipSource
} from "./campaignMembershipService.js";
import type { GameSessionAnswerTotals } from "./gameSessionRecords.js";
import { getMyCombat } from "./liveCombatService.js";
import { campaignTopic } from "./realtimeEventBus.js";

// An ended session without a recap stops nagging the GM after this long.
const RECAP_REMINDER_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
// A planned session still counts as upcoming for this long after its start time.
const UPCOMING_GRACE_MS = 3 * 60 * 60 * 1000;

type UserCampaign = {
  id: string;
  name: string;
  role: CampaignMembershipRole;
  gmNickname: string | null;
  source: CampaignMembershipSource;
};

export type SessionCampaignSummary = {
  id: string;
  name: string;
  role: CampaignMembershipRole;
  gmNickname: string | null;
};

export type SessionBellItem = {
  id: string;
  kind: "live" | "answer" | "recap";
  campaignId: string;
  campaignName: string;
  sessionId: string;
  title: string;
  scheduledAt: string;
  totals: GameSessionAnswerTotals | null;
};

async function loadUserCampaigns(userId: string): Promise<UserCampaign[]> {
  const userObjectId = new Types.ObjectId(userId);
  const partyIds = (await CharacterSheet.distinct("partyGroupId", {
    ownerId: userObjectId,
    deletedAt: null,
    partyGroupId: { $ne: null }
  }).exec()) as Types.ObjectId[];

  const [owned, played] = await Promise.all([
    Campaign.find({ ownerId: userObjectId }).select("name ownerId selectedPartyId").sort({ updatedAt: -1 }).lean().exec(),
    partyIds.length === 0
      ? Promise.resolve([])
      : Campaign.find({ selectedPartyId: { $in: partyIds }, ownerId: { $ne: userObjectId } })
          .select("name ownerId selectedPartyId")
          .sort({ updatedAt: -1 })
          .lean()
          .exec()
  ]);

  const gmIds = [...new Set(played.map((campaign) => campaign.ownerId.toString()))];
  const gms = gmIds.length
    ? await User.find({ _id: { $in: gmIds.map((id) => new Types.ObjectId(id)) } }).select("nickname").lean().exec()
    : [];
  const nicknameByGm = new Map(gms.map((gm) => [gm._id.toString(), gm.nickname ?? ""]));

  return [
    ...owned.map((campaign) => ({
      id: campaign._id.toString(),
      name: campaign.name,
      role: "owner" as const,
      gmNickname: null,
      source: campaign
    })),
    ...played.map((campaign) => ({
      id: campaign._id.toString(),
      name: campaign.name,
      role: "player" as const,
      gmNickname: nicknameByGm.get(campaign.ownerId.toString()) || null,
      source: campaign
    }))
  ];
}

export async function getMyCombatOverview(userId: string) {
  const campaigns = await loadUserCampaigns(userId);

  return getMyCombat(
    userId,
    campaigns.filter((campaign) => campaign.role === "player").map((campaign) => campaign.id)
  );
}

export async function listSessionCampaigns(userId: string): Promise<SessionCampaignSummary[]> {
  const campaigns = await loadUserCampaigns(userId);

  return campaigns.map(({ id, name, role, gmNickname }) => ({ id, name, role, gmNickname }));
}

export async function listUserCampaignTopics(userId: string): Promise<string[]> {
  return (await loadUserCampaigns(userId)).map((campaign) => campaignTopic(campaign.id));
}

/**
 * The bell is worked out from current data on every call, so nothing is stored as read.
 * An item leaves the bell when the user acts on it.
 */
export async function getSessionBell(userId: string) {
  const campaigns = await loadUserCampaigns(userId);

  if (campaigns.length === 0) {
    return { count: 0, items: [] as SessionBellItem[] };
  }

  const userObjectId = new Types.ObjectId(userId);
  const byId = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
  const now = Date.now();
  const sessions = await GameSession.find({
    campaignId: { $in: campaigns.map((campaign) => new Types.ObjectId(campaign.id)) },
    status: { $in: ["planned", "live", "ended"] },
    scheduledAt: { $gte: new Date(now - RECAP_REMINDER_WINDOW_MS) }
  })
    .sort({ scheduledAt: 1 })
    .lean()
    .exec();

  const items: SessionBellItem[] = [];
  const answerCampaigns = new Set<string>();

  for (const session of sessions) {
    const campaignId = session.campaignId.toString();
    const campaign = byId.get(campaignId);

    if (!campaign) {
      continue;
    }

    const base = {
      campaignId,
      campaignName: campaign.name,
      sessionId: session._id.toString(),
      title: session.title,
      scheduledAt: new Date(session.scheduledAt).toISOString(),
      totals: null
    };
    const hidden = session.hiddenByUserIds.some((hiddenId) => hiddenId.equals(userObjectId));

    if (session.status === "live" && !hidden) {
      items.push({ ...base, id: `live:${base.sessionId}`, kind: "live" });
      continue;
    }

    if (campaign.role === "owner") {
      if (session.status === "ended" && !session.recap.trim() && !session.recapReminderDismissedAt) {
        items.push({ ...base, id: `recap:${base.sessionId}`, kind: "recap" });
      }

      continue;
    }

    const answered = session.availability.some((entry) => entry.userId.equals(userObjectId));

    if (
      session.status === "planned" &&
      !hidden &&
      !answered &&
      new Date(session.scheduledAt).getTime() >= now - UPCOMING_GRACE_MS
    ) {
      answerCampaigns.add(campaignId);
      items.push({ ...base, id: `answer:${base.sessionId}`, kind: "answer" });
    }
  }

  // Totals count only players who are in the selected party right now.
  for (const campaignId of answerCampaigns) {
    const campaign = byId.get(campaignId);

    if (!campaign) {
      continue;
    }

    const players = new Set((await listCampaignPlayers(campaign.source)).map((player) => player.userId));

    for (const item of items) {
      if (item.campaignId !== campaignId || item.kind !== "answer") {
        continue;
      }

      const session = sessions.find((entry) => entry._id.toString() === item.sessionId);
      const totals: GameSessionAnswerTotals = { yes: 0, maybe: 0, no: 0 };

      session?.availability.forEach((entry) => {
        if (players.has(entry.userId.toString())) {
          totals[entry.answer as GameSessionAnswer] += 1;
        }
      });
      item.totals = totals;
    }
  }

  const rank = { live: 0, answer: 1, recap: 2 } as const;
  items.sort((left, right) => rank[left.kind] - rank[right.kind]);

  return { count: items.length, items };
}
