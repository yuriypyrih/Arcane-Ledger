import { apiGet, apiPatch, apiPost, apiPut, type ApiRequestOptions } from "./client";

export type SessionRole = "owner" | "player";
export type SessionStatus = "planned" | "live" | "ended" | "cancelled";
export type SessionAnswer = "yes" | "maybe" | "no";

export type SessionCampaignSummary = {
  id: string;
  name: string;
  role: SessionRole;
  gmNickname: string | null;
};

export type SessionAnswerTotals = { yes: number; maybe: number; no: number };

type SessionCore = {
  id: string;
  campaignId: string;
  title: string;
  scheduledAt: string;
  durationMinutes: number;
  status: SessionStatus;
  hidden: boolean;
  revision: number;
  updatedAt: string | null;
};

export type OwnerSessionRecord = SessionCore & {
  viewerRole: "owner";
  recap: string;
  linkedEncounterIds: string[];
  recapReminderDismissedAt: string | null;
  availability: {
    totals: SessionAnswerTotals;
    answers: Array<{ userId: string; nickname: string; answer: SessionAnswer | null }>;
  };
  attendance: {
    attendedUserIds: string[];
    roster: Array<{ userId: string; nickname: string; attended: boolean }>;
  };
};

export type PlayerSessionRecord = SessionCore & {
  viewerRole: "player";
  recap: string | null;
  availability: { totals: SessionAnswerTotals; own: SessionAnswer | null };
  attended: boolean | null;
};

export type SessionRecord = OwnerSessionRecord | PlayerSessionRecord;

export type SessionBellItem = {
  id: string;
  kind: "live" | "answer" | "recap";
  campaignId: string;
  campaignName: string;
  sessionId: string;
  title: string;
  scheduledAt: string;
  totals: SessionAnswerTotals | null;
};

export type SessionInput = { title: string; scheduledAt: string; durationMinutes: number };

const sessionsPath = (campaignId: string) => `/campaigns/${campaignId}/sessions`;

export function listSessionCampaigns(options?: ApiRequestOptions) {
  return apiGet<{ campaigns: SessionCampaignSummary[] }>("/sessions/campaigns", options);
}

export function getSessionBell(options?: ApiRequestOptions) {
  return apiGet<{ count: number; items: SessionBellItem[] }>("/sessions/bell", options);
}

export function listCampaignSessions(campaignId: string, options?: ApiRequestOptions) {
  return apiGet<{ sessions: SessionRecord[] }>(sessionsPath(campaignId), options);
}

export function createCampaignSession(
  campaignId: string,
  input: SessionInput,
  options?: ApiRequestOptions
) {
  return apiPost<SessionRecord>(sessionsPath(campaignId), input, options);
}

export function updateCampaignSession(
  campaignId: string,
  sessionId: string,
  input: Partial<SessionInput> & { revision: number; recap?: string },
  options?: ApiRequestOptions
) {
  return apiPatch<SessionRecord>(`${sessionsPath(campaignId)}/${sessionId}`, input, options);
}

export function runCampaignSessionAction(
  campaignId: string,
  sessionId: string,
  action: "cancel" | "start" | "end",
  options?: ApiRequestOptions
) {
  return apiPost<SessionRecord>(`${sessionsPath(campaignId)}/${sessionId}/${action}`, {}, options);
}

export function setSessionAttendance(
  campaignId: string,
  sessionId: string,
  attendedUserIds: string[],
  options?: ApiRequestOptions
) {
  return apiPatch<SessionRecord>(
    `${sessionsPath(campaignId)}/${sessionId}/attendance`,
    { attendedUserIds },
    options
  );
}

export function setSessionAvailability(
  campaignId: string,
  sessionId: string,
  answer: SessionAnswer,
  options?: ApiRequestOptions
) {
  return apiPut<SessionRecord>(
    `${sessionsPath(campaignId)}/${sessionId}/availability`,
    { answer },
    options
  );
}

export function setSessionHidden(
  campaignId: string,
  sessionId: string,
  hidden: boolean,
  options?: ApiRequestOptions
) {
  return apiPut<SessionRecord>(`${sessionsPath(campaignId)}/${sessionId}/hidden`, { hidden }, options);
}

export function dismissSessionRecapReminder(
  campaignId: string,
  sessionId: string,
  options?: ApiRequestOptions
) {
  return apiPost<SessionRecord>(
    `${sessionsPath(campaignId)}/${sessionId}/recap-reminder/dismiss`,
    {},
    options
  );
}
