import { VaultPage, type VaultPageLean } from "../models/VaultPage.js";
import { RESERVED_FRONTMATTER_KEYS } from "./vaultImportParse.js";
import { folderPathIds, listFolderMap } from "./vaultFolderQueries.js";
import { serializeFrontmatter, type FrontmatterValue } from "../utils/vaultMarkdown.js";
import { readPagination, type VaultContext } from "./vaultValidation.js";

/** Markdown export: one file per non-archived page, folders as directories, metadata as frontmatter. */

export const EXPORT_PAGES_MAX = 1000;
/** Keeps a response importable in one go (matches the import size cap). */
export const EXPORT_CHARS_MAX = 8_000_000;

// eslint-disable-next-line no-control-regex
const FILE_NAME_UNSAFE = /[\\/:*?"<>|\u0000-\u001f]/g;

const safeName = (name: string, max: number) =>
  name.replace(FILE_NAME_UNSAFE, "_").replace(/^\.+/, "_").trim().slice(0, max).trim() || "_";

export type VaultExportFile = { path: string; content: string };

function frontmatterFor(page: VaultPageLean, fileTitle: string) {
  const data: Record<string, FrontmatterValue> = {};

  if (page.title !== fileTitle) {
    data.vaultTitle = page.title;
  }

  data.aliases = page.aliases;
  data.tags = page.tags;
  data.entityType = page.entityType;
  data.canonStatus = page.canonStatus;

  for (const [key, value] of Object.entries(page.properties ?? {})) {
    // A property named like a vault key is written under prop_ so it cannot be mistaken for it.
    data[(RESERVED_FRONTMATTER_KEYS as readonly string[]).includes(key) ? `prop_${key}` : key] = value;
  }

  if (Object.keys(page.profile ?? {}).length > 0) {
    data.vaultProfile = JSON.stringify(page.profile);
  }

  return data;
}

export async function exportVault(ctx: VaultContext, query: Record<string, unknown>) {
  const { limit, offset } = readPagination(query, { defaultLimit: EXPORT_PAGES_MAX, maxLimit: EXPORT_PAGES_MAX });
  const filter = { campaignId: ctx.campaignId, archivedAt: null };
  const [pages, total, folders] = await Promise.all([
    VaultPage.find(filter).sort({ _id: 1 }).skip(offset).limit(limit).lean<VaultPageLean[]>().exec(),
    VaultPage.countDocuments(filter).exec(),
    listFolderMap(ctx)
  ]);
  const files: VaultExportFile[] = [];
  const usedPaths = new Set<string>();
  let chars = 0;

  for (const page of pages) {
    const directory = folderPathIds(folders, page.folderId?.toString() ?? null)
      .map((id) => safeName(folders.get(id)?.name ?? "", 80))
      .join("/");
    let fileTitle = safeName(page.title, 200);

    // File systems may ignore case, so paths are made unique case-insensitively.
    for (let copy = 2; usedPaths.has(`${directory}/${fileTitle}`.toLowerCase()); copy += 1) {
      fileTitle = `${safeName(page.title, 190)} (${copy})`;
    }

    usedPaths.add(`${directory}/${fileTitle}`.toLowerCase());

    const path = `${directory ? `${directory}/` : ""}${fileTitle}.md`;

    const content = serializeFrontmatter(frontmatterFor(page, fileTitle), page.content);

    if (files.length > 0 && chars + content.length > EXPORT_CHARS_MAX) {
      break;
    }

    chars += content.length;
    files.push({ path, content });
  }

  return {
    files,
    total,
    offset,
    limit,
    hasMore: offset + files.length < total,
    nextOffset: offset + files.length
  };
}
