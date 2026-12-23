import type {
  GameSessionAnswer,
  GameSessionDocument,
  GameSessionStatus
} from "../models/GameSession.js";
import type { CampaignMembershipRole, CampaignPlayerRecord } from "./campaignMembershipService.js";

export type GameSessionViewer = {
  userId: string;
  role: CampaignMembershipRole;
};

export type GameSessionAnswerTotals = {
  yes: number;
  maybe: number;
  no: number;
};

type GameSessionCoreRecord = {
  id: string;
  campaignId: string;
  title: string;
  scheduledAt: string;
  durationMinutes: number;
  status: GameSessionStatus;
  hidden: boolean;
  revision: number;
  updatedAt: string | null;
};

export type GameSessionOwnerRecord = GameSessionCoreRecord & {
  viewerRole: "owner";
  recap: string;
  linkedEncounterIds: string[];
  recapReminderDismissedAt: string | null;
  availability: {
    totals: GameSessionAnswerTotals;
    answers: Array<{ userId: string; nickname: string; answer: GameSessionAnswer | null }>;
  };
  attendance: {
    attendedUserIds: string[];
    roster: Array<{ userId: string; nickname: string; attended: boolean }>;
  };
};

export type GameSessionPlayerRecord = GameSessionCoreRecord & {
  viewerRole: "player";
  recap: string | null;
  availability: {
    totals: GameSessionAnswerTotals;
    own: GameSessionAnswer | null;
  };
  attended: boolean | null;
};

export type GameSessionRecordForViewer = GameSessionOwnerRecord | GameSessionPlayerRecord;

function toIso(value: Date | null | undefined) {
  return value ? new Date(value).toISOString() : null;
}

/**
 * Builds the response for one viewer. The role decides which fields exist at all, so the
 * API never sends hidden data to the client. Only answers from players who are in the
 * campaign's selected party right now are counted.
 */
export function toGameSessionRecord(
  session: GameSessionDocument,
  viewer: GameSessionViewer,
  players: CampaignPlayerRecord[]
): GameSessionRecordForViewer {
  const playerIds = new Set(players.map((player) => player.userId));
  const answersByUser = new Map<string, GameSessionAnswer>();

  session.availability.forEach((entry) => {
    const userId = entry.userId.toString();

    if (playerIds.has(userId)) {
      answersByUser.set(userId, entry.answer);
    }
  });

  const totals: GameSessionAnswerTotals = { yes: 0, maybe: 0, no: 0 };
  answersByUser.forEach((answer) => {
    totals[answer] += 1;
  });

  const core: GameSessionCoreRecord = {
    id: session.id,
    campaignId: session.campaignId.toString(),
    title: session.title,
    scheduledAt: new Date(session.scheduledAt).toISOString(),
    durationMinutes: session.durationMinutes,
    status: session.status,
    hidden: session.hiddenByUserIds.some((userId) => userId.toString() === viewer.userId),
    revision: session.revision,
    updatedAt: toIso(session.updatedAt)
  };

  if (viewer.role === "owner") {
    const attendedUserIds = session.attendedUserIds.map((userId) => userId.toString());
    const attendedSet = new Set(attendedUserIds);

    return {
      ...core,
      viewerRole: "owner",
      recap: session.recap,
      linkedEncounterIds: [...session.linkedEncounterIds],
      recapReminderDismissedAt: toIso(session.recapReminderDismissedAt),
      availability: {
        totals,
        answers: players.map((player) => ({
          userId: player.userId,
          nickname: player.nickname,
          answer: answersByUser.get(player.userId) ?? null
        }))
      },
      attendance: {
        attendedUserIds,
        roster: players.map((player) => ({
          userId: player.userId,
          nickname: player.nickname,
          attended: attendedSet.has(player.userId)
        }))
      }
    };
  }

  const isEnded = session.status === "ended";

  return {
    ...core,
    viewerRole: "player",
    recap: isEnded ? session.recap : null,
    availability: {
      totals,
      own: answersByUser.get(viewer.userId) ?? null
    },
    attended: isEnded
      ? session.attendedUserIds.some((userId) => userId.toString() === viewer.userId)
      : null
  };
}
