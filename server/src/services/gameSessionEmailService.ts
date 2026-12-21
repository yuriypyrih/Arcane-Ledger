import { Types } from "mongoose";
import { getAppConfig } from "../config/env.js";
import { AppError } from "../errors/AppError.js";
import { GameSession } from "../models/GameSession.js";
import { User } from "../models/User.js";
import { captureServerError } from "../sentry.js";
import { sendAuthEmail } from "./authEmailService.js";
import {
  listCampaignPlayers,
  type CampaignMembershipSource,
  type CampaignPlayerRecord
} from "./campaignMembershipService.js";
import { signUnsubscribeToken, type UnsubscribeKind } from "./emailUnsubscribeTokenService.js";
import { DEFAULT_USER_TIME_ZONE, isValidTimeZone } from "./userPreferencesService.js";

// A reschedule emails players at most once per session in this window. The reschedule itself
// always applies; players see the current time in the app.
export const RESCHEDULE_EMAIL_COOLDOWN_MS = 60_000;

export type SessionEmailCampaign = CampaignMembershipSource & {
  id: string;
  name: string;
};

export type SessionEmailSession = {
  id: string;
  title: string;
  scheduledAt: Date;
  durationMinutes: number;
};

type SessionEmailKind = "newSession" | "reschedule";

type SessionEmailRecipient = {
  userId: string;
  nickname: string;
  email: string;
  timeZone: string;
};

export function formatSessionTime(date: Date, timeZone: string) {
  const zone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_USER_TIME_ZONE;
  const formatted = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
    timeZoneName: "short"
  }).format(date);

  return `${formatted} (${zone})`;
}

function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  if (hours === 0) {
    return `${rest} min`;
  }

  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

function createUnsubscribeUrl(userId: string, kind: UnsubscribeKind) {
  const { nodeEnv, port, publicApiUrl } = getAppConfig();
  const baseUrl = publicApiUrl || (nodeEnv === "production" ? "" : `http://localhost:${port}`);

  // Never send an email whose unsubscribe link points at localhost.
  if (!baseUrl) {
    throw new AppError(
      "PUBLIC_API_URL is required to send session emails in production.",
      500,
      "PUBLIC_API_URL_REQUIRED"
    );
  }

  const url = new URL("/api/v1/email-preferences/unsubscribe", baseUrl);

  url.searchParams.set("token", signUnsubscribeToken(userId, kind));

  return url.toString();
}

function buildSessionEmail(options: {
  kind: SessionEmailKind;
  campaign: SessionEmailCampaign;
  session: SessionEmailSession;
  recipient: SessionEmailRecipient;
}) {
  const { kind, campaign, session, recipient } = options;
  const { frontendUrl } = getAppConfig();
  const sessionsUrl = new URL(`/campaigns/${campaign.id}/sessions`, frontendUrl).toString();
  const accountUrl = new URL("/account", frontendUrl).toString();
  const when = formatSessionTime(session.scheduledAt, recipient.timeZone);
  const intro =
    kind === "newSession"
      ? `A new session was scheduled for "${campaign.name}".`
      : `A session of "${campaign.name}" moved to a new time. Your earlier answer was cleared, so please answer again.`;
  const optOutLabel =
    kind === "newSession"
      ? "Stop emails about new sessions"
      : "Stop emails about rescheduled sessions";

  return {
    subject:
      kind === "newSession"
        ? `New session: ${session.title} (${campaign.name})`
        : `Session moved: ${session.title} (${campaign.name})`,
    text: [
      `Hi ${recipient.nickname || "adventurer"},`,
      "",
      intro,
      "",
      session.title,
      `When: ${when}`,
      `Length: ${formatDuration(session.durationMinutes)}`,
      "",
      `Answer whether you can make it: ${sessionsUrl}`,
      "",
      "--",
      `${optOutLabel}: ${createUnsubscribeUrl(recipient.userId, kind)}`,
      `Manage your email settings: ${accountUrl}`
    ].join("\n")
  };
}

async function loadRecipients(
  campaign: SessionEmailCampaign,
  kind: SessionEmailKind
): Promise<SessionEmailRecipient[]> {
  const ownerId = campaign.ownerId.toString();
  const players: CampaignPlayerRecord[] = (await listCampaignPlayers(campaign)).filter(
    (player) => player.emailVerifiedAt && player.userId !== ownerId
  );

  if (players.length === 0) {
    return [];
  }

  // Lean documents skip schema defaults, so a missing preference reads as undefined (opted in).
  const users = await User.find({
    _id: { $in: players.map((player) => new Types.ObjectId(player.userId)) },
    active: true
  })
    .select("preferences")
    .lean()
    .exec();
  const preferencesByUser = new Map(users.map((user) => [user._id.toString(), user.preferences]));
  const preferenceKey = kind === "newSession" ? "emailNewSession" : "emailReschedule";

  return players
    .filter((player) => {
      const preferences = preferencesByUser.get(player.userId);

      return preferencesByUser.has(player.userId) && preferences?.[preferenceKey] !== false;
    })
    .map((player) => ({
      userId: player.userId,
      nickname: player.nickname,
      email: player.email,
      timeZone: preferencesByUser.get(player.userId)?.timeZone ?? DEFAULT_USER_TIME_ZONE
    }));
}

/**
 * One invite per session per scheduled time. The claim happens before any send, so a retry or a
 * parallel request cannot email twice. A failed send is not retried (v1).
 */
async function claimNewSessionInvite(session: SessionEmailSession) {
  const claimed = await GameSession.findOneAndUpdate(
    { _id: session.id, invitedScheduledAt: null },
    { $set: { invitedScheduledAt: session.scheduledAt } }
  )
    .select("_id")
    .lean()
    .exec();

  return Boolean(claimed);
}

async function claimRescheduleEmail(session: SessionEmailSession) {
  const cutoff = new Date(Date.now() - RESCHEDULE_EMAIL_COOLDOWN_MS);
  const claimed = await GameSession.findOneAndUpdate(
    {
      _id: session.id,
      invitedScheduledAt: { $ne: session.scheduledAt },
      $or: [{ lastRescheduleEmailAt: null }, { lastRescheduleEmailAt: { $lt: cutoff } }]
    },
    { $set: { invitedScheduledAt: session.scheduledAt, lastRescheduleEmailAt: new Date() } }
  )
    .select("_id")
    .lean()
    .exec();

  return Boolean(claimed);
}

async function sendSessionEmails(
  kind: SessionEmailKind,
  campaign: SessionEmailCampaign,
  session: SessionEmailSession,
  claim: (session: SessionEmailSession) => Promise<boolean>
) {
  try {
    if (!(await claim(session))) {
      return;
    }

    const recipients = await loadRecipients(campaign, kind);

    for (const recipient of recipients) {
      try {
        const email = buildSessionEmail({ kind, campaign, session, recipient });

        await sendAuthEmail({
          kind: kind === "newSession" ? "session_invite" : "session_reschedule",
          to: recipient.email,
          subject: email.subject,
          text: email.text
        });
      } catch (error) {
        // One failed recipient must not block the others. No address goes to Sentry.
        captureServerError(error, {
          area: "game-session-email",
          action: kind,
          tags: { campaignId: campaign.id }
        });
      }
    }
  } catch (error) {
    captureServerError(error, {
      area: "game-session-email",
      action: kind,
      tags: { campaignId: campaign.id }
    });
  }
}

/** Never throws. Callers do not await it, so a slow mail provider cannot slow a session write. */
export function notifyPlayersOfNewSession(
  campaign: SessionEmailCampaign,
  session: SessionEmailSession
) {
  return sendSessionEmails("newSession", campaign, session, claimNewSessionInvite);
}

/** Never throws. Callers do not await it. */
export function notifyPlayersOfReschedule(
  campaign: SessionEmailCampaign,
  session: SessionEmailSession
) {
  return sendSessionEmails("reschedule", campaign, session, claimRescheduleEmail);
}
