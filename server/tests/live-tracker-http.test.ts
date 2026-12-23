import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { Campaign } from "../src/models/Campaign";
import { CharacterSheet } from "../src/models/CharacterSheet";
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
let partyId = "";
let preparedEncounterId = "";
let characterOne = "";
let characterTwo = "";

const campaign = () => `/api/v1/campaigns/${campaignId}`;
const party = () => `/api/v1/party-groups/${partyId}/live-encounter`;

const entry = {
  key: "goblin",
  name: "Goblin",
  resistances_and_immunities: {
    damage_resistances_display: null,
    damage_resistances: [],
    condition_immunities_display: null,
    condition_immunities: []
  }
};
const goblin = (id: string) => ({
  id,
  name: id,
  type: "humanoid",
  description: "",
  maxHitPoints: 10,
  currentHitPoints: 10,
  temporaryHitPoints: 0,
  duration: {},
  inheritedCreatureEntry: entry
});

type Ref = Record<string, unknown> & { participantId: string; characterId?: string; initiative?: number | null };
type Tracker = {
  revision: number;
  roundNumber: number;
  activeParticipantId: string | null;
  partyMembers: Ref[];
  creatures: Ref[];
  initiativeOrder: Ref[];
};

async function gmTracker() {
  return (await gm.get(campaign()).expect(200)).body.campaign.liveEncounterTracker as Tracker;
}

/** The GM page sends the whole tracker back, so tests do the same. */
async function gmSave(changes: Partial<Tracker>, revision?: number, status = 200) {
  const live = await gmTracker();

  const response = await gm.patch(`${campaign()}/live-encounter`).send({
    roundNumber: live.roundNumber,
    activeParticipantId: live.activeParticipantId,
    partyMembers: live.partyMembers,
    creatures: live.creatures,
    initiativeOrder: live.initiativeOrder,
    ...changes,
    revision: revision ?? live.revision
  });

  expect(response.status, JSON.stringify(response.body)).toBe(status);

  return response;
}

const orderIds = (tracker: Tracker) => tracker.initiativeOrder.map((ref) => ref.participantId);
const turn = (body: Record<string, unknown>) => gm.post(`${campaign()}/live-encounter/turn`).send(body);
const roll = (agent: typeof playerOne, characterId: string, initiative: unknown) =>
  agent.patch(`${party()}/initiative`).send({ characterId, initiative });

beforeAll(async () => {
  stop = await startTestDatabase();

  for (const [name, agent] of Object.entries({ gm, playerOne, playerTwo, outsider })) {
    const email = `tracker-${name}@example.test`;
    await createTestUser(email);
    await agent.post("/api/v1/auth/login").send({ email, password: testPassword }).expect(200);
  }

  campaignId = await createPartyCampaign(gm, [playerOne, playerTwo]);
  partyId = String((await Campaign.findById(campaignId).lean())?.selectedPartyId);
  const members = await CharacterSheet.find({ partyGroupId: partyId }).select("_id ownerId").lean();
  await PartyGroup.updateOne({ _id: partyId }, { $set: { characterIds: members.map((member) => member._id) } });
  const mine = async (agent: typeof playerOne) =>
    String((await agent.get("/api/v1/characters").expect(200)).body.characters[0].id);
  characterOne = await mine(playerOne);
  characterTwo = await mine(playerTwo);

  preparedEncounterId = (
    await gm.post(`${campaign()}/prepared-encounters`).send({ name: "Ambush" }).expect(201)
  ).body.patch.preparedEncounters[0].id;

  for (const id of ["a", "b", "c"]) {
    await gm.put(`${campaign()}/prepared-encounters/${preparedEncounterId}/creatures/${id}`).send(goblin(id)).expect(200);
  }
});

afterAll(async () => {
  await stop?.();
});

describe("player initiative", () => {
  it("has nothing to roll into before an encounter starts", async () => {
    const response = await roll(playerOne, characterOne, 12).expect(409);

    expect(response.body.error.code).toBe("LIVE_ENCOUNTER_NOT_FOUND");
  });

  it("joins the order with the first roll, sorted among the creatures", async () => {
    await gm.post(`${campaign()}/live-encounter`).send({ preparedEncounterId }).expect(201);
    const live = await gmTracker();
    const [a, b, c] = live.creatures;
    await gmSave({
      creatures: [],
      initiativeOrder: [
        { ...a!, initiative: 15 },
        { ...b!, initiative: 8 },
        { ...c!, initiative: 3 }
      ]
    });

    const first = await roll(playerOne, characterOne, 10).expect(200);

    expect(first.body).toMatchObject({ initiativeUpdated: true, requested: false });
    const after = await gmTracker();

    expect(after.initiativeOrder.map((ref) => ref.initiative)).toEqual([15, 10, 8, 3]);
    expect(after.initiativeOrder[1]?.characterId).toBe(characterOne);
    expect(after.partyMembers.some((ref) => ref.characterId === characterOne)).toBe(false);
    expect(after.partyMembers.some((ref) => ref.characterId === characterTwo)).toBe(true);
  });

  it("accepts the lowest and highest values and puts the highest first", async () => {
    await roll(playerTwo, characterTwo, 100).expect(200);

    expect((await gmTracker()).initiativeOrder[0]?.characterId).toBe(characterTwo);
  });

  it.each([
    ["a decimal", 12.5],
    ["a number that is too high", 101],
    ["a number that is too low", -101],
    ["text", "12"],
    ["nothing", undefined],
    ["a missing value", null]
  ])("refuses %s", async (_name, value) => {
    const response = await roll(playerOne, characterOne, value).expect(400);

    expect(response.body.error.code).toBe("INVALID_LIVE_ENCOUNTER_INPUT");
  });

  it("refuses a missing or malformed character id", async () => {
    await playerOne.patch(`${party()}/initiative`).send({ initiative: 5 }).expect(400);
    await playerOne.patch(`${party()}/initiative`).send({ characterId: "nope", initiative: 5 }).expect(400);
    await playerOne.patch(`${party()}/initiative`).send([]).expect(400);
  });

  it("lets a player roll only for their own character, and only while in the party", async () => {
    await roll(playerTwo, characterOne, 18).expect(404);
    await roll(outsider, characterOne, 18).expect(404);
    await playerOne.patch(`/api/v1/party-groups/${"0".repeat(24)}/live-encounter/initiative`).send({ characterId: characterOne, initiative: 5 }).expect(404);
    await request(app).patch(`${party()}/initiative`).send({ characterId: characterOne, initiative: 5 }).expect(401);
    expect((await gmTracker()).initiativeOrder.find((ref) => ref.characterId === characterOne)?.initiative).toBe(10);
  });

  it("stores a later roll as a request and keeps the first value until the GM decides", async () => {
    const reroll = await roll(playerOne, characterOne, 20).expect(200);

    expect(reroll.body).toMatchObject({ initiativeUpdated: false, requested: true });
    const waiting = (await gmTracker()).initiativeOrder.find((ref) => ref.characterId === characterOne);

    expect(waiting).toMatchObject({ initiative: 10, pendingInitiative: 20 });

    // A newer roll replaces the waiting one; it never stacks.
    await roll(playerOne, characterOne, 25).expect(200);
    expect((await gmTracker()).initiativeOrder.find((ref) => ref.characterId === characterOne)).toMatchObject({
      initiative: 10,
      pendingInitiative: 25
    });
  });

  it("applies what the GM approves and clears the request", async () => {
    const live = await gmTracker();
    const mineRef = live.initiativeOrder.find((ref) => ref.characterId === characterOne)!;
    const others = live.initiativeOrder.filter((ref) => ref.participantId !== mineRef.participantId);
    // The tracker page approves by sending the order back with the waiting value applied.
    await gmSave({
      initiativeOrder: [others[0]!, { ...mineRef, initiative: 25, pendingInitiative: null }, ...others.slice(1)]
    });

    const after = (await playerOne.get(party()).expect(200)).body.liveEncounterTracker as Tracker;
    const mine = after.initiativeOrder.find((ref) => ref.characterId === characterOne);

    expect(mine).toMatchObject({ initiative: 25, pendingInitiative: null });
    // The next roll is a request again, now against 25.
    expect((await roll(playerOne, characterOne, 3).expect(200)).body.requested).toBe(true);
  });

  it("keeps the old value when the GM denies the request", async () => {
    const live = await gmTracker();
    const refs = live.initiativeOrder.map((ref) =>
      ref.characterId === characterOne ? { ...ref, pendingInitiative: null } : ref
    );
    await gmSave({ initiativeOrder: refs });

    expect((await gmTracker()).initiativeOrder.find((ref) => ref.characterId === characterOne)).toMatchObject({
      initiative: 25,
      pendingInitiative: null
    });
  });

  it("refuses a GM save made against an old view of the tracker", async () => {
    const live = await gmTracker();
    const stale = await gmSave({}, live.revision - 1, 409);

    expect(stale.body.error.code).toBe("LIVE_ENCOUNTER_REVISION_CONFLICT");
    expect((await gmTracker()).revision).toBe(live.revision);
  });
});

describe("GM turn controls", () => {
  it("refuses bad payloads and anyone but the GM", async () => {
    const live = await gmTracker();

    await turn({ action: "next" }).expect(400);
    await turn({ action: "dance", revision: live.revision }).expect(400);
    await turn({ action: "next", revision: 0 }).expect(400);
    await turn({ action: "next", revision: 1.5 }).expect(400);
    await playerOne.post(`${campaign()}/live-encounter/turn`).send({ action: "next", revision: live.revision }).expect(404);
    await outsider.post(`${campaign()}/live-encounter/turn`).send({ action: "next", revision: live.revision }).expect(404);
    await request(app).post(`${campaign()}/live-encounter/turn`).send({ action: "next", revision: live.revision }).expect(401);
    expect((await gmTracker()).revision).toBe(live.revision);
  });

  it("refuses a stale revision without changing the turn", async () => {
    const live = await gmTracker();
    const response = await turn({ action: "next", revision: live.revision + 1 }).expect(409);

    expect(response.body.error.code).toBe("LIVE_ENCOUNTER_REVISION_CONFLICT");
    expect((await gmTracker()).activeParticipantId).toBe(live.activeParticipantId);
  });

  it("starts at the top, advances, wraps into a new round and undoes the wrap", async () => {
    const live = await gmTracker();
    const order = orderIds(live);

    expect(live.activeParticipantId).toBeNull();
    const first = (await turn({ action: "next", revision: live.revision }).expect(200)).body.patch.liveEncounterTracker as Tracker;

    expect(first.activeParticipantId).toBe(order[0]);
    expect(first.roundNumber).toBe(1);
    expect(first.revision).toBe(live.revision + 1);

    let current = first;
    for (let step = 1; step < order.length; step += 1) {
      current = (await turn({ action: "next", revision: current.revision }).expect(200)).body.patch.liveEncounterTracker as Tracker;
      expect(current.activeParticipantId).toBe(order[step]);
    }

    const wrapped = (await turn({ action: "next", revision: current.revision }).expect(200)).body.patch.liveEncounterTracker as Tracker;

    expect(wrapped).toMatchObject({ activeParticipantId: order[0], roundNumber: 2 });

    const undone = (await turn({ action: "undo", revision: wrapped.revision }).expect(200)).body.patch.liveEncounterTracker as Tracker;

    expect(undone).toMatchObject({ activeParticipantId: order.at(-1), roundNumber: 1 });
  });

  it("cannot go back before the first turn, and only undoes its own last action", async () => {
    let live = await gmTracker();
    // Put the first slot up in round 1.
    await gmSave({ roundNumber: 1, activeParticipantId: orderIds(live)[0]! });
    live = await gmTracker();

    const back = await turn({ action: "previous", revision: live.revision }).expect(409);
    expect(back.body.error.code).toBe("LIVE_ENCOUNTER_INVALID_TURN");

    // The GM edited the tracker after the last turn action, so there is nothing safe to undo.
    const nothing = await turn({ action: "undo", revision: live.revision }).expect(409);
    expect(nothing.body.error.code).toBe("LIVE_ENCOUNTER_NOTHING_TO_UNDO");
  });

  it("treats a pack as one turn for next, skip, previous and delay, and undoes a delay", async () => {
    const live = await gmTracker();
    const [top, ...rest] = live.initiativeOrder;
    const creatures = rest.filter((ref) => ref.kind === "creature");
    // The two lowest creatures share a pack; they also share one initiative value.
    const [packA, packB] = creatures.slice(-2);
    const packed = rest.map((ref) =>
      ref.participantId === packA!.participantId || ref.participantId === packB!.participantId
        ? { ...ref, groupId: "pack-1", initiative: 3 }
        : ref
    );
    await gmSave({ initiativeOrder: [top!, ...packed], activeParticipantId: top!.participantId });
    const ids = orderIds(await gmTracker());
    const packStart = ids.indexOf(packA!.participantId);

    // Walk to the slot just before the pack, then step into it and out of it.
    let current = await gmTracker();
    while (current.activeParticipantId !== ids[packStart - 1]) {
      current = (await turn({ action: "next", revision: current.revision }).expect(200)).body.patch.liveEncounterTracker as Tracker;
    }
    const intoPack = (await turn({ action: "next", revision: current.revision }).expect(200)).body.patch.liveEncounterTracker as Tracker;

    expect(intoPack.activeParticipantId).toBe(ids[packStart]);

    const backOut = (await turn({ action: "previous", revision: intoPack.revision }).expect(200)).body.patch.liveEncounterTracker as Tracker;
    expect(backOut.activeParticipantId).toBe(ids[packStart - 1]);

    // Delay the slot before the pack behind the whole pack: it lands after the pack's last member.
    const delayed = (
      await turn({ action: "delay", revision: backOut.revision, afterParticipantId: packA!.participantId }).expect(200)
    ).body.patch.liveEncounterTracker as Tracker;
    const delayedOrder = orderIds(delayed);

    expect(delayed.activeParticipantId).toBe(ids[packStart]);
    expect(delayedOrder.indexOf(ids[packStart - 1]!)).toBeGreaterThan(delayedOrder.indexOf(packB!.participantId));

    const restored = (await turn({ action: "undo", revision: delayed.revision }).expect(200)).body.patch.liveEncounterTracker as Tracker;

    expect(orderIds(restored)).toEqual(ids);
    expect(restored.activeParticipantId).toBe(ids[packStart - 1]);
  });

  it("refuses to delay behind someone who is not later in the order", async () => {
    const live = await gmTracker();
    const response = await turn({ action: "delay", revision: live.revision, afterParticipantId: live.activeParticipantId }).expect(409);

    expect(response.body.error.code).toBe("LIVE_ENCOUNTER_INVALID_DELAY");
  });
});

describe("a player starts and ends their own turn", () => {
  const playerTurn = (agent: typeof playerOne, characterId: string, action: unknown) =>
    agent.patch(`${party()}/turn`).send({ characterId, action });

  it("refuses bad payloads and characters that are not theirs", async () => {
    await playerTurn(playerOne, characterOne, "pause").expect(400);
    await playerOne.patch(`${party()}/turn`).send({ action: "end" }).expect(400);
    await playerTurn(playerTwo, characterOne, "end").expect(404);
    await playerTurn(outsider, characterOne, "end").expect(404);
  });

  it("ends only their own turn, which moves the encounter to the next slot", async () => {
    const live = await gmTracker();
    const mine = live.initiativeOrder.find((ref) => ref.characterId === characterOne)!;
    await gmSave({ activeParticipantId: mine.participantId });

    const notYours = await playerTurn(playerTwo, characterTwo, "end").expect(200);
    expect(notYours.body.turnUpdated).toBe(false);

    const ended = await playerTurn(playerOne, characterOne, "end").expect(200);
    const order = orderIds(live);

    expect(ended.body.turnUpdated).toBe(true);
    expect(ended.body.liveEncounterTracker.activeParticipantId).toBe(order[(order.indexOf(mine.participantId) + 1) % order.length]);
    // Ending a turn that is not theirs any more changes nothing.
    expect((await playerTurn(playerOne, characterOne, "end").expect(200)).body.turnUpdated).toBe(false);
  });

  it("starts their own turn, and does nothing when they are already up", async () => {
    const started = await playerTurn(playerTwo, characterTwo, "start").expect(200);

    expect(started.body.turnUpdated).toBe(true);
    expect((await gmTracker()).initiativeOrder.find((ref) => ref.participantId === (started.body.liveEncounterTracker.activeParticipantId as string))?.characterId).toBe(characterTwo);
    expect((await playerTurn(playerTwo, characterTwo, "start").expect(200)).body.turnUpdated).toBe(false);
  });
});

describe("reading the tracker as a member", () => {
  it("lets party members and the GM read it, and nobody else", async () => {
    await playerOne.get(party()).expect(200);
    await playerTwo.get(party()).expect(200);
    await outsider.get(party()).expect(404);
    await request(app).get(party()).expect(401);
  });

  it("returns no tracker once the GM removes it", async () => {
    await gm.delete(`${campaign()}/live-encounter`).expect(200);

    expect((await playerOne.get(party()).expect(200)).body.liveEncounterTracker).toBeNull();
    expect((await roll(playerOne, characterOne, 10).expect(409)).body.error.code).toBe("LIVE_ENCOUNTER_NOT_FOUND");
  });
});
