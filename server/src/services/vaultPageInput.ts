import {
  VAULT_CANON_STATUSES,
  VAULT_CONTENT_MAX_LENGTH,
  VAULT_ENTITY_TYPES,
  VAULT_TITLE_MAX_LENGTH,
  type VaultCanonStatus,
  type VaultEntityType,
  type VaultPropertyValue
} from "../models/VaultPage.js";
import { normalizeTitleKey } from "../utils/vaultMarkdown.js";
import { normalizeProfile, normalizeProperties } from "./vaultProfile.js";
import {
  invalidInput,
  normalizeAliases,
  normalizeTags,
  parseOptionalObjectId,
  readBoolean,
  readEnum,
  readString
} from "./vaultValidation.js";
import type { Types } from "mongoose";

export type VaultPageFields = {
  title?: string;
  titleKey?: string;
  folderId?: Types.ObjectId | null;
  aliases?: string[];
  aliasKeys?: string[];
  tags?: string[];
  entityType?: VaultEntityType;
  canonStatus?: VaultCanonStatus;
  gmOnly?: boolean;
  properties?: Record<string, VaultPropertyValue>;
  profile?: Record<string, unknown>;
  content?: string;
};

export function parseTitle(value: unknown) {
  const title = readString(value, "title", { max: VAULT_TITLE_MAX_LENGTH, min: 1 });
  const titleKey = normalizeTitleKey(title);

  // Link syntax characters would make the page impossible to reference with [[...]].
  if (titleKey.length === 0 || /[[\]|#^\n\r]/.test(title)) {
    throw invalidInput("title cannot contain [ ] | # ^ or line breaks.", "title");
  }

  return { title, titleKey };
}

/**
 * Validates page fields from a request body. Only fields present in the body are returned, so the
 * same parser serves create and partial update. `current` supplies the title key and entity type
 * that aliases and profile are validated against when the body does not change them.
 */
export function parsePageFields(
  body: Record<string, unknown>,
  current: { titleKey: string; entityType: VaultEntityType; aliases: string[] } | null
): VaultPageFields {
  const fields: VaultPageFields = {};

  if (body.title !== undefined) {
    Object.assign(fields, parseTitle(body.title));
  }

  const titleKey = fields.titleKey ?? current?.titleKey ?? "";

  if (body.folderId !== undefined) {
    fields.folderId = parseOptionalObjectId(body.folderId, "folderId");
  }

  if (body.entityType !== undefined) {
    fields.entityType = readEnum(body.entityType, "entityType", VAULT_ENTITY_TYPES);
  }

  if (body.canonStatus !== undefined) {
    fields.canonStatus = readEnum(body.canonStatus, "canonStatus", VAULT_CANON_STATUSES);
  }

  if (body.gmOnly !== undefined) {
    fields.gmOnly = readBoolean(body.gmOnly, "gmOnly");
  }

  if (body.tags !== undefined) {
    fields.tags = normalizeTags(body.tags);
  }

  if (body.aliases !== undefined) {
    Object.assign(fields, normalizeAliases(body.aliases, titleKey));
  } else if (fields.titleKey !== undefined && current) {
    // A new title may now collide with an existing alias; drop the redundant alias.
    Object.assign(fields, normalizeAliases(current.aliases, titleKey));
  }

  if (body.properties !== undefined) {
    fields.properties = normalizeProperties(body.properties);
  }

  if (body.content !== undefined) {
    fields.content = readString(body.content, "content", {
      max: VAULT_CONTENT_MAX_LENGTH,
      trim: false
    });
  }

  const entityType = fields.entityType ?? current?.entityType ?? "note";

  if (body.profile !== undefined) {
    fields.profile = normalizeProfile(body.profile, entityType);
  } else if (fields.entityType !== undefined && current && fields.entityType !== current.entityType) {
    throw invalidInput("Send a profile that matches the new entityType.", "profile");
  }

  return fields;
}
