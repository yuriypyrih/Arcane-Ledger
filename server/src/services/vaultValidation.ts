import { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { normalizeTitleKey } from "../utils/vaultMarkdown.js";

export const VAULT_TAGS_MAX = 30;
export const VAULT_TAG_MAX_LENGTH = 40;
export const VAULT_ALIASES_MAX = 20;
export const VAULT_ALIAS_MAX_LENGTH = 200;

export type VaultContext = {
  campaignId: Types.ObjectId;
  ownerId: Types.ObjectId;
};

export function invalidInput(message: string, field: string, code = "INVALID_VAULT_INPUT") {
  return new AppError(message, 400, code, { field });
}

export function parseVaultObjectId(value: unknown, field: string): Types.ObjectId {
  if (typeof value !== "string" || !Types.ObjectId.isValid(value) || value.length !== 24) {
    throw invalidInput(`${field} is invalid.`, field, "INVALID_VAULT_ID");
  }

  return new Types.ObjectId(value);
}

export function parseOptionalObjectId(value: unknown, field: string): Types.ObjectId | null {
  return value === null || value === undefined || value === ""
    ? null
    : parseVaultObjectId(value, field);
}

export function readBodyObject(body: unknown, label = "Request body"): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new AppError(`${label} must be a JSON object.`, 400, "INVALID_VAULT_INPUT");
  }

  return body as Record<string, unknown>;
}

export function readString(
  value: unknown,
  field: string,
  options: { max: number; min?: number; trim?: boolean }
): string {
  if (typeof value !== "string") {
    throw invalidInput(`${field} must be a string.`, field);
  }

  const text = options.trim === false ? value : value.trim();
  const min = options.min ?? 0;

  if (text.length < min || text.length > options.max) {
    throw invalidInput(`${field} must be ${min}-${options.max} characters.`, field);
  }

  return text;
}

export function readBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw invalidInput(`${field} must be true or false.`, field);
  }

  return value;
}

export function readEnum<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw invalidInput(`${field} must be one of: ${allowed.join(", ")}.`, field);
  }

  return value as T;
}

export function readInteger(
  value: unknown,
  field: string,
  options: { min: number; max: number }
): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < options.min || value > options.max) {
    throw invalidInput(`${field} must be an integer ${options.min}-${options.max}.`, field);
  }

  return value;
}

/** Tags are lowercase, trimmed, unique, and bounded. */
export function normalizeTags(value: unknown, field = "tags"): string[] {
  if (!Array.isArray(value) || value.length > VAULT_TAGS_MAX) {
    throw invalidInput(`${field} must be an array of at most ${VAULT_TAGS_MAX} tags.`, field);
  }

  const tags = value.map((tag) => {
    const text = readString(tag, field, { max: VAULT_TAG_MAX_LENGTH, min: 1 })
      .replace(/^#/, "")
      .toLowerCase();

    if (!/^[^\s,#]+$/u.test(text)) {
      throw invalidInput("Tags cannot contain spaces, commas or #.", field);
    }

    return text;
  });

  return [...new Set(tags)];
}

/** Aliases are unique by normalized key and never repeat the page title. */
export function normalizeAliases(value: unknown, titleKey: string) {
  if (!Array.isArray(value) || value.length > VAULT_ALIASES_MAX) {
    throw invalidInput(`aliases must be an array of at most ${VAULT_ALIASES_MAX} aliases.`, "aliases");
  }

  const seen = new Set<string>([titleKey]);
  const aliases: string[] = [];
  const aliasKeys: string[] = [];

  for (const entry of value) {
    const alias = readString(entry, "aliases", { max: VAULT_ALIAS_MAX_LENGTH, min: 1 });
    const key = normalizeTitleKey(alias);

    if (key.length > 0 && !seen.has(key)) {
      seen.add(key);
      aliases.push(alias);
      aliasKeys.push(key);
    }
  }

  return { aliases, aliasKeys };
}

export function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Pagination from query strings: bounded limit, non-negative offset. */
export function readPagination(
  query: Record<string, unknown>,
  options: { defaultLimit: number; maxLimit: number }
) {
  const parse = (raw: unknown, field: string, fallback: number, min: number, max: number) => {
    if (raw === undefined || raw === "") {
      return fallback;
    }

    const parsed = typeof raw === "string" && /^\d{1,7}$/.test(raw) ? Number(raw) : Number.NaN;

    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
      throw invalidInput(`${field} must be an integer ${min}-${max}.`, field);
    }

    return parsed;
  };

  return {
    limit: parse(query.limit, "limit", options.defaultLimit, 1, options.maxLimit),
    offset: parse(query.offset, "offset", 0, 0, 1_000_000)
  };
}

/** Comma-separated query value (`?tags=a,b`) or a repeated parameter. */
export function readListQuery(raw: unknown, field: string, max = 20): string[] {
  const parts = (Array.isArray(raw) ? raw : [raw])
    .filter((entry): entry is string => typeof entry === "string")
    .flatMap((entry) => entry.split(","))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (parts.length > max) {
    throw invalidInput(`${field} accepts at most ${max} values.`, field);
  }

  return parts;
}

export function readQueryString(raw: unknown, field: string, max: number): string | undefined {
  if (raw === undefined || raw === "") {
    return undefined;
  }

  if (typeof raw !== "string" || raw.length > max) {
    throw invalidInput(`${field} must be a string of at most ${max} characters.`, field);
  }

  return raw;
}
