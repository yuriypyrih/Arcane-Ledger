import {
  VAULT_CANON_STATUSES,
  VAULT_ENTITY_TYPES,
  VAULT_TITLE_MAX_LENGTH,
  type VaultCanonStatus,
  type VaultEntityType,
  type VaultPropertyValue
} from "../models/VaultPage.js";
import { VAULT_FOLDER_NAME_MAX_LENGTH } from "../models/VaultFolder.js";
import { extractWikiLinks, maskCode, normalizeTitleKey, parseFrontmatter } from "../utils/vaultMarkdown.js";
import { VAULT_MAX_FOLDER_DEPTH } from "./vaultFolderQueries.js";
import { normalizeProfile, normalizeProperties } from "./vaultProfile.js";
import { VAULT_TAG_MAX_LENGTH, VAULT_TAGS_MAX, invalidInput } from "./vaultValidation.js";

/** Pure parsing of one exported or Obsidian-style markdown file into vault page fields. */

export const IMPORT_FILES_MAX = 500;
export const IMPORT_TOTAL_CHARS_MAX = 8_000_000;
export const IMPORT_PATH_MAX_LENGTH = 300;

/** Frontmatter keys the vault itself writes on export; every other key is a page property. */
export const RESERVED_FRONTMATTER_KEYS = [
  "tags",
  "aliases",
  "entityType",
  "canonStatus",
  "vaultProfile",
  "vaultTitle"
] as const;

const VAULT_ONLY_KEYS = new Set<string>([...RESERVED_FRONTMATTER_KEYS, "tag", "alias"]);
const PROPERTIES_MAX = 50;
const MARKDOWN_EXTENSION = /\.(md|markdown)$/i;
const ILLEGAL_TITLE_CHARS = /[[\]|#^\r\n]/g;
const ATTACHMENT_EMBED = /!\[\[([^\]\n|#]+?\.(?:png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|ogg|m4a|mp4|webm|mov))(?:[|#][^\]\n]*)?\]\]/gi;
const IMAGE_REFERENCE = /!\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const INLINE_TAG = /(?:^|[\s(])#([\p{L}\p{N}_/-]{2,40})(?![\p{L}\p{N}_/-])/gu;

export type ImportFileInput = { path: string; content: string };

export type ParsedImportFile = {
  path: string;
  folderPath: string[];
  title: string;
  titleKey: string;
  aliases: string[];
  tags: string[];
  entityType: VaultEntityType;
  canonStatus: VaultCanonStatus;
  properties: Record<string, VaultPropertyValue>;
  profile: Record<string, unknown> | null;
  body: string;
  /** Distinct wiki link targets as written. */
  linkTargets: string[];
  /** Attachments and relative images that are referenced but not imported. */
  attachments: string[];
  warnings: string[];
};

export type IgnoredImportFile = { path: string; ignored: string };

/** A client path becomes folder names plus a file name. Traversal and absolute paths reject the request. */
export function splitImportPath(rawPath: string): { segments: string[] } | { ignored: string } {
  if (typeof rawPath !== "string" || rawPath.length === 0 || rawPath.length > IMPORT_PATH_MAX_LENGTH) {
    throw invalidInput(`Each path must be 1-${IMPORT_PATH_MAX_LENGTH} characters.`, "files", "VAULT_IMPORT_INVALID_PATH");
  }

  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(rawPath)) {
    throw invalidInput("Paths cannot contain control characters.", "files", "VAULT_IMPORT_INVALID_PATH");
  }

  const path = rawPath.replace(/\\/g, "/");

  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) {
    throw invalidInput("Paths must be relative.", "files", "VAULT_IMPORT_INVALID_PATH");
  }

  const segments = path.split("/").filter((segment) => segment !== "" && segment !== ".");

  if (segments.some((segment) => segment === "..")) {
    throw invalidInput("Paths cannot contain '..'.", "files", "VAULT_IMPORT_INVALID_PATH");
  }

  if (segments.length === 0) {
    throw invalidInput("Each path must name a file.", "files", "VAULT_IMPORT_INVALID_PATH");
  }

  if (segments.some((segment) => segment.startsWith("."))) {
    return { ignored: "Hidden files and folders are not imported." };
  }

  if (!MARKDOWN_EXTENSION.test(segments[segments.length - 1] ?? "")) {
    return { ignored: "Only .md and .markdown files are imported." };
  }

  if (segments.length - 1 > VAULT_MAX_FOLDER_DEPTH) {
    return { ignored: `Folders are nested deeper than ${VAULT_MAX_FOLDER_DEPTH} levels.` };
  }

  return { segments };
}

function cleanTitle(raw: string) {
  return raw.replace(ILLEGAL_TITLE_CHARS, " ").replace(/\s+/g, " ").trim().slice(0, VAULT_TITLE_MAX_LENGTH).trim();
}

function toStringList(value: unknown, splitOn: RegExp) {
  const entries = Array.isArray(value) ? value : typeof value === "string" ? value.split(splitOn) : [];

  return entries.map((entry) => String(entry).trim()).filter((entry) => entry.length > 0);
}

function readTags(raw: string[], warnings: string[]) {
  const tags: string[] = [];

  for (const entry of raw) {
    const tag = entry.replace(/^#/, "").toLowerCase();

    if (tag.length === 0 || tag.length > VAULT_TAG_MAX_LENGTH || !/^[^\s,#]+$/u.test(tag)) {
      warnings.push(`Tag "${entry.slice(0, 40)}" was skipped.`);
    } else if (!tags.includes(tag)) {
      tags.push(tag);
    }
  }

  if (tags.length > VAULT_TAGS_MAX) {
    warnings.push(`Only the first ${VAULT_TAGS_MAX} tags were kept.`);
  }

  return tags.slice(0, VAULT_TAGS_MAX);
}

function inlineTags(body: string) {
  return [...maskCode(body).matchAll(INLINE_TAG)].map((match) => match[1] ?? "").filter((tag) => !/^\d+$/.test(tag));
}

function findAttachments(body: string, warnings: string[]) {
  const masked = maskCode(body);
  const attachments = new Set<string>();

  for (const match of masked.matchAll(ATTACHMENT_EMBED)) {
    attachments.add(match[1] ?? "");
  }

  for (const match of masked.matchAll(IMAGE_REFERENCE)) {
    const target = match[1] ?? "";

    if (/^https?:\/\//i.test(target)) {
      continue;
    }

    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) {
      warnings.push(`An image with the "${target.split(":")[0]?.slice(0, 20)}" scheme was kept as text and not loaded.`);
    } else {
      attachments.add(target);
    }
  }

  return [...attachments];
}

/** Returns the parsed page, or why the file is ignored. Never throws for a single bad file's content. */
export function parseImportFile(file: ImportFileInput): ParsedImportFile | IgnoredImportFile {
  const split = splitImportPath(file.path);

  if ("ignored" in split) {
    return { path: file.path, ignored: split.ignored };
  }

  const warnings: string[] = [];
  const segments = split.segments;
  const fileName = (segments[segments.length - 1] ?? "").replace(MARKDOWN_EXTENSION, "");
  const folderPath = segments.slice(0, -1).map((name) => {
    if (name.length > VAULT_FOLDER_NAME_MAX_LENGTH) {
      warnings.push(`Folder name "${name.slice(0, 30)}…" was shortened.`);
    }

    return name.slice(0, VAULT_FOLDER_NAME_MAX_LENGTH).trim();
  });
  const { data, body } = parseFrontmatter(file.content);
  const titleFromFrontmatter = typeof data.vaultTitle === "string" ? data.vaultTitle : "";
  const title = cleanTitle(titleFromFrontmatter || fileName);

  if (title.length === 0 || folderPath.some((name) => name.length === 0)) {
    return { path: file.path, ignored: "The file or folder name is empty." };
  }

  if (title !== (titleFromFrontmatter || fileName).trim()) {
    warnings.push("The title had characters that cannot be linked ([ ] | # ^) and was adjusted.");
  }

  const entityTypeRaw = data.entityType ?? data.type;
  const entityType = (VAULT_ENTITY_TYPES as readonly unknown[]).includes(entityTypeRaw)
    ? (entityTypeRaw as VaultEntityType)
    : "note";
  const canonStatus = (VAULT_CANON_STATUSES as readonly unknown[]).includes(data.canonStatus)
    ? (data.canonStatus as VaultCanonStatus)
    : "canon";
  const hasTagsKey = data.tags !== undefined || data.tag !== undefined;
  const tags = readTags(
    hasTagsKey ? toStringList(data.tags ?? data.tag, /[,\s]+/) : inlineTags(body),
    warnings
  );
  const aliases = toStringList(data.aliases ?? data.alias, /,/).slice(0, 20);
  const properties: Record<string, VaultPropertyValue> = {};

  for (const [key, value] of Object.entries(data)) {
    // `type` is read as the entity type when it names one; otherwise it stays an ordinary property.
    const consumedType = key === "type" && data.entityType === undefined && entityType !== "note";

    if (VAULT_ONLY_KEYS.has(key) || consumedType) {
      continue;
    }

    const name = key.startsWith("prop_") && VAULT_ONLY_KEYS.has(key.slice(5)) ? key.slice(5) : key;

    try {
      Object.assign(properties, normalizeProperties({ [name]: value }));
    } catch {
      warnings.push(`Property "${key.slice(0, 40)}" was skipped because its value is not supported.`);
    }

    if (Object.keys(properties).length >= PROPERTIES_MAX) {
      warnings.push(`Only the first ${PROPERTIES_MAX} properties were kept.`);
      break;
    }
  }

  let profile: Record<string, unknown> | null = null;

  if (typeof data.vaultProfile === "string" && data.vaultProfile.trim()) {
    try {
      profile = normalizeProfile(JSON.parse(data.vaultProfile), entityType);
    } catch {
      warnings.push("The stored profile was invalid and was not imported.");
    }
  }

  return {
    path: file.path,
    folderPath,
    title,
    titleKey: normalizeTitleKey(title),
    aliases,
    tags,
    entityType,
    canonStatus,
    properties,
    profile,
    body,
    linkTargets: [...new Map(extractWikiLinks(body).map((link) => [link.targetKey, link.targetText])).values()],
    attachments: findAttachments(body, warnings),
    warnings
  };
}
