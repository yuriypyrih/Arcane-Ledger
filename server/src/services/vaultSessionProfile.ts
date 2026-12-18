import { Types } from "mongoose";
import { VaultPage } from "../models/VaultPage.js";
import { invalidInput, readBodyObject, readEnum, readInteger, readString, type VaultContext } from "./vaultValidation.js";

/** Structured profile of a `session` page: validation, and checks of the NPC page ids it references. */

export const SESSION_STATUSES = ["planned", "played"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export type SessionProfile = Partial<{
  sessionNumber: number;
  title: string;
  status: SessionStatus;
  recap: string;
  scenes: string[];
  npcsLikelyToAppear: string[];
  encounters: string[];
  secretsAndClues: string[];
  decisions: Array<{ decision: string; consequences: string }>;
  randomEvents: string[];
  debrief: { summary?: string; newDevelopments?: string[]; hookUpdates?: string[] };
}>;

const SESSION_KEYS = [
  "sessionNumber",
  "title",
  "status",
  "recap",
  "scenes",
  "npcsLikelyToAppear",
  "encounters",
  "secretsAndClues",
  "decisions",
  "randomEvents",
  "debrief"
] as const;
const DEBRIEF_KEYS = ["summary", "newDevelopments", "hookUpdates"] as const;
const LIST_MAX = 30;
const NPC_IDS_MAX = 50;
const ITEM_MAX = 1000;
const LONG_MAX = 5000;

function readList(value: unknown, field: string, max: number, itemMax: number) {
  if (!Array.isArray(value) || value.length > max) {
    throw invalidInput(`${field} must be an array of at most ${max} strings.`, "profile");
  }

  return value.map((item) => readString(item, field, { max: itemMax, min: 1 }));
}

function assertOnlyKeys(input: Record<string, unknown>, allowed: readonly string[], label: string) {
  const unknown = Object.keys(input).find((key) => !allowed.includes(key));

  if (unknown) {
    throw invalidInput(`${label}.${unknown} is not a session profile field.`, "profile");
  }
}

/** Strict shape check; unknown keys are rejected. Same-campaign checks of NPC ids need the database. */
export function normalizeSessionProfile(input: Record<string, unknown>): SessionProfile {
  assertOnlyKeys(input, SESSION_KEYS, "profile");

  const profile: SessionProfile = {};

  if (input.sessionNumber !== undefined) {
    profile.sessionNumber = readInteger(input.sessionNumber, "profile.sessionNumber", { min: 1, max: 9999 });
  }

  if (input.title !== undefined) {
    profile.title = readString(input.title, "profile.title", { max: 200 });
  }

  if (input.status !== undefined) {
    profile.status = readEnum(input.status, "profile.status", SESSION_STATUSES);
  }

  if (input.recap !== undefined) {
    profile.recap = readString(input.recap, "profile.recap", { max: LONG_MAX, trim: false });
  }

  for (const key of ["scenes", "encounters", "secretsAndClues", "randomEvents"] as const) {
    if (input[key] !== undefined) {
      profile[key] = readList(input[key], `profile.${key}`, LIST_MAX, ITEM_MAX);
    }
  }

  if (input.npcsLikelyToAppear !== undefined) {
    const ids = readList(input.npcsLikelyToAppear, "profile.npcsLikelyToAppear", NPC_IDS_MAX, 24);

    if (ids.some((id) => !/^[0-9a-f]{24}$/i.test(id))) {
      throw invalidInput("profile.npcsLikelyToAppear must contain page ids.", "profile");
    }

    profile.npcsLikelyToAppear = [...new Set(ids.map((id) => id.toLowerCase()))];
  }

  if (input.decisions !== undefined) {
    if (!Array.isArray(input.decisions) || input.decisions.length > LIST_MAX) {
      throw invalidInput(`profile.decisions must be an array of at most ${LIST_MAX} entries.`, "profile");
    }

    profile.decisions = input.decisions.map((entry) => {
      const decision = readBodyObject(entry, "profile.decisions entry");

      assertOnlyKeys(decision, ["decision", "consequences"], "profile.decisions");

      return {
        decision: readString(decision.decision, "profile.decisions.decision", { max: 500, min: 1 }),
        consequences:
          decision.consequences === undefined
            ? ""
            : readString(decision.consequences, "profile.decisions.consequences", { max: ITEM_MAX, trim: false })
      };
    });
  }

  if (input.debrief !== undefined) {
    const debrief = readBodyObject(input.debrief, "profile.debrief");

    assertOnlyKeys(debrief, DEBRIEF_KEYS, "profile.debrief");
    profile.debrief = {};

    if (debrief.summary !== undefined) {
      profile.debrief.summary = readString(debrief.summary, "profile.debrief.summary", { max: LONG_MAX, trim: false });
    }

    for (const key of ["newDevelopments", "hookUpdates"] as const) {
      if (debrief[key] !== undefined) {
        profile.debrief[key] = readList(debrief[key], `profile.debrief.${key}`, LIST_MAX, ITEM_MAX);
      }
    }
  }

  return profile;
}

async function existingPageIds(ctx: VaultContext, ids: string[]) {
  const pages = await VaultPage.find({
    campaignId: ctx.campaignId,
    _id: { $in: ids.map((id) => new Types.ObjectId(id)) }
  })
    .select({ _id: 1 })
    .lean<Array<{ _id: Types.ObjectId }>>()
    .exec();

  return new Set(pages.map((page) => page._id.toString()));
}

/** Rejects NPC ids that are not pages of this campaign, so a profile cannot point into another vault. */
export async function assertSessionProfileRefs(ctx: VaultContext, profile: Record<string, unknown>) {
  const ids = (profile as SessionProfile).npcsLikelyToAppear ?? [];

  if (ids.length === 0) {
    return;
  }

  const found = await existingPageIds(ctx, ids);
  const missing = ids.find((id) => !found.has(id));

  if (missing) {
    throw invalidInput("profile.npcsLikelyToAppear references a page that is not in this campaign.", "profile");
  }
}

/** For imports: keeps only the NPC ids that exist here and says how many were dropped. */
export async function dropForeignSessionRefs(ctx: VaultContext, profile: SessionProfile) {
  const ids = profile.npcsLikelyToAppear ?? [];

  if (ids.length === 0) {
    return { profile, dropped: 0 };
  }

  const found = await existingPageIds(ctx, ids);
  const kept = ids.filter((id) => found.has(id));

  return { profile: { ...profile, npcsLikelyToAppear: kept }, dropped: ids.length - kept.length };
}
