import { describe, expect, it } from "vitest";
import type {
  CampaignLiveEncounterTrackerParticipantRecord,
  CampaignLiveEncounterTrackerRecord
} from "../../src/api/campaigns";
import {
  addAllCreaturesToInitiative,
  clampInitiative,
  countGroupableTypes,
  getInitiativeSlotInfo,
  groupParticipants,
  groupSameType,
  leaveGroup,
  normalizeInitiativeGroups,
  resolveInitiativeRequest,
  setParticipantInitiative,
  sortInitiativeOrder,
  ungroupParticipants
} from "../../src/pages/DmToolsPage/liveEncounterInitiative";

const participant = (participantId: string, initiative: number | null) =>
  ({
    participantId,
    kind: "creature",
    initiative
  }) as unknown as CampaignLiveEncounterTrackerParticipantRecord;

describe("sortInitiativeOrder", () => {
  it("orders by value descending, keeps ties in place, and leaves unrolled participants last", () => {
    const sorted = sortInitiativeOrder([
      participant("none", null),
      participant("low", 8),
      participant("tie-first", 15),
      participant("high", 19),
      participant("tie-second", 15)
    ]);

    expect(sorted.map((entry) => entry.participantId)).toEqual([
      "high",
      "tie-first",
      "tie-second",
      "low",
      "none"
    ]);
  });
});

const creature = (
  participantId: string,
  initiative: number | null,
  extra: Record<string, unknown> = {}
) =>
  ({
    participantId,
    kind: "creature",
    initiative,
    groupId: null,
    creature: { name: participantId, inheritedCreatureEntry: { key: "goblin" } },
    ...extra
  }) as unknown as CampaignLiveEncounterTrackerParticipantRecord;
const member = (participantId: string, initiative: number | null, pending: number | null = null) =>
  ({
    participantId,
    kind: "party-member",
    characterId: participantId,
    initiative,
    pendingInitiative: pending
  }) as unknown as CampaignLiveEncounterTrackerParticipantRecord;
const trackerOf = (
  initiativeOrder: CampaignLiveEncounterTrackerParticipantRecord[],
  extra: Record<string, unknown> = {}
) =>
  ({
    activeParticipantId: null,
    creatures: [],
    initiativeOrder,
    partyMembers: [],
    ...extra
  }) as unknown as CampaignLiveEncounterTrackerRecord;
const ids = (tracker: CampaignLiveEncounterTrackerRecord) =>
  tracker.initiativeOrder.map((entry) => entry.participantId);
const groupOf = (tracker: CampaignLiveEncounterTrackerRecord, id: string) =>
  tracker.initiativeOrder.find((entry) => entry.participantId === id)?.groupId ?? null;

describe("initiative values", () => {
  it("clamps to the allowed range and drops decimals", () => {
    expect(clampInitiative(250)).toBe(100);
    expect(clampInitiative(-250)).toBe(-100);
    expect(clampInitiative(12.9)).toBe(12);
    expect(clampInitiative(-3.7)).toBe(-3);
  });

  it("re-sorts the order when a value changes, and clears a value without losing the entry", () => {
    const tracker = trackerOf([creature("a", 20), creature("b", 10), creature("c", 5)]);

    expect(ids(setParticipantInitiative(tracker, "c", 30))).toEqual(["c", "a", "b"]);
    expect(ids(setParticipantInitiative(tracker, "a", null))).toEqual(["b", "c", "a"]);
  });

  it("sets a value on a waiting party member without touching the order", () => {
    const tracker = trackerOf([creature("a", 10)], { partyMembers: [member("m", null)] });
    const next = setParticipantInitiative(tracker, "m", 14);

    expect(next.partyMembers[0]).toMatchObject({ initiative: 14 });
    expect(ids(next)).toEqual(["a"]);
  });

  it("moves waiting creatures into the order, unrolled, at the end", () => {
    const tracker = trackerOf([member("m", 9)], { creatures: [creature("x", null), creature("y", null)] });
    const next = addAllCreaturesToInitiative(tracker);

    expect(ids(next)).toEqual(["m", "x", "y"]);
    expect(next.creatures).toEqual([]);
    expect(addAllCreaturesToInitiative(next)).toBe(next);
  });
});

describe("packs", () => {
  it("groups creatures at the first one's place with the first one's initiative", () => {
    const tracker = trackerOf([creature("a", 18), member("m", 15), creature("b", 12), creature("c", 3)]);
    const next = groupParticipants(tracker, ["b", "c"]);

    expect(ids(next)).toEqual(["a", "m", "b", "c"]);
    expect(groupOf(next, "b")).toBeTruthy();
    expect(groupOf(next, "b")).toBe(groupOf(next, "c"));
    expect(next.initiativeOrder.map((entry) => entry.initiative)).toEqual([18, 15, 12, 12]);
  });

  it("needs two creatures and never packs a party member", () => {
    const tracker = trackerOf([creature("a", 10), member("m", 9)]);

    expect(groupParticipants(tracker, ["a"])).toBe(tracker);
    expect(groupParticipants(tracker, ["a", "m"])).toBe(tracker);
  });

  it("takes a whole existing pack along when part of it is grouped again", () => {
    const first = groupParticipants(trackerOf([creature("a", 10), creature("b", 9), creature("c", 8)]), ["a", "b"]);
    const next = groupParticipants(first, ["b", "c"]);

    expect(new Set(next.initiativeOrder.map((entry) => entry.groupId)).size).toBe(1);
    expect(next.initiativeOrder.every((entry) => entry.groupId)).toBe(true);
  });

  it("dissolves a pack that is left with one creature", () => {
    const packed = groupParticipants(trackerOf([creature("a", 10), creature("b", 10), creature("c", 10)]), ["a", "b", "c"]);

    expect(groupOf(leaveGroup(packed, "a"), "b")).toBeTruthy();
    const alone = leaveGroup(leaveGroup(packed, "a"), "b");
    expect(alone.initiativeOrder.every((entry) => entry.groupId === null)).toBe(true);
    expect(ungroupParticipants(packed, ["a", "b", "c"]).initiativeOrder.every((entry) => !entry.groupId)).toBe(true);
  });

  it("clears group ids with no neighbour and ids on anything that is not a creature", () => {
    const order = normalizeInitiativeGroups([
      creature("a", 10, { groupId: "g" }),
      creature("b", 9, { groupId: "other" }),
      creature("c", 8, { groupId: "g" }),
      member("m", 5)
    ]);

    expect(order.map((entry) => entry.groupId ?? null)).toEqual([null, null, null, null]);
  });

  it("packs each kind of creature once with 'group same type'", () => {
    const tracker = trackerOf([
      creature("g1", 10),
      creature("o1", 9, { creature: { name: "Orc", inheritedCreatureEntry: { key: "orc" } } }),
      creature("g2", 8),
      creature("g3", 7)
    ]);

    expect(countGroupableTypes(tracker)).toBe(1);
    const next = groupSameType(tracker);

    expect(groupOf(next, "g1")).toBeTruthy();
    expect(groupOf(next, "g1")).toBe(groupOf(next, "g2"));
    expect(groupOf(next, "g1")).toBe(groupOf(next, "g3"));
    expect(groupOf(next, "o1")).toBeNull();
    expect(countGroupableTypes(next)).toBe(0);
  });

  it("numbers pack members as one turn slot and marks the whole pack active", () => {
    const order = [
      creature("a", 15, { groupId: "p" }),
      creature("b", 15, { groupId: "p" }),
      member("m", 12),
      creature("c", 5, { groupId: "q" }),
      creature("d", 5, { groupId: "q" })
    ];
    const info = getInitiativeSlotInfo(order, "b");

    expect([...info.values()].map((slot) => slot.slotNumber)).toEqual([1, 1, 2, 3, 3]);
    expect(info.get("a")).toMatchObject({ groupPosition: "first", isActive: true });
    expect(info.get("b")).toMatchObject({ groupPosition: "last", isActive: true });
    expect(info.get("m")).toMatchObject({ groupPosition: "single", isActive: false });
    expect(info.get("c")?.isActive).toBe(false);
    expect([...getInitiativeSlotInfo(order, null).values()].some((slot) => slot.isActive)).toBe(false);
  });
});

describe("re-roll requests", () => {
  const tracker = trackerOf([member("a", 18), member("b", 10, 22), creature("x", 5)]);

  it("approving applies the waiting value, re-sorts and clears the request", () => {
    const next = resolveInitiativeRequest(tracker, "b", true);

    expect(ids(next)).toEqual(["b", "a", "x"]);
    expect(next.initiativeOrder[0]).toMatchObject({ initiative: 22, pendingInitiative: null });
  });

  it("denying keeps the old value and clears the request", () => {
    const next = resolveInitiativeRequest(tracker, "b", false);

    expect(ids(next)).toEqual(["a", "b", "x"]);
    expect(next.initiativeOrder[1]).toMatchObject({ initiative: 10, pendingInitiative: null });
  });

  it("does nothing for a participant with no waiting request", () => {
    const next = resolveInitiativeRequest(tracker, "a", true);

    expect(next.initiativeOrder[0]).toMatchObject({ initiative: 18, pendingInitiative: null });
    expect(ids(next)).toEqual(["a", "b", "x"]);
  });
});
