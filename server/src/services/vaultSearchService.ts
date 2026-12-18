import type { FilterQuery } from "mongoose";
import {
  VAULT_CANON_STATUSES,
  VAULT_ENTITY_TYPES,
  VaultPage,
  type VaultCanonStatus,
  type VaultEntityType,
  type VaultPageLean,
  type VaultPageRecord
} from "../models/VaultPage.js";
import { normalizeTitleKey, snippetAround } from "../utils/vaultMarkdown.js";
import { folderPathIds, listFolderMap } from "./vaultFolderQueries.js";
import {
  escapeRegExp,
  invalidInput,
  normalizeTags,
  parseVaultObjectId,
  readEnum,
  readListQuery,
  readPagination,
  readQueryString,
  type VaultContext
} from "./vaultValidation.js";

const SEARCH_QUERY_MAX_LENGTH = 100;
const SEARCH_MAX_LIMIT = 50;
/** Offset plus limit that a search will look through; keeps merged paging cheap and bounded. */
const SEARCH_WINDOW_MAX = 200;
const QUICK_SWITCH_MAX_LIMIT = 200;

/** Prefix matches only need the start of the content for their snippet. */
const PREFIX_MATCH_PROJECTION: Record<string, 1 | object> = {
  title: 1,
  titleKey: 1,
  aliases: 1,
  aliasKeys: 1,
  tags: 1,
  entityType: 1,
  canonStatus: 1,
  folderId: 1,
  content: { $substrCP: ["$content", 0, 240] }
};

export type VaultSearchResult = {
  id: string;
  title: string;
  aliases: string[];
  tags: string[];
  entityType: VaultEntityType;
  canonStatus: VaultCanonStatus;
  folderId: string | null;
  matchedOn: "title" | "alias" | "content";
  snippet: string;
};

function readFilters(ctx: VaultContext, query: Record<string, unknown>) {
  const filter: FilterQuery<VaultPageRecord> = { campaignId: ctx.campaignId, archivedAt: null };
  const tags = readListQuery(query.tags, "tags");
  const entityTypes = readListQuery(query.entityType, "entityType");
  const folder = readQueryString(query.folderId, "folderId", 24);
  const canonStatus = readQueryString(query.canonStatus, "canonStatus", 20);

  if (tags.length > 0) {
    filter.tags = { $all: normalizeTags(tags) };
  }

  if (entityTypes.length > 0) {
    filter.entityType = { $in: entityTypes.map((type) => readEnum(type, "entityType", VAULT_ENTITY_TYPES)) };
  }

  if (folder === "root") {
    filter.folderId = null;
  } else if (folder !== undefined) {
    filter.folderId = parseVaultObjectId(folder, "folderId");
  }

  if (canonStatus !== undefined) {
    filter.canonStatus = readEnum(canonStatus, "canonStatus", VAULT_CANON_STATUSES);
  }

  return filter;
}

function readSearchText(query: Record<string, unknown>) {
  const text = readQueryString(query.q, "q", SEARCH_QUERY_MAX_LENGTH)?.trim() ?? "";

  if (text.length === 0) {
    throw invalidInput("q is required.", "q");
  }

  return text;
}

function toResult(page: VaultPageLean, matchedOn: VaultSearchResult["matchedOn"], text: string): VaultSearchResult {
  const index = page.content.toLowerCase().indexOf(text.toLowerCase().split(/\s+/)[0] ?? "");

  return {
    id: page._id.toString(),
    title: page.title,
    aliases: page.aliases,
    tags: page.tags,
    entityType: page.entityType,
    canonStatus: page.canonStatus,
    folderId: page.folderId ? page.folderId.toString() : null,
    matchedOn,
    snippet:
      matchedOn === "content" && index >= 0
        ? snippetAround(page.content, index)
        : snippetAround(page.content, 0, 120)
  };
}

/** Pages whose title or alias starts with the text (or any word of it starts with the text). */
function prefixFilter(text: string): FilterQuery<VaultPageRecord> {
  const pattern = `(^| )${escapeRegExp(normalizeTitleKey(text))}`;

  return { $or: [{ titleKey: { $regex: pattern } }, { aliasKeys: { $regex: pattern } }] };
}

/**
 * Search-as-you-type: title/alias prefix matches first (shortest title first), then full-word
 * text-index matches on title, aliases, tags and content ranked by relevance.
 */
export async function searchVault(ctx: VaultContext, query: Record<string, unknown>) {
  const text = readSearchText(query);
  const { limit, offset } = readPagination(query, { defaultLimit: 20, maxLimit: SEARCH_MAX_LIMIT });
  const window = limit + offset;

  if (window > SEARCH_WINDOW_MAX) {
    throw invalidInput(`offset plus limit must be at most ${SEARCH_WINDOW_MAX}.`, "offset");
  }

  const filters = readFilters(ctx, query);
  const prefixPages = await VaultPage.find({ ...filters, ...prefixFilter(text) })
    .select(PREFIX_MATCH_PROJECTION)
    .limit(SEARCH_WINDOW_MAX)
    .lean<VaultPageLean[]>()
    .exec();
  const key = normalizeTitleKey(text);
  const titleStarts = (page: VaultPageLean) => page.titleKey.startsWith(key);

  prefixPages.sort(
    (a, b) =>
      Number(titleStarts(b)) - Number(titleStarts(a)) || a.titleKey.length - b.titleKey.length
  );

  const seen = new Set(prefixPages.map((page) => page._id.toString()));
  const textPages = await VaultPage.find({ ...filters, $text: { $search: text } }, { score: { $meta: "textScore" } })
    .sort({ score: { $meta: "textScore" } })
    .limit(window + seen.size)
    .lean<VaultPageLean[]>()
    .exec();

  const results = [
    ...prefixPages.map((page) => {
      const aliasMatch = !page.titleKey.split(" ").some((word) => word.startsWith(key)) && !page.titleKey.startsWith(key);

      return toResult(page, aliasMatch ? "alias" : "title", text);
    }),
    ...textPages
      .filter((page) => !seen.has(page._id.toString()))
      .map((page) => toResult(page, "content", text))
  ];

  return { items: results.slice(offset, window), limit, offset, hasMore: results.length > window };
}

export type VaultQuickSwitchItem = {
  id: string;
  title: string;
  aliases: string[];
  entityType: VaultEntityType;
  folderPath: string;
};

/** Lightweight page index for a Ctrl+O style switcher; recent pages when there is no query. */
export async function quickSwitch(ctx: VaultContext, query: Record<string, unknown>) {
  const { limit } = readPagination(query, { defaultLimit: 50, maxLimit: QUICK_SWITCH_MAX_LIMIT });
  const text = readQueryString(query.q, "q", SEARCH_QUERY_MAX_LENGTH)?.trim() ?? "";
  const filter: FilterQuery<VaultPageRecord> = {
    campaignId: ctx.campaignId,
    archivedAt: null,
    ...(text ? prefixFilter(text) : {})
  };
  const [pages, folders] = await Promise.all([
    VaultPage.find(filter)
      .select({ title: 1, aliases: 1, entityType: 1, folderId: 1, titleKey: 1 })
      .sort(text ? { titleKey: 1 } : { updatedAt: -1 })
      .limit(limit)
      .lean<VaultPageLean[]>()
      .exec(),
    listFolderMap(ctx)
  ]);

  return {
    items: pages.map(
      (page): VaultQuickSwitchItem => ({
        id: page._id.toString(),
        title: page.title,
        aliases: page.aliases,
        entityType: page.entityType,
        folderPath: folderPathIds(folders, page.folderId?.toString() ?? null)
          .map((id) => folders.get(id)?.name ?? "")
          .join("/")
      })
    )
  };
}
