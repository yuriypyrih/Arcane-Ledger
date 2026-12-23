import { useSessionEvents } from "../pages/SessionsPage/sessionEvents";

export type CampaignEventType =
  | "connected"
  | "live-encounter.updated"
  | "party-member.updated"
  | "encounter-creature.updated"
  | "game-session.updated"
  | "game-session.started";

export type CampaignEventHandler = (
  type: CampaignEventType,
  campaignId?: string,
  revision?: number
) => void;

/**
 * The live tracker listens through the shared sessions event stream. That stream only says that
 * "something changed", so every notification is reported as "connected": listeners refetch
 * their own authoritative state instead of reading anything from the event.
 */
export function useCampaignEvents(campaignIds: string[], onChange: CampaignEventHandler) {
  useSessionEvents(() => onChange("connected"), campaignIds.length > 0);
}

/** Same, for players who only know their party. */
export function usePartyEvents(partyGroupId: string | null, onChange: CampaignEventHandler) {
  useSessionEvents(() => onChange("connected"), Boolean(partyGroupId));
}
