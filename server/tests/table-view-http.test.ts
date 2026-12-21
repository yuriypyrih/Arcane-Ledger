import { afterAll, beforeAll, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { Campaign } from "../src/models/Campaign";
import { CharacterSheet } from "../src/models/CharacterSheet";
import { GameSession } from "../src/models/GameSession";
import { PartyGroup } from "../src/models/PartyGroup";
import { createPartyCampaign } from "./support/campaigns";
import { startTestDatabase } from "./support/database";
import { createTestUser, testPassword } from "./support/users";

vi.mock("../src/services/authEmailService", () => ({
  sendAuthEmail: vi.fn(async () => undefined)
}));

const app = createApp();
const gm = request.agent(app);
const player = request.agent(app);
const outsider = request.agent(app);
let stop: (() => Promise<void>) | undefined;
let campaignId = "";

const table = () => `/api/v1/campaigns/${campaignId}/table`;

beforeAll(async () => {
  stop = await startTestDatabase();
  await GameSession.init();

  for (const [name, agent] of Object.entries({ gm, player, outsider })) {
    const email = `table-${name}@example.test`;
    await createTestUser(email);
    await agent.post("/api/v1/auth/login").send({ email, password: testPassword }).expect(200);
  }

  campaignId = await createPartyCampaign(gm, [player]);
  const partyId = (await Campaign.findById(campaignId).lean())?.selectedPartyId;
  const members = await CharacterSheet.find({ partyGroupId: partyId }).select("_id").lean();
  await PartyGroup.updateOne({ _id: partyId }, { $set: { characterIds: members.map((member) => member._id) } });
});

afterAll(async () => {
  await stop?.();
});

it("accepts only public https picture links", async () => {
  const bad = [
    "http://example.com/map.png",
    "https://user:secret@example.com/map.png",
    "https://localhost/map.png",
    "https://192.168.1.5/map.png",
    "https://10.0.0.1/map.png",
    "https://[::1]/map.png",
    "https://printer.local/map.png",
    "https://intranet/map.png",
    "javascript:alert(1)",
    "https://example.com/has space.png",
    `https://example.com/${"a".repeat(2100)}`
  ];

  for (const url of bad) {
    const response = await gm.post(`${table()}/pictures`).send({ url, title: "x" });
    expect(response.status, url).toBe(400);
    expect(response.body.error.code, url).toBe("INVALID_PICTURE_URL");
  }

  const ok = await gm.post(`${table()}/pictures`).send({ url: "https://images.example.com/map.png", title: "Dock Ward" }).expect(201);
  expect(ok.body.library).toEqual([expect.objectContaining({ title: "Dock Ward", host: "images.example.com" })]);
});

it("keeps the library GM-only and shows players only the current picture", async () => {
  await player.get(`${table()}/pictures`).expect(403);
  await player.post(`${table()}/pictures`).send({ url: "https://images.example.com/x.png" }).expect(403);
  await outsider.get(`${table()}/pictures`).expect(404);
  await outsider.get(table()).expect(404);

  const library = (await gm.get(`${table()}/pictures`).expect(200)).body.library as Array<{ id: string }>;
  const pictureId = library[0]!.id;

  // Saved but not shown: players see no picture and never receive the library.
  const hidden = await player.get(table()).expect(200);
  expect(hidden.body.picture).toBeNull();
  expect(JSON.stringify(hidden.body)).not.toContain("images.example.com");

  await player.put(`${table()}/picture`).send({ pictureId }).expect(403);
  await gm.put(`${table()}/picture`).send({ pictureId: "0".repeat(24) }).expect(404);
  await gm.put(`${table()}/picture`).send({ pictureId }).expect(200);

  const shown = await player.get(table()).expect(200);
  expect(shown.body.picture).toEqual(expect.objectContaining({ id: pictureId, host: "images.example.com" }));
  expect(shown.body.viewerRole).toBe("player");

  // Deleting the shown picture takes it off the table.
  await gm.delete(`${table()}/pictures/${pictureId}`).expect(200);
  expect((await player.get(table()).expect(200)).body.picture).toBeNull();

  // The campaign API itself never carries the picture fields.
  expect(JSON.stringify((await gm.get(`/api/v1/campaigns/${campaignId}`)).body)).not.toContain("tablePicture");
});

it("limits the library to 30 pictures", async () => {
  // Seed 29 directly so this test does not spend the per-minute write budget.
  const seeded = Array.from({ length: 29 }, (_, index) => ({ url: `https://images.example.com/${index}.png`, title: "" }));
  await Campaign.updateOne({ _id: campaignId }, { $set: { tablePictureLibrary: seeded } });

  await gm.post(`${table()}/pictures`).send({ url: "https://images.example.com/last.png" }).expect(201);
  const full = await gm.post(`${table()}/pictures`).send({ url: "https://images.example.com/extra.png" }).expect(409);
  expect(full.body.error.code).toBe("PICTURE_LIBRARY_FULL");
});

it("lists the initiative order for any member with no numbers", async () => {
  const idle = await player.get(table()).expect(200);
  expect(idle.body.tracker).toBeNull();
  expect(idle.body.session).toBeNull();

  const session = await gm.post(`/api/v1/campaigns/${campaignId}/sessions`).send({ title: "Table night", scheduledAt: "2030-06-01T18:00:00.000Z" }).expect(201);
  await gm.post(`/api/v1/campaigns/${campaignId}/sessions/${session.body.session.id}/start`).expect(200);
  const encounter = await gm.post(`/api/v1/campaigns/${campaignId}/prepared-encounters`).send({ name: "Ambush" }).expect(201);
  await gm
    .post(`/api/v1/campaigns/${campaignId}/sessions/${session.body.session.id}/encounter`)
    .send({ preparedEncounterId: encounter.body.patch.preparedEncounters[0].id, requestInitiative: false })
    .expect(201);

  const live = (await gm.get(`/api/v1/campaigns/${campaignId}`)).body.campaign.liveEncounterTracker;
  const ref = live.partyMembers[0];
  await gm
    .patch(`/api/v1/campaigns/${campaignId}/live-encounter`)
    .send({
      roundNumber: 3,
      revision: live.revision,
      activeParticipantId: ref.participantId,
      partyMembers: [],
      creatures: live.creatures,
      initiativeOrder: [ref]
    })
    .expect(200);

  const view = await player.get(table()).expect(200);
  expect(view.body.session).toEqual(expect.objectContaining({ title: "Table night" }));
  // A character sheet only knows its party, so the same view opens by party id.
  const partyId = String((await Campaign.findById(campaignId).lean())?.selectedPartyId);
  const byParty = await player.get(`/api/v1/campaigns/${partyId}/table`).expect(200);
  expect(byParty.body.campaign.id).toBe(campaignId);
  await outsider.get(`/api/v1/campaigns/${partyId}/table`).expect(404);

  expect(view.body.tracker.roundNumber).toBe(3);
  expect(view.body.tracker.activeParticipantId).toBe(ref.participantId);
  expect(view.body.tracker.initiativeOrder).toEqual([expect.objectContaining({ kind: "party-member" })]);
  // Fields the GM never shares players stay off the wire.
  expect(JSON.stringify(view.body)).not.toMatch(/sessionNotes|gmNotes|dmDescription/);
});
