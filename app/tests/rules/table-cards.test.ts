import { describe, expect, it } from "vitest";
import type { CampaignLiveEncounterTrackerRecord } from "../../src/api/campaigns";
import {
  getHitPointTone,
  getPackTitle,
  toTableCards,
  toTurnSlots,
  type TableCard
} from "../../src/pages/TablePage/tableCards";

const trackerOf = (initiativeOrder: unknown[], activeParticipantId: string | null) =>
  ({ activeParticipantId, initiativeOrder }) as unknown as CampaignLiveEncounterTrackerRecord;

const member = (extra: Record<string, unknown> = {}) => ({
  participantId: "m1",
  kind: "party-member",
  characterId: "c1",
  initiative: 14,
  avatar: { imageUrl: "https://img.example.com/ana.png" },
  summary: { name: "Ana", species: "Elf", className: "Wizard" },
  statBlock: {
    name: "Anariel",
    armorClass: 15,
    passivePerception: 13,
    currentHitPoints: 12,
    hitPoints: 20,
    temporaryHitPoints: 3,
    magicTemporaryHitPoints: 2,
    resistances: ["Fire"],
    immunities: ["Poison"],
    conditionImmunities: ["Charmed"],
    vulnerabilities: ["Cold"]
  },
  ...extra
});

const goblin = (id: string, extra: Record<string, unknown> = {}, entry: Record<string, unknown> = {}) => ({
  participantId: id,
  kind: "creature",
  initiative: 10,
  groupId: null,
  creature: {
    id,
    name: "Goblin",
    type: "humanoid",
    currentHitPoints: 7,
    maxHitPoints: 7,
    temporaryHitPoints: 0,
    vitalityStatusLabel: "Healthy",
    inheritedCreatureEntry: { key: "goblin", armor_class: 15, passive_perception: 9, ...entry },
    ...extra
  }
});

describe("table cards for a party member", () => {
  it("shows the sheet's numbers, adds both kinds of temporary hit points and joins species and class", () => {
    const [card] = toTableCards(trackerOf([member()], "m1"));

    expect(card).toMatchObject({
      name: "Anariel",
      subtitle: "Elf Wizard",
      isAlly: true,
      isActive: true,
      order: 1,
      initiative: 14,
      ac: 15,
      passivePerception: 13,
      currentHitPoints: 12,
      maxHitPoints: 20,
      temporaryHitPoints: 5,
      imageUrl: "https://img.example.com/ana.png",
      resistances: ["Fire"],
      immunities: ["Poison"],
      conditionImmunities: ["Charmed"],
      vulnerabilities: ["Cold"],
      vitalityLabel: null
    });
  });

  it("falls back to the summary name and empty values when the sheet has no stat block", () => {
    const [card] = toTableCards(trackerOf([member({ statBlock: undefined, avatar: null })], null));

    expect(card).toMatchObject({
      name: "Ana",
      ac: null,
      currentHitPoints: null,
      maxHitPoints: null,
      temporaryHitPoints: 0,
      imageUrl: null,
      resistances: [],
      isActive: false
    });
  });
});

describe("table cards for a companion", () => {
  it("shows the companion's hit points and who it belongs to, with no armor class", () => {
    const [card] = toTableCards(
      trackerOf(
        [
          {
            participantId: "k1",
            kind: "party-companion",
            summary: { name: "Ana" },
            companion: { name: "Wolf", currentHitPoints: 9, maxHitPoints: 11, temporaryHitPoints: 4 }
          }
        ],
        null
      )
    );

    expect(card).toMatchObject({
      name: "Wolf",
      subtitle: "Ana's companion",
      isAlly: true,
      ac: null,
      initiative: null,
      currentHitPoints: 9,
      maxHitPoints: 11,
      temporaryHitPoints: 4
    });
  });
});

describe("table cards for a creature", () => {
  it("never invents numbers the server did not send", () => {
    const hidden = goblin("g1", {
      currentHitPoints: undefined,
      maxHitPoints: undefined,
      inheritedCreatureEntry: undefined
    });
    const [card] = toTableCards(trackerOf([hidden], null));

    expect(card).toMatchObject({
      isAlly: false,
      ac: null,
      passivePerception: null,
      currentHitPoints: null,
      maxHitPoints: null,
      vitalityLabel: "Healthy",
      resistances: [],
      vulnerabilities: []
    });
  });

  it("splits defense text, or reads names from references when no text is sent", () => {
    const [card] = toTableCards(
      trackerOf(
        [
          goblin("g1", {}, {
            resistances_and_immunities: {
              damage_resistances_display: "Fire; Cold, Acid",
              damage_vulnerabilities: [{ name: "Radiant" }, { name: "  " }, { nope: true }],
              damage_immunities_display: null,
              damage_immunities: [{ name: "Poison" }],
              condition_immunities_display: "Charmed",
              condition_immunities: []
            }
          })
        ],
        null
      )
    );

    expect(card?.resistances).toEqual(["Fire", "Cold", "Acid"]);
    expect(card?.vulnerabilities).toEqual(["Radiant"]);
    expect(card?.immunities).toEqual(["Poison"]);
    expect(card?.conditionImmunities).toEqual(["Charmed"]);
  });

  it("prefers the picture the GM attached over the monster illustration", () => {
    const withBoth = goblin("g1", { imageUrl: " https://gm.example.com/g.png " }, { illustration: { file_url: "https://wiki.example.com/g.png" } });
    const onlyIllustration = goblin("g2", {}, { illustration: { file_url: "https://wiki.example.com/g.png" } });
    const none = goblin("g3");
    const [first, second, third] = toTableCards(trackerOf([withBoth, onlyIllustration, none], null));

    expect(first?.imageUrl).toBe("https://gm.example.com/g.png");
    expect(second?.imageUrl).toBe("https://wiki.example.com/g.png");
    expect(third?.imageUrl).toBeNull();
  });
});

describe("turn order on the table", () => {
  const order = [
    goblin("a", {}, {}),
    goblin("b", {}, {}),
    member(),
    goblin("c", {}, {})
  ].map((entry, index) => (index < 2 ? { ...entry, groupId: "pack" } : entry));

  it("numbers a pack as one turn and marks every member active with it", () => {
    const cards = toTableCards(trackerOf(order, "b"));

    expect(cards.map((card) => card.order)).toEqual([1, 1, 2, 3]);
    expect(cards.map((card) => card.isActive)).toEqual([true, true, false, false]);
    expect(cards.map((card) => card.packPosition)).toEqual(["first", "last", "single", "single"]);
  });

  it("draws a pack as one box and keeps loose combatants on their own", () => {
    const slots = toTurnSlots(toTableCards(trackerOf(order, null)));

    expect(slots.map((slot) => slot.type)).toEqual(["pack", "single", "single"]);
    expect(slots[0]).toMatchObject({ type: "pack" });
    expect((slots[0] as { cards: TableCard[] }).cards).toHaveLength(2);
  });

  it("titles a pack by name when the members match and by size when they differ", () => {
    const cards = toTableCards(trackerOf(order, null));

    expect(getPackTitle(cards.slice(0, 2))).toBe("Goblin pack");
    expect(getPackTitle([cards[0]!, cards[2]!])).toBe("Pack of 2");
  });
});

describe("hit point tone", () => {
  it("is healthy above half, hurt above a quarter and critical at a quarter or below", () => {
    expect(getHitPointTone(11, 20)).toBe("healthy");
    expect(getHitPointTone(10, 20)).toBe("hurt");
    expect(getHitPointTone(6, 20)).toBe("hurt");
    expect(getHitPointTone(5, 20)).toBe("critical");
    expect(getHitPointTone(0, 20)).toBe("critical");
    expect(getHitPointTone(5, 0)).toBe("critical");
  });
});
