import type { VaultEntityType } from "../models/VaultPage.js";

export type VaultTemplate = {
  entityType: VaultEntityType;
  name: string;
  /** Markdown body for a new page of this type. */
  content: string;
  /** Default structured profile for a new page of this type. */
  profile: Record<string, unknown>;
  tags: string[];
};

const section = (...headings: string[]) => headings.map((heading) => `## ${heading}\n\n`).join("");

export const VAULT_TEMPLATES: Record<VaultEntityType, VaultTemplate> = {
  note: { entityType: "note", name: "Note", content: "", profile: {}, tags: [] },
  npc: {
    entityType: "npc",
    name: "NPC",
    content: section("Overview", "Role in the story", "Relationships", "Hooks"),
    profile: {
      race: "",
      occupation: "",
      personality: "",
      appearance: "",
      voice: "",
      motivations: "",
      secrets: "",
      status: "alive",
      customFields: []
    },
    tags: ["npc"]
  },
  location: {
    entityType: "location",
    name: "Location",
    content: section("Description", "Points of interest", "Inhabitants", "Secrets"),
    profile: {},
    tags: ["location"]
  },
  faction: {
    entityType: "faction",
    name: "Faction",
    content: section("Goals", "Leadership", "Members", "Resources", "Secrets"),
    profile: {},
    tags: ["faction"]
  },
  quest: {
    entityType: "quest",
    name: "Quest",
    content: section("Hook", "Objectives", "Complications", "Rewards", "Status"),
    profile: { status: "open" },
    tags: ["quest"]
  },
  session: {
    entityType: "session",
    name: "Session",
    content: section("Recap", "Strong start", "Scenes", "Secrets and clues", "Loose ends"),
    profile: {},
    tags: ["session"]
  },
  encounter: {
    entityType: "encounter",
    name: "Encounter",
    content: section("Setup", "Creatures", "Terrain", "Tactics", "Rewards"),
    profile: {},
    tags: ["encounter"]
  },
  item: {
    entityType: "item",
    name: "Item",
    content: section("Description", "Properties", "History"),
    profile: {},
    tags: ["item"]
  },
  deity: {
    entityType: "deity",
    name: "Deity",
    content: section("Domains", "Teachings", "Worshippers", "Rivals"),
    profile: {},
    tags: ["deity"]
  },
  lore: {
    entityType: "lore",
    name: "Lore",
    content: section("Summary", "What is commonly believed", "The truth"),
    profile: {},
    tags: ["lore"]
  },
  pc: {
    entityType: "pc",
    name: "Player character",
    content: section("Background", "Goals", "Connections", "Open threads"),
    profile: {},
    tags: ["pc"]
  },
  daily: {
    entityType: "daily",
    name: "Daily note",
    content: section("Plans", "Notes", "To do"),
    profile: {},
    tags: ["daily"]
  },
  map: {
    entityType: "map",
    name: "Map",
    content: section("Overview", "Key locations", "Legend"),
    profile: {},
    tags: ["map"]
  }
};
