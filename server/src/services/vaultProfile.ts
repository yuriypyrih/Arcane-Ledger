import type { VaultEntityType, VaultPropertyValue } from "../models/VaultPage.js";
import { invalidInput, readBodyObject, readString } from "./vaultValidation.js";
import { normalizeExternalImageUrl } from "./externalImageUrl.js";
import { normalizeSessionProfile } from "./vaultSessionProfile.js";

const PROPERTIES_MAX = 50;
const PROPERTY_STRING_MAX_LENGTH = 500;
const PROPERTY_LIST_MAX = 30;
const PROPERTY_LIST_ITEM_MAX_LENGTH = 100;
const PROPERTY_KEY_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_ -]{0,39}$/;

const PROFILE_CUSTOM_FIELDS_MAX = 30;
const PROFILE_SHORT_MAX_LENGTH = 200;
const PROFILE_LONG_MAX_LENGTH = 5000;
const PROFILE_LIST_MAX = 20;
const GENERIC_PROFILE_KEYS_MAX = 30;

const NPC_SHORT_FIELDS = [
  "race",
  "species",
  "age",
  "gender",
  "occupation",
  "alignment",
  "currentLocation",
  "status"
] as const;
const NPC_LONG_FIELDS = [
  "personality",
  "appearance",
  "voice",
  "mannerisms",
  "motivations",
  "fears",
  "desires",
  "secrets",
  "background",
  "gmOnlyNotes",
  "playerKnowledge"
] as const;
const NPC_LIST_FIELDS = ["aliases", "affiliations"] as const;
const NPC_KEYS = new Set<string>([
  "portraitUrl",
  "customFields",
  ...NPC_SHORT_FIELDS,
  ...NPC_LONG_FIELDS,
  ...NPC_LIST_FIELDS
]);

function readStringList(value: unknown, field: string, max: number, itemMax: number) {
  if (!Array.isArray(value) || value.length > max) {
    throw invalidInput(`${field} must be an array of at most ${max} strings.`, field);
  }

  return value.map((item) => readString(item, field, { max: itemMax }));
}

function readPlainKey(key: string, field: string) {
  if (!PROPERTY_KEY_PATTERN.test(key) || key === "__proto__") {
    throw invalidInput(
      `${field} keys must be 1-40 letters, digits, spaces, hyphens or underscores.`,
      field
    );
  }
}

/** A flat map of scalars and string lists, e.g. frontmatter-style properties. */
export function normalizeProperties(value: unknown): Record<string, VaultPropertyValue> {
  const input = readBodyObject(value, "properties");
  const entries = Object.entries(input);

  if (entries.length > PROPERTIES_MAX) {
    throw invalidInput(`properties accepts at most ${PROPERTIES_MAX} entries.`, "properties");
  }

  const result: Record<string, VaultPropertyValue> = {};

  for (const [key, entry] of entries) {
    readPlainKey(key, "properties");

    if (typeof entry === "string") {
      result[key] = readString(entry, `properties.${key}`, { max: PROPERTY_STRING_MAX_LENGTH, trim: false });
    } else if (typeof entry === "number" && Number.isFinite(entry)) {
      result[key] = entry;
    } else if (typeof entry === "boolean") {
      result[key] = entry;
    } else if (Array.isArray(entry)) {
      result[key] = readStringList(entry, `properties.${key}`, PROPERTY_LIST_MAX, PROPERTY_LIST_ITEM_MAX_LENGTH);
    } else {
      throw invalidInput(`properties.${key} must be a string, number, boolean or string list.`, "properties");
    }
  }

  return result;
}

function normalizeCustomFields(value: unknown) {
  if (!Array.isArray(value) || value.length > PROFILE_CUSTOM_FIELDS_MAX) {
    throw invalidInput(
      `profile.customFields must be an array of at most ${PROFILE_CUSTOM_FIELDS_MAX} entries.`,
      "profile"
    );
  }

  return value.map((entry) => {
    const field = readBodyObject(entry, "profile.customFields entry");

    return {
      label: readString(field.label, "profile.customFields.label", { max: 60, min: 1 }),
      value: readString(field.value, "profile.customFields.value", { max: 1000, trim: false })
    };
  });
}

function normalizeNpcProfile(input: Record<string, unknown>) {
  const unknownKey = Object.keys(input).find((key) => !NPC_KEYS.has(key));

  if (unknownKey) {
    throw invalidInput(`profile.${unknownKey} is not an NPC profile field.`, "profile");
  }

  const profile: Record<string, unknown> = {};

  for (const key of NPC_SHORT_FIELDS) {
    if (input[key] !== undefined) {
      profile[key] = readString(input[key], `profile.${key}`, { max: PROFILE_SHORT_MAX_LENGTH });
    }
  }

  for (const key of NPC_LONG_FIELDS) {
    if (input[key] !== undefined) {
      profile[key] = readString(input[key], `profile.${key}`, { max: PROFILE_LONG_MAX_LENGTH, trim: false });
    }
  }

  for (const key of NPC_LIST_FIELDS) {
    if (input[key] !== undefined) {
      profile[key] = readStringList(input[key], `profile.${key}`, PROFILE_LIST_MAX, 100);
    }
  }

  if (input.portraitUrl !== undefined) {
    profile.portraitUrl = normalizeExternalImageUrl(input.portraitUrl, {
      code: "INVALID_VAULT_INPUT",
      field: "profile.portraitUrl",
      label: "Portrait link"
    });
  }

  if (input.customFields !== undefined) {
    profile.customFields = normalizeCustomFields(input.customFields);
  }

  return profile;
}

function normalizeGenericProfile(input: Record<string, unknown>) {
  const entries = Object.entries(input);

  if (entries.length > GENERIC_PROFILE_KEYS_MAX) {
    throw invalidInput(`profile accepts at most ${GENERIC_PROFILE_KEYS_MAX} fields.`, "profile");
  }

  const profile: Record<string, unknown> = {};

  for (const [key, entry] of entries) {
    readPlainKey(key, "profile");

    if (key === "customFields") {
      profile[key] = normalizeCustomFields(entry);
    } else if (typeof entry === "string") {
      profile[key] = readString(entry, `profile.${key}`, { max: PROFILE_LONG_MAX_LENGTH, trim: false });
    } else if (typeof entry === "number" && Number.isFinite(entry)) {
      profile[key] = entry;
    } else if (typeof entry === "boolean") {
      profile[key] = entry;
    } else if (Array.isArray(entry)) {
      profile[key] = readStringList(entry, `profile.${key}`, PROFILE_LIST_MAX, 100);
    } else {
      throw invalidInput(`profile.${key} must be a string, number, boolean or string list.`, "profile");
    }
  }

  return profile;
}

/** NPC and session profiles are strictly shaped; other entity types accept a bounded generic profile. */
export function normalizeProfile(value: unknown, entityType: VaultEntityType) {
  const input = readBodyObject(value, "profile");

  if (entityType === "session") {
    return normalizeSessionProfile(input);
  }

  return entityType === "npc" ? normalizeNpcProfile(input) : normalizeGenericProfile(input);
}
