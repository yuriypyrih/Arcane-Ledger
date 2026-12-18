import {
  VAULT_CANON_STATUSES,
  VAULT_ENTITY_TYPES,
  type VaultCanonStatus,
  type VaultEntityType
} from "../models/VaultPage.js";
import { VAULT_RELATIONSHIP_TYPES, type VaultRelationshipType } from "../models/VaultRelationship.js";

/** Strict schema for the action plan the model must return. Pure: no database, no trust in model output. */

export const AI_PLAN_ACTIONS_MAX = 20;
export const AI_CREATE_CONTENT_MAX = 8000;
export const AI_APPEND_MAX = 4000;
const SUMMARY_MAX = 500;
const REASON_MAX = 500;
const NAME_MAX = 200;
const FOLDER_NAME_MAX = 80;
const LIST_MAX = 10;
const PROFILE_KEYS_MAX = 30;
const PLAN_TEXT_MAX = 100_000;

export type AiAction =
  | { type: "reuse_page"; title: string; reason: string }
  | {
      type: "create_page";
      entityType: VaultEntityType;
      title: string;
      aliases: string[];
      tags: string[];
      profile: Record<string, unknown> | null;
      content: string;
      canonStatus: VaultCanonStatus;
      folder: string | null;
      necessity: string;
    }
  | { type: "append_to_page"; title: string; markdown: string }
  | {
      type: "create_relationship";
      from: string;
      to: string;
      relType: VaultRelationshipType;
      label: string;
      notes: string;
    }
  | { type: "create_folder"; name: string; parent: string | null };

export type AiPlan = { summary: string; actions: AiAction[] };

export class AiPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiPlanError";
  }
}

type RawObject = Record<string, unknown>;

const isObject = (value: unknown): value is RawObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function assertKeys(value: RawObject, allowed: readonly string[], path: string) {
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));

  if (unknown !== undefined) {
    throw new AiPlanError(`${path}.${unknown} is not allowed.`);
  }
}

function readText(value: unknown, path: string, max: number, options: { min?: number; trim?: boolean } = {}) {
  if (typeof value !== "string") {
    throw new AiPlanError(`${path} must be a string.`);
  }

  const text = options.trim === false ? value : value.trim();

  if (text.length < (options.min ?? 0) || text.length > max) {
    throw new AiPlanError(`${path} must be ${options.min ?? 0}-${max} characters.`);
  }

  return text;
}

function readOptionalText(value: unknown, path: string, max: number, options: { trim?: boolean } = {}) {
  return value === undefined || value === null ? "" : readText(value, path, max, options);
}

function readTextList(value: unknown, path: string, itemMax: number) {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value) || value.length > LIST_MAX) {
    throw new AiPlanError(`${path} must be an array of at most ${LIST_MAX} strings.`);
  }

  return value.map((item, index) => readText(item, `${path}[${index}]`, itemMax, { min: 1 }));
}

function readEnumValue<T extends string>(value: unknown, path: string, allowed: readonly T[]): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new AiPlanError(`${path} must be one of: ${allowed.join(", ")}.`);
  }

  return value as T;
}

function readProfile(value: unknown, path: string) {
  if (value === undefined || value === null) {
    return null;
  }

  if (!isObject(value) || Object.keys(value).length > PROFILE_KEYS_MAX) {
    throw new AiPlanError(`${path} must be an object with at most ${PROFILE_KEYS_MAX} keys.`);
  }

  if (Object.keys(value).some((key) => ["__proto__", "constructor", "prototype"].includes(key))) {
    throw new AiPlanError(`${path} contains a forbidden key.`);
  }

  return value;
}

function parseAction(raw: unknown, index: number): AiAction {
  const path = `actions[${index}]`;

  if (!isObject(raw)) {
    throw new AiPlanError(`${path} must be an object.`);
  }

  const type = readEnumValue(raw.type, `${path}.type`, [
    "reuse_page",
    "create_page",
    "append_to_page",
    "create_relationship",
    "create_folder"
  ] as const);

  if (type === "reuse_page") {
    assertKeys(raw, ["type", "title", "reason"], path);

    return {
      type,
      title: readText(raw.title, `${path}.title`, NAME_MAX, { min: 1 }),
      reason: readOptionalText(raw.reason, `${path}.reason`, REASON_MAX)
    };
  }

  if (type === "create_page") {
    assertKeys(
      raw,
      ["type", "entityType", "title", "aliases", "tags", "profile", "content", "canonStatus", "folder", "necessity"],
      path
    );

    return {
      type,
      entityType: readEnumValue(raw.entityType, `${path}.entityType`, VAULT_ENTITY_TYPES),
      title: readText(raw.title, `${path}.title`, NAME_MAX, { min: 1 }),
      aliases: readTextList(raw.aliases, `${path}.aliases`, NAME_MAX),
      tags: readTextList(raw.tags, `${path}.tags`, 40),
      profile: readProfile(raw.profile, `${path}.profile`),
      content: readOptionalText(raw.content, `${path}.content`, AI_CREATE_CONTENT_MAX, { trim: false }),
      // The model never gets to mark its own output as canon; the applier clamps "canon" to speculation.
      canonStatus:
        raw.canonStatus === undefined || raw.canonStatus === null
          ? "speculation"
          : readEnumValue(raw.canonStatus, `${path}.canonStatus`, VAULT_CANON_STATUSES),
      folder:
        raw.folder === undefined || raw.folder === null
          ? null
          : readText(raw.folder, `${path}.folder`, FOLDER_NAME_MAX, { min: 1 }),
      necessity: readText(raw.necessity, `${path}.necessity`, REASON_MAX, { min: 10 })
    };
  }

  if (type === "append_to_page") {
    assertKeys(raw, ["type", "title", "markdown"], path);

    return {
      type,
      title: readText(raw.title, `${path}.title`, NAME_MAX, { min: 1 }),
      markdown: readText(raw.markdown, `${path}.markdown`, AI_APPEND_MAX, { min: 1 })
    };
  }

  if (type === "create_relationship") {
    assertKeys(raw, ["type", "from", "to", "relType", "label", "notes"], path);

    const relType = readEnumValue(raw.relType, `${path}.relType`, VAULT_RELATIONSHIP_TYPES);
    const label = readOptionalText(raw.label, `${path}.label`, 100);

    if (relType === "custom" && label.length === 0) {
      throw new AiPlanError(`${path}.label is required for a custom relationship.`);
    }

    return {
      type,
      from: readText(raw.from, `${path}.from`, NAME_MAX, { min: 1 }),
      to: readText(raw.to, `${path}.to`, NAME_MAX, { min: 1 }),
      relType,
      label,
      notes: readOptionalText(raw.notes, `${path}.notes`, 500)
    };
  }

  assertKeys(raw, ["type", "name", "parent"], path);

  return {
    type,
    name: readText(raw.name, `${path}.name`, FOLDER_NAME_MAX, { min: 1 }),
    parent:
      raw.parent === undefined || raw.parent === null
        ? null
        : readText(raw.parent, `${path}.parent`, FOLDER_NAME_MAX, { min: 1 })
  };
}

/** Takes the JSON object out of the model's reply, tolerating a code fence or surrounding prose. */
function extractJsonObject(reply: string) {
  const unfenced = reply.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");

  if (start < 0 || end <= start) {
    throw new AiPlanError("The reply contains no JSON object.");
  }

  return unfenced.slice(start, end + 1);
}

/** Parses and strictly validates the model's reply; any violation rejects the whole plan. */
export function parseAiPlan(reply: string): AiPlan {
  if (reply.length > PLAN_TEXT_MAX) {
    throw new AiPlanError("The reply is too long.");
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(extractJsonObject(reply));
  } catch (error) {
    throw error instanceof AiPlanError ? error : new AiPlanError("The reply is not valid JSON.");
  }

  if (!isObject(parsed)) {
    throw new AiPlanError("The plan must be a JSON object.");
  }

  assertKeys(parsed, ["summary", "actions"], "plan");

  if (!Array.isArray(parsed.actions) || parsed.actions.length > AI_PLAN_ACTIONS_MAX) {
    throw new AiPlanError(`plan.actions must be an array of at most ${AI_PLAN_ACTIONS_MAX} actions.`);
  }

  return {
    summary: readOptionalText(parsed.summary, "plan.summary", SUMMARY_MAX),
    actions: parsed.actions.map((action, index) => parseAction(action, index))
  };
}
