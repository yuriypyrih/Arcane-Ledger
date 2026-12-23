import { randomUUID } from "node:crypto";
import type { Agent } from "supertest";
import { Campaign } from "../../src/models/Campaign";
import { CharacterSheet } from "../../src/models/CharacterSheet";
import { portableSheet } from "./sheet";

/** Creates a campaign whose selected party holds one character for each given player. */
export async function createPartyCampaign(gm: Agent, players: Agent[]) {
  const created = await gm.post("/api/v1/campaigns").send({ name: "Session Test Campaign" }).expect(201);
  const campaignId: string = created.body.campaign.id;
  const party = await gm.post("/api/v1/party-groups").send({ name: "Session Test Party" }).expect(201);
  const partyId: string = party.body.partyGroup.id;

  for (const player of players) {
    const imported = await player
      .post("/api/v1/characters/import")
      .send({ records: [{ clientId: randomUUID(), sheet: portableSheet() }] })
      .expect(201);
    await CharacterSheet.updateOne(
      { _id: imported.body.characters[0].id },
      { $set: { partyGroupId: partyId } }
    );
  }

  await Campaign.updateOne({ _id: campaignId }, { $set: { selectedPartyId: partyId } });

  return campaignId;
}
