import { describe, expect, it } from "vitest";
import {
  applyTurnAction,
  applyUndo,
  type LiveEncounterTurnState
} from "../src/services/liveEncounterTurnLogic";

const ref = (id: string, initiative: number | null = null) =>
  ({ participantId: id, kind: "creature", creatureId: id, initiative }) as const;
const order = [ref("a", 20), ref("b", 15), ref("c", 10)];
const state = (activeParticipantId: string | null, roundNumber = 1): LiveEncounterTurnState => ({
  activeParticipantId,
  initiativeOrder: [...order],
  roundNumber
});
const ids = (value: LiveEncounterTurnState) =>
  value.initiativeOrder.map((entry) => entry.participantId);

describe("live encounter turn logic", () => {
  it("starts at the top, advances, and bumps the round when the order wraps", () => {
    expect(applyTurnAction(state(null), "next").state).toMatchObject({
      activeParticipantId: "a",
      roundNumber: 1
    });
    expect(applyTurnAction(state("a"), "next").state.activeParticipantId).toBe("b");
    expect(applyTurnAction(state("c"), "next").state).toMatchObject({
      activeParticipantId: "a",
      roundNumber: 2
    });
  });

  it("skips the next participant and counts the wrap", () => {
    expect(applyTurnAction(state("a"), "skip").state.activeParticipantId).toBe("c");
    expect(applyTurnAction(state("b"), "skip").state).toMatchObject({
      activeParticipantId: "a",
      roundNumber: 2
    });
  });

  it("goes back a turn, drops a round across the start, and refuses to go before round 1", () => {
    expect(applyTurnAction(state("b"), "previous").state.activeParticipantId).toBe("a");
    expect(applyTurnAction(state("a", 3), "previous").state).toMatchObject({
      activeParticipantId: "c",
      roundNumber: 2
    });
    expect(() => applyTurnAction(state("a", 1), "previous")).toThrow(/first turn/);
  });

  it("delays the active participant behind a later one, takes that value, and can be undone", () => {
    const result = applyTurnAction(state("a"), "delay", { afterParticipantId: "b" });

    expect(ids(result.state)).toEqual(["b", "a", "c"]);
    expect(result.state.activeParticipantId).toBe("b");
    expect(result.state.initiativeOrder[1]?.initiative).toBe(15);
    expect(() => applyTurnAction(state("b"), "delay", { afterParticipantId: "a" })).toThrow(
      /later participant/
    );

    const restored = applyUndo(result.state, result.undo);

    expect(ids(restored)).toEqual(["a", "b", "c"]);
    expect(restored.activeParticipantId).toBe("a");
    expect(restored.initiativeOrder[0]?.initiative).toBe(20);
  });

  it("rejects turn actions on an empty order", () => {
    expect(() => applyTurnAction({ ...state(null), initiativeOrder: [] }, "next")).toThrow(
      /Add participants/
    );
  });
});

describe("live encounter turn logic with packs", () => {
  const member = (id: string, initiative: number, groupId: string | null = null) =>
    ({ participantId: id, kind: "creature", creatureId: id, initiative, groupId }) as const;
  // Two goblins share one turn, a player acts alone, three wolves share another turn, then a rogue.
  const packOrder = [
    member("g1", 20, "goblins"),
    member("g2", 20, "goblins"),
    member("pc", 15),
    member("w1", 10, "wolves"),
    member("w2", 10, "wolves"),
    member("w3", 10, "wolves"),
    member("rogue", 5)
  ];
  const packState = (active: string | null, roundNumber = 1, list = packOrder): LiveEncounterTurnState => ({
    activeParticipantId: active,
    initiativeOrder: [...list],
    roundNumber
  });
  const active = (result: { state: LiveEncounterTurnState }) => result.state.activeParticipantId;

  it("moves past the whole pack with next, whichever member is active", () => {
    expect(active(applyTurnAction(packState("g1"), "next"))).toBe("pc");
    expect(active(applyTurnAction(packState("g2"), "next"))).toBe("pc");
    expect(active(applyTurnAction(packState("w2"), "next"))).toBe("rogue");
    expect(active(applyTurnAction(packState("pc"), "next"))).toBe("w1");
  });

  it("wraps into the next round when the last slot is a pack", () => {
    const endsWithPack = packOrder.slice(0, 5);
    const result = applyTurnAction(packState("w1", 4, endsWithPack), "next");

    expect(result.state).toMatchObject({ activeParticipantId: "g1", roundNumber: 5 });
  });

  it("skips one whole slot, and just starts combat when nobody is up", () => {
    expect(active(applyTurnAction(packState("g1"), "skip"))).toBe("w1");
    expect(active(applyTurnAction(packState("pc"), "skip"))).toBe("rogue");
    expect(active(applyTurnAction(packState(null), "skip"))).toBe("g1");
  });

  it("does not skip itself when the pack is the only slot", () => {
    const only = [member("g1", 20, "goblins"), member("g2", 20, "goblins")];
    const result = applyTurnAction(packState("g1", 1, only), "skip");

    expect(result.state).toMatchObject({ activeParticipantId: "g1", roundNumber: 2 });
  });

  it("goes back to the first member of the previous pack", () => {
    expect(active(applyTurnAction(packState("pc"), "previous"))).toBe("g1");
    expect(active(applyTurnAction(packState("rogue"), "previous"))).toBe("w1");
    expect(active(applyTurnAction(packState("w3"), "previous"))).toBe("pc");
  });

  it("steps back across the start into the previous round's last slot", () => {
    const result = applyTurnAction(packState("g2", 3), "previous");

    expect(result.state).toMatchObject({ activeParticipantId: "rogue", roundNumber: 2 });
    expect(() => applyTurnAction(packState("g2", 1), "previous")).toThrow(/first turn of the first round/);
  });

  it("delays a whole pack behind a later participant, which then acts first", () => {
    const result = applyTurnAction(packState("g1"), "delay", { afterParticipantId: "pc" });

    expect(ids(result.state)).toEqual(["pc", "g1", "g2", "w1", "w2", "w3", "rogue"]);
    expect(result.state.activeParticipantId).toBe("pc");
    expect(result.state.initiativeOrder.slice(1, 3).map((entry) => entry.initiative)).toEqual([15, 15]);
  });

  it("delays behind the end of a pack, never into the middle of it", () => {
    const result = applyTurnAction(packState("pc"), "delay", { afterParticipantId: "w1" });

    expect(ids(result.state)).toEqual(["g1", "g2", "w1", "w2", "w3", "pc", "rogue"]);
    expect(result.state.activeParticipantId).toBe("w1");
  });

  it("refuses to delay behind itself, its own pack, an earlier slot or someone who is not there", () => {
    for (const after of ["g1", "g2", undefined, "nobody"]) {
      expect(() => applyTurnAction(packState("g1"), "delay", { afterParticipantId: after })).toThrow(
        /later participant/
      );
    }
    expect(() => applyTurnAction(packState("w2"), "delay", { afterParticipantId: "pc" })).toThrow(
      /later participant/
    );
  });

  it("refuses delay and previous before anyone is up", () => {
    expect(() => applyTurnAction(packState(null), "delay", { afterParticipantId: "pc" })).toThrow(
      /Start the turn order/
    );
    expect(() => applyTurnAction(packState(null), "previous")).toThrow(/Start the turn order/);
  });

  it("undoes a delay of a pack: order, values and the active turn come back", () => {
    const before = packState("g1");
    const delayed = applyTurnAction(before, "delay", { afterParticipantId: "pc" });
    const restored = applyUndo(delayed.state, delayed.undo);

    expect(ids(restored)).toEqual(ids(before));
    expect(restored.initiativeOrder.map((entry) => entry.initiative)).toEqual(
      before.initiativeOrder.map((entry) => entry.initiative)
    );
    expect(restored.activeParticipantId).toBe("g1");
    expect(restored.roundNumber).toBe(1);
  });

  it("undoes a round change from next", () => {
    const wrapped = applyTurnAction(packState("rogue", 2), "next");

    expect(wrapped.state).toMatchObject({ activeParticipantId: "g1", roundNumber: 3 });
    expect(applyUndo(wrapped.state, wrapped.undo)).toMatchObject({
      activeParticipantId: "rogue",
      roundNumber: 2
    });
  });
});
