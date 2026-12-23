import type { Types } from "mongoose";
import { campaignTopic, publishRealtimeEvent } from "./realtimeEventBus.js";

/** Tells connected clients that something about a campaign's sessions or combat changed. */
export async function publishSessionChanged(campaignId: Types.ObjectId | string) {
  try {
    await publishRealtimeEvent({
      type: "session.changed",
      topics: [campaignTopic(campaignId.toString())]
    });
  } catch (error) {
    // Events are hints. A failed publish must never fail the write that already succeeded.
    console.warn("Could not publish a session event.", error);
  }
}
