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
const playerOne = request.agent(app);
const playerTwo = request.agent(app);
const outsider = request.agent(app);
let stop: (() => Promise<void>) | undefined;
let campaignId = "";
let sessionId = "";
let preparedEncounterId = "";
let characterOne = "";

const sessions = () => `/api/v1/campaigns/${campaignId}/sessions`;
const combat = () => `/api/v1/campaigns/${campaignId}/combat`;

beforeAll(async () => {
  stop = await startTestDatabase();
  await GameSession.init();

  for (const [name, agent] of Object.entries({ gm, playerOne, playerTwo, outsider })) {
    const email = `combat-${name}@example.test`;
    await createTestUser(email);
    await agent.post("/api/v1/auth/login").send({ email, password: testPassword }).expect(200);
  }

  campaignId = await createPartyCampaign(gm, [playerOne, playerTwo]);

  // The tracker builds its roster from the party's own character list.
  const partyId = (await Campaign.findById(campaignId).lean())?.selectedPartyId;
  const members = await CharacterSheet.find({ partyGroupId: partyId }).select("_id").lean();
  await PartyGroup.updateOne({ _id: partyId }, { $set: { characterIds: members.map((member) => member._id) } });
  const created = await gm
    .post(`/api/v1/campaigns/${campaignId}/prepared-encounters`)
    .send({ name: "Ambush" })
    .expect(201);
  preparedEncounterId = created.body.patch.preparedEncounters[0].id;

  const session = await gm.post(sessions()).send({ title: "Combat night", scheduledAt: "2030-05-01T18:00:00.000Z" }).expect(201);
  sessionId = session.body.session.id;
});

afterAll(async () => {
  await stop?.();
});

it("starts an encounter only from a live session and asks each player for initiative", async () => {
  const payload = { preparedEncounterId, requestInitiative: true };

  // Not live yet.
  const early = await gm.post(`${sessions()}/${sessionId}/encounter`).send(payload).expect(409);
  expect(early.body.error.code).toBe("SESSION_INVALID_STATE");

  await gm.post(`${sessions()}/${sessionId}/start`).expect(200);
  await playerOne.post(`${sessions()}/${sessionId}/encounter`).send(payload).expect(403);
  await outsider.post(`${sessions()}/${sessionId}/encounter`).send(payload).expect(404);

  const started = await gm.post(`${sessions()}/${sessionId}/encounter`).send(payload).expect(201);
  expect(started.body.active).toBe(true);
  expect(started.body.requests).toHaveLength(2);
  expect(started.body.requests.every((entry: { status: string }) => entry.status === "requested")).toBe(true);

  const ownView = await playerOne.get(`${combat()}/initiative`).expect(200);
  expect(ownView.body.requests).toHaveLength(1);
  characterOne = ownView.body.requests[0].characterId;
  await outsider.get(`${combat()}/initiative`).expect(404);

  const prompts = await playerOne.get("/api/v1/sessions/combat").expect(200);
  expect(prompts.body.prompts).toEqual([expect.objectContaining({ campaignId, characterId: characterOne })]);
  expect((await gm.get("/api/v1/sessions/combat").expect(200)).body.prompts).toEqual([]);
});

it("applies a first roll to the tracker, keeps rolls private and validates totals", async () => {
  await playerOne.put(`${combat()}/initiative/${characterOne}`).send({ total: 3.5 }).expect(400);
  await playerOne.put(`${combat()}/initiative/${characterOne}`).send({ total: 500 }).expect(400);
  // A player cannot roll for somebody else's character.
  const other = (await playerTwo.get(`${combat()}/initiative`)).body.requests[0].characterId;
  await playerOne.put(`${combat()}/initiative/${other}`).send({ total: 10 }).expect(409);

  const submitted = await playerOne.put(`${combat()}/initiative/${characterOne}`).send({ total: 17 }).expect(200);
  // The first roll is applied at once, so the request is closed.
  expect(submitted.body.requests[0]).toEqual(expect.objectContaining({ status: "approved", total: 17 }));
  const live = (await gm.get(`/api/v1/campaigns/${campaignId}`).expect(200)).body.campaign.liveEncounterTracker;
  const inOrder = live.initiativeOrder.find((entry: { characterId?: string }) => entry.characterId === characterOne);
  expect(inOrder.initiative).toBe(17);
  // No longer prompted once submitted, and player two cannot see the number in the roll list.
  expect((await playerOne.get("/api/v1/sessions/combat")).body.prompts).toEqual([]);
  const otherView = (await playerTwo.get(`${combat()}/initiative`)).body.requests as Array<{ total: number | null }>;
  expect(otherView.every((request) => request.total === null)).toBe(true);

  // A re-roll waits for the GM. Only the roller and the GM see that it is waiting.
  const partyId = String((await Campaign.findById(campaignId).lean())?.selectedPartyId);
  const reroll = await playerOne
    .patch(`/api/v1/party-groups/${partyId}/live-encounter/initiative`)
    .send({ characterId: characterOne, initiative: 20 })
    .expect(200);
  expect(reroll.body.requested).toBe(true);
  const pendingOf = (body: { liveEncounterTracker: { initiativeOrder: Array<{ characterId?: string; pendingInitiative?: number | null }> } }) =>
    body.liveEncounterTracker.initiativeOrder.find((entry) => entry.characterId === characterOne)?.pendingInitiative ?? null;
  expect(pendingOf((await playerOne.get(`/api/v1/party-groups/${partyId}/live-encounter`)).body)).toBe(20);
  expect(pendingOf((await playerTwo.get(`/api/v1/party-groups/${partyId}/live-encounter`)).body)).toBeNull();
  expect(JSON.stringify((await playerTwo.get(`/api/v1/campaigns/${campaignId}/table`)).body)).not.toContain('"pendingInitiative":20');
  expect(pendingOf({ liveEncounterTracker: (await gm.get(`/api/v1/campaigns/${campaignId}`)).body.campaign.liveEncounterTracker })).toBe(20);

  await playerOne.post(`${combat()}/initiative/${characterOne}/approve`).send({}).expect(403);
  // The GM cannot approve a roll that was never submitted unless they enter the number.
  await gm.post(`${combat()}/initiative/${other}/approve`).send({}).expect(409);
  const gmOverride = await gm.post(`${combat()}/initiative/${other}/approve`).send({ total: 9 }).expect(200);
  expect(gmOverride.body.requests.map((entry: { status: string }) => entry.status)).toEqual(["approved", "approved"]);
});

it("keeps initiative data through GM tracker edits and clears the encounter when the session ends", async () => {
  const tracker = await gm.get(`/api/v1/campaigns/${campaignId}`).expect(200);
  const live = tracker.body.campaign.liveEncounterTracker;

  await gm
    .patch(`/api/v1/campaigns/${campaignId}/live-encounter`)
    .send({
      roundNumber: 2,
      revision: live.revision,
      activeParticipantId: null,
      partyMembers: live.partyMembers,
      creatures: live.creatures,
      initiativeOrder: live.initiativeOrder
    })
    .expect(200);
  expect((await gm.get(`${combat()}/initiative`)).body.requests).toHaveLength(2);

  // Once a character is in the initiative order it is no longer in the party list.
  // It must still count as "your turn" for its owner, and only for its owner.
  const ref = [...live.partyMembers, ...live.initiativeOrder].find(
    (member: { characterId: string }) => member.characterId === characterOne
  );
  await gm
    .patch(`/api/v1/campaigns/${campaignId}/live-encounter`)
    .send({
      roundNumber: 2,
      revision: live.revision + 1,
      activeParticipantId: ref.participantId,
      partyMembers: live.partyMembers.filter((member: { participantId: string }) => member.participantId !== ref.participantId),
      creatures: live.creatures,
      initiativeOrder: [ref]
    })
    .expect(200);
  const turn = await playerOne.get("/api/v1/sessions/combat").expect(200);
  expect(turn.body.yourTurn).toEqual([expect.objectContaining({ characterId: characterOne, round: 2 })]);
  expect((await playerTwo.get("/api/v1/sessions/combat")).body.yourTurn).toEqual([]);

  await gm.post(`${sessions()}/${sessionId}/end`).expect(200);
  const campaign = await Campaign.findById(campaignId).lean();
  expect(campaign?.liveEncounterTracker ?? null).toBeNull();
  expect((await playerOne.get(`${combat()}/initiative`)).body).toEqual({ active: false, round: null, requests: [] });
});

it("applies a roll only to the campaign it was made in when one party is used in two campaigns", async () => {
  const firstId = await createPartyCampaign(gm, [playerOne]);
  const partyId = (await Campaign.findById(firstId).lean())?.selectedPartyId;
  const members = await CharacterSheet.find({ partyGroupId: partyId }).select("_id").lean();
  await PartyGroup.updateOne({ _id: partyId }, { $set: { characterIds: members.map((member) => member._id) } });
  const secondId = (await gm.post("/api/v1/campaigns").send({ name: "Second campaign" }).expect(201)).body.campaign.id as string;
  await Campaign.updateOne({ _id: secondId }, { $set: { selectedPartyId: partyId } });

  const begin = async (id: string) => {
    const encounter = await gm.post(`/api/v1/campaigns/${id}/prepared-encounters`).send({ name: "Fight" }).expect(201);
    const session = await gm.post(`/api/v1/campaigns/${id}/sessions`).send({ title: "Night", scheduledAt: "2030-06-01T18:00:00.000Z" }).expect(201);
    await gm.post(`/api/v1/campaigns/${id}/sessions/${session.body.session.id}/start`).expect(200);
    await gm
      .post(`/api/v1/campaigns/${id}/sessions/${session.body.session.id}/encounter`)
      .send({ preparedEncounterId: encounter.body.patch.preparedEncounters[0].id, requestInitiative: true })
      .expect(201);
  };

  // The second campaign starts last, so its tracker is the most recently updated one for the party.
  await begin(firstId);
  await begin(secondId);
  const characterId = String(members[0]!._id);

  await playerOne.put(`/api/v1/campaigns/${firstId}/combat/initiative/${characterId}`).send({ total: 14 }).expect(200);

  const trackerOf = async (id: string) =>
    (await gm.get(`/api/v1/campaigns/${id}`).expect(200)).body.campaign.liveEncounterTracker as {
      initiativeOrder: Array<{ characterId?: string; initiative?: number | null }>;
    };
  const first = (await trackerOf(firstId)).initiativeOrder.find((entry) => entry.characterId === characterId);
  const second = (await trackerOf(secondId)).initiativeOrder.find((entry) => entry.characterId === characterId);

  expect(first?.initiative).toBe(14);
  expect(second?.initiative ?? null).toBeNull();
});
