import { describe, expect, it } from "vitest";
import type { PlayerVisibilitySettingsRecord } from "../src/models/Campaign";
import {
  createPlayerVisibleLiveEncounterCreature,
  resolveLiveEncounterCreaturePlayerVisibilitySettings,
  type LiveEncounterCreatureWithEffectiveVisibility
} from "../src/services/liveEncounterPlayerVisibility";

const hidden: PlayerVisibilitySettingsRecord = {
  showVitalityStatus: false,
  showHpBar: false,
  showDeathSaves: false,
  showMonsterType: false,
  showBaseStatBlockDescription: false,
  showDmDescription: false,
  showArmorClass: false,
  showChallengeRating: false,
  showAbilityScoresAndSavingThrows: false,
  showResistancesAndImmunities: false,
  showSkills: false,
  showSenses: false,
  showLanguages: false,
  showActionsAndReactions: false
};

const entry = () => ({
  key: "goblin-boss",
  name: "Goblin Boss",
  type: "humanoid",
  armor_class: 17,
  challenge_rating: "1",
  desc: "A cruel leader.",
  skill_bonuses: { stealth: 6 },
  darkvision_range: 60,
  passive_perception: 9,
  languages: "Common, Goblin",
  actions: [{ name: "Scimitar" }],
  traits: [{ name: "Nimble Escape" }],
  gm_only_note: "Never show this.",
  illustration: { file_url: "https://wiki.example.com/boss.png" },
  resistances_and_immunities: {
    damage_resistances_display: "Fire, Cold",
    damage_resistances: [{ name: "Fire" }, { name: "Cold" }],
    damage_immunities_display: "Poison",
    damage_immunities: [{ name: "Poison" }],
    damage_vulnerabilities_display: "Radiant",
    damage_vulnerabilities: [{ name: "Radiant" }],
    condition_immunities_display: "Charmed, Frightened",
    condition_immunities: [{ name: "Charmed" }, { name: "Frightened" }]
  }
});

function creature(
  settings: Partial<PlayerVisibilitySettingsRecord> & { revealedDefenses?: string[] },
  extra: Record<string, unknown> = {}
) {
  return {
    id: "c1",
    name: "Goblin Boss 1",
    type: "humanoid",
    description: "Secret plan: flee at half health.",
    maxHitPoints: 21,
    currentHitPoints: 5,
    temporaryHitPoints: 2,
    duration: {},
    inheritedCreatureEntry: entry(),
    effectivePlayerVisibilitySettings: { ...hidden, ...settings },
    ...extra
  } as unknown as LiveEncounterCreatureWithEffectiveVisibility;
}

const defensesOf = (visible: ReturnType<typeof createPlayerVisibleLiveEncounterCreature>) =>
  (visible.inheritedCreatureEntry as { resistances_and_immunities?: Record<string, unknown> } | undefined)
    ?.resistances_and_immunities;

describe("what players see of a creature", () => {
  it("shows only the name when the GM allows nothing", () => {
    const visible = createPlayerVisibleLiveEncounterCreature(creature({}));

    expect(visible).toMatchObject({ id: "c1", name: "Goblin Boss 1" });
    for (const secret of ["currentHitPoints", "maxHitPoints", "temporaryHitPoints", "deathSaves", "vitalityStatusLabel", "type", "description"]) {
      expect(visible).not.toHaveProperty(secret);
    }
  });

  it("hides the monster's real identity until its type is shown", () => {
    const masked = createPlayerVisibleLiveEncounterCreature(creature({}));
    const entryOf = masked.inheritedCreatureEntry as Record<string, unknown>;

    expect(entryOf).toMatchObject({ key: "hidden-monster", name: "Hidden Monster" });
    expect(masked.statBlockNameHidden).toBe(true);
    expect(JSON.stringify(masked.inheritedCreatureEntry)).not.toMatch(/goblin-boss|Goblin Boss|humanoid/);

    const named = createPlayerVisibleLiveEncounterCreature(creature({ showMonsterType: true }));

    expect(named.inheritedCreatureEntry).toMatchObject({ key: "goblin-boss", name: "Goblin Boss", type: "humanoid" });
    expect(named.statBlockNameHidden).toBe(false);
    expect(named.type).toBe("humanoid");
  });

  it("gives hit point numbers only with the bar switched on", () => {
    expect(createPlayerVisibleLiveEncounterCreature(creature({ showHpBar: true }))).toMatchObject({
      currentHitPoints: 5,
      maxHitPoints: 21,
      temporaryHitPoints: 2
    });
    expect(createPlayerVisibleLiveEncounterCreature(creature({ showVitalityStatus: true }))).not.toHaveProperty("currentHitPoints");
  });

  it("describes health in words with the vitality switch, without numbers", () => {
    const visible = createPlayerVisibleLiveEncounterCreature(creature({ showVitalityStatus: true }));

    expect(typeof visible.vitalityStatusLabel).toBe("string");
    expect(JSON.stringify(visible)).not.toMatch(/"(current|max)HitPoints"/);
    expect(
      createPlayerVisibleLiveEncounterCreature(creature({ showVitalityStatus: true }, { currentHitPoints: 21 })).vitalityStatusLabel
    ).not.toBe(visible.vitalityStatusLabel);
  });

  it("keeps the GM's own notes private unless the description is shown", () => {
    expect(createPlayerVisibleLiveEncounterCreature(creature({}))).not.toHaveProperty("description");
    expect(createPlayerVisibleLiveEncounterCreature(creature({ showDmDescription: true })).description).toBe(
      "Secret plan: flee at half health."
    );
    expect(createPlayerVisibleLiveEncounterCreature(creature({ showDmDescription: true }, { description: "" }))).not.toHaveProperty("description");
  });

  it("copies each stat block section only when its own switch is on", () => {
    const none = createPlayerVisibleLiveEncounterCreature(creature({})).inheritedCreatureEntry as Record<string, unknown>;

    for (const key of ["armor_class", "challenge_rating", "desc", "skill_bonuses", "darkvision_range", "passive_perception", "languages", "actions", "traits", "resistances_and_immunities"]) {
      expect(none).not.toHaveProperty(key);
    }

    const pick = (flag: keyof PlayerVisibilitySettingsRecord) =>
      createPlayerVisibleLiveEncounterCreature(creature({ [flag]: true })).inheritedCreatureEntry as Record<string, unknown>;

    expect(pick("showArmorClass")).toMatchObject({ armor_class: 17 });
    expect(pick("showChallengeRating")).toMatchObject({ challenge_rating: "1" });
    expect(pick("showBaseStatBlockDescription")).toMatchObject({ desc: "A cruel leader." });
    expect(pick("showSkills")).toHaveProperty("skill_bonuses");
    expect(pick("showSenses")).toMatchObject({ darkvision_range: 60, passive_perception: 9 });
    expect(pick("showLanguages")).toHaveProperty("languages");
    expect(pick("showActionsAndReactions")).toHaveProperty("actions");
    expect(pick("showActionsAndReactions")).toHaveProperty("traits");
    expect(pick("showArmorClass")).not.toHaveProperty("challenge_rating");
  });

  it("never copies a field it does not know, even with every switch on", () => {
    const everything = Object.fromEntries(Object.keys(hidden).map((flag) => [flag, true])) as Partial<PlayerVisibilitySettingsRecord>;
    const visible = createPlayerVisibleLiveEncounterCreature(creature(everything, { type: "humanoid" }));

    expect(JSON.stringify(visible)).not.toContain("Never show this.");
    expect(visible.inheritedCreatureEntry).not.toHaveProperty("gm_only_note");
  });

  it("shows the picture the GM attached to a creature, and nothing when there is none", () => {
    expect(createPlayerVisibleLiveEncounterCreature(creature({}, { imageUrl: "https://gm.example.com/boss.png" })).imageUrl).toBe(
      "https://gm.example.com/boss.png"
    );
    expect(createPlayerVisibleLiveEncounterCreature(creature({}))).not.toHaveProperty("imageUrl");
  });

  it("does not change the GM's creature while building the player's copy", () => {
    const source = creature({ showResistancesAndImmunities: true, revealedDefenses: ["damageResistances:fire"] });
    const before = JSON.stringify(source);

    createPlayerVisibleLiveEncounterCreature(source);

    expect(JSON.stringify(source)).toBe(before);
  });
});

describe("revealing resistances and immunities one entry at a time", () => {
  const withReveal = (revealedDefenses?: string[]) =>
    defensesOf(createPlayerVisibleLiveEncounterCreature(creature({ showResistancesAndImmunities: true, revealedDefenses })));

  it("shows everything when the GM never picked entries", () => {
    expect(withReveal(undefined)).toMatchObject({
      damage_resistances_display: "Fire, Cold",
      damage_immunities_display: "Poison",
      damage_vulnerabilities_display: "Radiant",
      condition_immunities_display: "Charmed, Frightened"
    });
  });

  it("keeps only the picked entries, in the text and in the reference lists", () => {
    const defenses = withReveal(["damageResistances:fire", "conditionImmunities:frightened"]);

    expect(defenses).toMatchObject({
      damage_resistances_display: "Fire",
      damage_resistances: [{ name: "Fire" }],
      condition_immunities_display: "Frightened",
      condition_immunities: [{ name: "Frightened" }],
      damage_immunities_display: null,
      damage_immunities: [],
      damage_vulnerabilities_display: null,
      damage_vulnerabilities: []
    });
  });

  it("hides everything when the list is empty, and ignores ids for another category", () => {
    expect(JSON.stringify(withReveal([]))).not.toMatch(/Fire|Cold|Poison|Radiant|Charmed|Frightened/);
    expect(JSON.stringify(withReveal(["damageImmunities:fire"]))).not.toContain("Fire");
  });

  it("matches entries regardless of capital letters or spacing", () => {
    const defenses = withReveal(["damageVulnerabilities:radiant"]);

    expect(defenses).toMatchObject({ damage_vulnerabilities_display: "Radiant" });
  });

  it("shows nothing at all while the resistances switch is off, even for picked entries", () => {
    const visible = createPlayerVisibleLiveEncounterCreature(
      creature({ showArmorClass: true, revealedDefenses: ["damageResistances:fire"] })
    );

    expect(defensesOf(visible)).toBeUndefined();
  });
});

describe("which visibility settings apply", () => {
  const campaign = { ...hidden, showHpBar: true };
  const encounter = { ...hidden, showArmorClass: true };
  const own = { ...hidden, showSenses: true };

  it("prefers the creature's own settings, then the encounter's, then the campaign's", () => {
    const resolve = (creatureVisibilitySettings: unknown, encounterVisibilitySettings: unknown) =>
      resolveLiveEncounterCreaturePlayerVisibilitySettings({
        campaignVisibilitySettings: campaign,
        creatureVisibilitySettings: creatureVisibilitySettings as PlayerVisibilitySettingsRecord | null,
        encounterVisibilitySettings: encounterVisibilitySettings as PlayerVisibilitySettingsRecord | null
      });

    expect(resolve(own, encounter)).toMatchObject({ showSenses: true, showArmorClass: false, showHpBar: false });
    expect(resolve(null, encounter)).toMatchObject({ showArmorClass: true, showHpBar: false });
    expect(resolve(null, null)).toMatchObject({ showHpBar: true, showArmorClass: false });
  });

  it("ignores values that are not true or false and non-text reveal entries", () => {
    const settings = resolveLiveEncounterCreaturePlayerVisibilitySettings({
      campaignVisibilitySettings: campaign,
      creatureVisibilitySettings: {
        ...hidden,
        showHpBar: "yes",
        revealedDefenses: ["damageResistances:fire", 7, null]
      } as unknown as PlayerVisibilitySettingsRecord
    });

    expect(settings.revealedDefenses).toEqual(["damageResistances:fire"]);
    expect(typeof settings.showHpBar).toBe("boolean");
  });
});
