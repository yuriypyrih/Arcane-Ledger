import { publishSessionChanged } from "./sessionRealtime.js";

/**
 * Kinds of change the live tracker reports. They all end up as the same hint to connected clients
 * (`session.changed` on the campaign topic), which then refetch the state they show.
 */
export type CampaignEvent =
  | { type: "live-encounter.updated"; campaignId: string; revision: number }
  // A party member's sheet (HP, AC, ...) or an encounter creature changed: clients refetch the tracker.
  | { type: "party-member.updated"; campaignId: string }
  | { type: "encounter-creature.updated"; campaignId: string };

export function publishCampaignEvent(event: CampaignEvent) {
  void publishSessionChanged(event.campaignId);
}
