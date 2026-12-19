import type { SpellDescriptionEntry } from "../../codex/entries";

export type PatchNote = {
  version: `v${number}.${number}.${number}`;
  title: string;
  date: string;
  image?: string;
  description: SpellDescriptionEntry[];
};

export const patchNotes: PatchNote[] = [
  {
    version: "v1.3.0",
    title: "The Golden Age",
    date: "2026-12-19",
    description: [
      "Arcane Ledger has a new look, with a redesigned logo, updated app icons, and gold accents on the homepage and navigation bar.",
      "<strong>Overview</strong>",
      {
        type: "list",
        style: "bullet",
        items: [
          "Google SSO lets you sign in or register with a verified Gmail address.",
          "The navigation bar now hides as you scroll down and returns as you scroll up.",
          "Added a homepage carousel for news and patch notes.",
          "Added 10 Arcana Unleashed backgrounds to character creation.",
          "Fixed minimum weapon damage rolls and corrected how Dexterity affects Armor Class in medium and heavy armor."
        ]
      },
      "Exciting developments are on the way and the team cannot wait to share more Arcane Ledger features that are coming soon!"
    ]
  },
  {
    version: "v1.2.0",
    title: "Arcana Unleashed",
    date: "2026-10-22",
    description: [
      "This is the first major expansion to Arcane Ledger, bringing a lot of playable adaptation from Arcana Unleashed and more.",
      "<strong>Overview</strong>",
      {
        type: "list",
        style: "bullet",
        items: [
          "15 new subclasses added!",
          "New backgrounds, feats, and spells, with gameplay implementation for some arriving in a future update.",
          'Resource tags (like "Charges") in drawer headers are now interactive, so you can manage resources directly. Previously, resetting a single charge required a Rest action with every other refill disabled.',
          "General stats, such as AC and Speed, can now be overwritten directly.",
          "Improved clarity and readability across many areas of Arcane Ledger, including more spacious text and corrected formatting in spell descriptions."
        ]
      }
    ]
  },
  {
    version: "v1.1.0",
    title: "Multiclass expansion",
    date: "2026-09-25",
    description: [
      {
        type: "list",
        style: "bullet",
        items: [
          "Added proper multiclassing support.",
          "You can now HARD SET ability scores with the Target/Effect system. Values have also increased from 0–10 to 0–30.",
          "Added a new shortcut to reach the spellcasting section faster on mobile devices.",
          "Various bug fixes, from incorrect spell descriptions to Firefox misbehaving with the UI."
        ]
      }
    ]
  },
  {
    version: "v1.0.1",
    title: "The Adventure Begins",
    date: "2026-07-14",
    description: [
      "Welcome to the first Arcane Ledger patch notes. This release brings together the tools adventurers and GMs need to build characters, explore the available material, and run campaigns.",
      "<strong>Overview</strong>",
      {
        type: "list",
        style: "bullet",
        items: [
          "13 classes (including Artificer), each with 4–5 subclasses",
          "More than 2,700 items and 3,200 monsters",
          "About 600 spells (with the ability to add custom ones if needed)",
          "A broad collection of 37 backgrounds, 20 species, and 100+ feats"
        ]
      },
      "<strong>Built for Player and Game Master</strong>",
      {
        type: "list",
        style: "bullet",
        items: [
          "Character creation and full character sheets support",
          "A searchable compendium for quickly finding game content",
          "Campaign management, Initiative Tracker and other GM tools",
          "User accounts with character syncing across devices",
          "Custom content, combat tools, companions, dice rolling, and much more"
        ]
      },
      "This is only a small overview of what Arcane Ledger already supports and the ledger will keep growing."
    ]
  }
];

export const latestPatchNote = patchNotes[0]!;
