import { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { VaultLink } from "../models/VaultLink.js";
import { VaultPage, type VaultPageLean } from "../models/VaultPage.js";
import { normalizeTitleKey } from "../utils/vaultMarkdown.js";
import { VAULT_MAX_FOLDERS, createFolder } from "./vaultFolderService.js";
import { listFolderList } from "./vaultFolderQueries.js";
import {
  IMPORT_FILES_MAX,
  IMPORT_TOTAL_CHARS_MAX,
  parseImportFile,
  splitImportPath,
  type IgnoredImportFile,
  type ImportFileInput,
  type ParsedImportFile
} from "./vaultImportParse.js";
import {
  IMPORT_DUPLICATE_STRATEGIES,
  planImport,
  type ExistingPageInfo,
  type ImportDuplicateStrategy,
  type ImportPlanItem
} from "./vaultImportPlan.js";
import { resolveLinkTargets } from "./vaultLinkService.js";
import { VAULT_MAX_PAGES, createPage, updatePage } from "./vaultPageService.js";
import { dropForeignSessionRefs, type SessionProfile } from "./vaultSessionProfile.js";
import {
  invalidInput,
  readBodyObject,
  readEnum,
  type VaultContext
} from "./vaultValidation.js";

const PREVIEW_ITEMS_MAX = 200;
const REPORT_LIST_MAX = 100;
const LINK_SOURCES_SHOWN = 5;

export type ImportRequest = {
  files: ImportFileInput[];
  duplicateStrategy: ImportDuplicateStrategy;
};

/** Validates the request shape and hard caps (file count, total size, path length). */
export function readImportRequest(body: unknown): ImportRequest {
  const input = readBodyObject(body);
  const duplicateStrategy = readEnum(input.duplicateStrategy ?? "skip", "duplicateStrategy", IMPORT_DUPLICATE_STRATEGIES);

  if (!Array.isArray(input.files) || input.files.length === 0) {
    throw invalidInput("files must be a non-empty array.", "files");
  }

  if (input.files.length > IMPORT_FILES_MAX) {
    throw invalidInput(`At most ${IMPORT_FILES_MAX} files can be imported at once.`, "files", "VAULT_IMPORT_LIMIT_EXCEEDED");
  }

  let totalChars = 0;
  const seen = new Set<string>();
  const files = input.files.map((entry): ImportFileInput => {
    const file = readBodyObject(entry, "files entry");

    if (typeof file.path !== "string" || typeof file.content !== "string") {
      throw invalidInput("Each file needs a string path and string content.", "files");
    }

    totalChars += file.content.length;

    if (totalChars > IMPORT_TOTAL_CHARS_MAX) {
      throw invalidInput(
        `The files hold more than ${IMPORT_TOTAL_CHARS_MAX} characters in total.`,
        "files",
        "VAULT_IMPORT_LIMIT_EXCEEDED"
      );
    }

    // Path problems reject the whole request, before anything is read or written.
    splitImportPath(file.path);

    return { path: file.path, content: file.content };
  });

  return {
    duplicateStrategy,
    files: files.filter((file) => {
      const key = file.path.replace(/\\/g, "/").toLowerCase();

      if (seen.has(key)) {
        return false;
      }

      seen.add(key);

      return true;
    })
  };
}

async function loadExistingPages(ctx: VaultContext, keys: string[]) {
  const pages = await VaultPage.find({ campaignId: ctx.campaignId, archivedAt: null, titleKey: { $in: keys } })
    .select({ titleKey: 1, title: 1, content: 1 })
    .lean<Array<Pick<VaultPageLean, "_id" | "titleKey" | "title" | "content">>>()
    .exec();

  return new Map<string, ExistingPageInfo>(
    pages.map((page) => [page.titleKey, { id: page._id.toString(), title: page.title, content: page.content }])
  );
}

async function loadClaimedKeys(ctx: VaultContext, files: ParsedImportFile[]) {
  const keys = [...new Set(files.flatMap((file) => file.aliases.map(normalizeTitleKey)))];

  if (keys.length === 0) {
    return new Set<string>();
  }

  const pages = await VaultPage.find({
    campaignId: ctx.campaignId,
    archivedAt: null,
    $or: [{ titleKey: { $in: keys } }, { aliasKeys: { $in: keys } }]
  })
    .select({ titleKey: 1, aliasKeys: 1 })
    .lean<Array<Pick<VaultPageLean, "titleKey" | "aliasKeys">>>()
    .exec();

  return new Set(pages.flatMap((page) => [page.titleKey, ...page.aliasKeys]));
}

async function buildPlan(ctx: VaultContext, request: ImportRequest) {
  const parsed = request.files.map(parseImportFile);
  const ignored = parsed.filter((entry): entry is IgnoredImportFile => "ignored" in entry);
  const files = parsed.filter((entry): entry is ParsedImportFile => !("ignored" in entry));
  const items = await planImport(
    files,
    request.duplicateStrategy,
    (keys) => loadExistingPages(ctx, keys),
    await loadClaimedKeys(ctx, files)
  );

  return { items, ignored };
}

type FolderNode = { id: string | null; children: Map<string, FolderNode> };

/** Folder paths that would have to be created, given the folders that exist now. */
async function missingFolderPaths(ctx: VaultContext, items: ImportPlanItem[]) {
  const folders = await listFolderList(ctx);
  const root: FolderNode = { id: null, children: new Map() };
  const nodes = new Map<string, FolderNode>();

  for (const folder of folders) {
    nodes.set(folder._id.toString(), { id: folder._id.toString(), children: new Map() });
  }

  for (const folder of folders) {
    const node = nodes.get(folder._id.toString()) as FolderNode;
    const parent = folder.parentId ? nodes.get(folder.parentId.toString()) : root;

    (parent ?? root).children.set(normalizeTitleKey(folder.name), node);
  }

  const missing = new Set<string>();

  for (const item of items.filter((entry) => entry.action === "create" || entry.action === "rename")) {
    let node: FolderNode | undefined = root;

    item.file.folderPath.forEach((name, depth) => {
      const key = normalizeTitleKey(name);

      node = node?.children.get(key);

      if (!node) {
        missing.add(item.file.folderPath.slice(0, depth + 1).map(normalizeTitleKey).join("/"));
      }
    });
  }

  return { missing, existingFolders: folders.length };
}

function summarizeAttachments(items: ImportPlanItem[]) {
  return items
    .filter((item) => item.action !== "skip")
    .flatMap((item) =>
      item.file.attachments.map((reference) => ({ path: item.file.path, title: item.finalTitle, reference }))
    );
}

function findUnresolvedTargets(items: ImportPlanItem[], resolvedKeys: ReadonlySet<string>) {
  const unresolved = new Map<string, { target: string; count: number; sources: string[] }>();

  for (const item of items.filter((entry) => entry.action !== "skip")) {
    for (const target of item.file.linkTargets) {
      const key = normalizeTitleKey(target);

      if (resolvedKeys.has(key)) {
        continue;
      }

      const entry = unresolved.get(key) ?? { target, count: 0, sources: [] };

      entry.count += 1;

      if (entry.sources.length < LINK_SOURCES_SHOWN) {
        entry.sources.push(item.finalTitle);
      }

      unresolved.set(key, entry);
    }
  }

  return [...unresolved.values()].sort((a, b) => b.count - a.count).slice(0, REPORT_LIST_MAX);
}

const countActions = (items: ImportPlanItem[]) => ({
  create: items.filter((item) => item.action === "create").length,
  rename: items.filter((item) => item.action === "rename").length,
  append: items.filter((item) => item.action === "append").length,
  skip: items.filter((item) => item.action === "skip").length
});

/** Dry run: reports what a commit would do and writes nothing. */
export async function previewImport(ctx: VaultContext, body: unknown) {
  const request = readImportRequest(body);
  const { items, ignored } = await buildPlan(ctx, request);
  const totals = countActions(items);
  const { missing, existingFolders } = await missingFolderPaths(ctx, items);
  const plannedKeys = new Set(items.flatMap((item) => [item.finalTitleKey, ...item.aliases.map(normalizeTitleKey)]));
  const targetKeys = [...new Set(items.flatMap((item) => item.file.linkTargets.map(normalizeTitleKey)))].filter(
    (key) => !plannedKeys.has(key)
  );
  const resolved = await resolveLinkTargets(ctx, targetKeys.slice(0, 2000));
  const pageCount = await VaultPage.countDocuments({ campaignId: ctx.campaignId }).exec();
  const warnings = [
    ...ignored.map((entry) => ({ path: entry.path, message: entry.ignored })),
    ...items.flatMap((item) => item.warnings.map((message) => ({ path: item.file.path, message })))
  ];

  if (pageCount + totals.create + totals.rename > VAULT_MAX_PAGES) {
    warnings.push({ path: "", message: `The import would exceed the ${VAULT_MAX_PAGES}-page limit and cannot be committed.` });
  }

  if (existingFolders + missing.size > VAULT_MAX_FOLDERS) {
    warnings.push({ path: "", message: `The import would exceed the ${VAULT_MAX_FOLDERS}-folder limit and cannot be committed.` });
  }

  return {
    duplicateStrategy: request.duplicateStrategy,
    totals: { ...totals, ignored: ignored.length, foldersToCreate: missing.size },
    items: items.slice(0, PREVIEW_ITEMS_MAX).map((item) => ({
      path: item.file.path,
      title: item.finalTitle,
      action: item.action,
      reason: item.reason
    })),
    itemsTruncated: items.length > PREVIEW_ITEMS_MAX,
    conflicts: items
      .filter((item) => item.reason && item.action !== "create")
      .slice(0, REPORT_LIST_MAX)
      .map((item) => ({ path: item.file.path, title: item.file.title, action: item.action, reason: item.reason })),
    unresolvedLinks: findUnresolvedTargets(
      items,
      new Set([...plannedKeys, ...resolved.keys()])
    ),
    unresolvedAttachments: summarizeAttachments(items).slice(0, REPORT_LIST_MAX),
    warnings: warnings.slice(0, REPORT_LIST_MAX)
  };
}

async function ensureFolder(
  ctx: VaultContext,
  path: string[],
  cache: Map<string, string | null>,
  counter: { created: number }
) {
  let parentId: string | null = null;

  for (let depth = 0; depth < path.length; depth += 1) {
    const key = path.slice(0, depth + 1).map(normalizeTitleKey).join("/");
    const cached = cache.get(key);

    if (cached !== undefined) {
      parentId = cached;
      continue;
    }

    const folder: { id: string } = await createFolder(ctx, { name: path[depth], parentId });

    counter.created += 1;
    cache.set(key, folder.id);
    parentId = folder.id;
  }

  return parentId;
}

async function seedFolderCache(ctx: VaultContext) {
  const folders = await listFolderList(ctx);
  const byId = new Map(folders.map((folder) => [folder._id.toString(), folder]));
  const cache = new Map<string, string | null>();

  for (const folder of folders) {
    const names: string[] = [];
    let cursor: typeof folder | undefined = folder;

    while (cursor && names.length < 20) {
      names.unshift(normalizeTitleKey(cursor.name));
      cursor = cursor.parentId ? byId.get(cursor.parentId.toString()) : undefined;
    }

    // The first folder with a given path wins when duplicates exist.
    if (!cache.has(names.join("/"))) {
      cache.set(names.join("/"), folder._id.toString());
    }
  }

  return cache;
}

type CommitFailure = { path: string; code: string; message: string };

/**
 * Writes the planned import. MongoDB runs here without multi-document transactions, so a failure on
 * one file does not undo the others: the response lists what was written and what failed, and
 * `complete` is false when anything failed. Repeating the same payload is safe (see duplicate rules).
 */
export async function commitImport(ctx: VaultContext, body: unknown) {
  const request = readImportRequest(body);
  const { items, ignored } = await buildPlan(ctx, request);
  const totals = countActions(items);
  const pageCount = await VaultPage.countDocuments({ campaignId: ctx.campaignId }).exec();
  const { missing, existingFolders } = await missingFolderPaths(ctx, items);

  if (pageCount + totals.create + totals.rename > VAULT_MAX_PAGES) {
    throw new AppError("The import would exceed the vault page limit.", 409, "VAULT_PAGE_LIMIT_REACHED", {
      limit: VAULT_MAX_PAGES
    });
  }

  if (existingFolders + missing.size > VAULT_MAX_FOLDERS) {
    throw new AppError("The import would exceed the vault folder limit.", 409, "VAULT_FOLDER_LIMIT_REACHED", {
      limit: VAULT_MAX_FOLDERS
    });
  }

  const folderCache = await seedFolderCache(ctx);
  const folderCounter = { created: 0 };
  const created: Array<{ id: string; title: string; path: string }> = [];
  const appended: Array<{ id: string; title: string; path: string }> = [];
  const skipped: Array<{ path: string; reason: string }> = ignored.map((entry) => ({
    path: entry.path,
    reason: entry.ignored
  }));
  const failed: CommitFailure[] = [];
  const touched: Types.ObjectId[] = [];
  const warnings: Array<{ path: string; message: string }> = [];

  for (const item of items) {
    const { file } = item;

    for (const message of item.warnings) {
      warnings.push({ path: file.path, message });
    }

    if (item.action === "skip") {
      skipped.push({ path: file.path, reason: item.reason });
      continue;
    }

    try {
      if (item.action === "append") {
        const target = await VaultPage.findOne({
          campaignId: ctx.campaignId,
          archivedAt: null,
          titleKey: item.finalTitleKey
        })
          .lean<VaultPageLean>()
          .exec();

        if (!target) {
          failed.push({ path: file.path, code: "VAULT_PAGE_NOT_FOUND", message: "The page to extend was not found." });
          continue;
        }

        if (target.content.includes(file.body.trim())) {
          skipped.push({ path: file.path, reason: "The existing page already contains this text." });
          continue;
        }

        const separator = target.content.length === 0 ? "" : target.content.endsWith("\n") ? "\n" : "\n\n";
        const page = await updatePage(
          ctx,
          target._id,
          { baseRevision: target.revision, content: `${target.content}${separator}${file.body}` },
          { source: "import" }
        );

        touched.push(target._id);
        appended.push({ id: page.id, title: page.title, path: file.path });
        continue;
      }

      let profile = file.profile;

      if (profile && file.entityType === "session") {
        const result = await dropForeignSessionRefs(ctx, profile as SessionProfile);

        profile = result.profile as Record<string, unknown>;

        if (result.dropped > 0) {
          warnings.push({
            path: file.path,
            message: `${result.dropped} NPC reference(s) point to pages that are not in this campaign and were dropped.`
          });
        }
      }

      const folderId = file.folderPath.length > 0 ? await ensureFolder(ctx, file.folderPath, folderCache, folderCounter) : null;
      const page = await createPage(
        ctx,
        {
          title: item.finalTitle,
          folderId,
          aliases: item.aliases,
          tags: file.tags,
          entityType: file.entityType,
          canonStatus: file.canonStatus,
          properties: file.properties,
          content: file.body,
          ...(profile ? { profile } : {})
        },
        { createdBy: "import" }
      );

      touched.push(new Types.ObjectId(page.id));
      created.push({ id: page.id, title: page.title, path: file.path });
    } catch (error) {
      if (!(error instanceof AppError)) {
        throw error;
      }

      failed.push({ path: file.path, code: error.code, message: error.message });
    }
  }

  // Links are resolved as pages are written (creating a page re-points links that name it), so what is
  // left here is the final report of links that still resolve to nothing.
  const unresolvedRows =
    touched.length > 0
      ? await VaultLink.find({ campaignId: ctx.campaignId, sourcePageId: { $in: touched }, targetPageId: null })
          .select({ targetText: 1, targetKey: 1 })
          .limit(2000)
          .lean<Array<{ targetText: string; targetKey: string }>>()
          .exec()
      : [];
  const unresolved = new Map<string, { target: string; count: number }>();

  for (const row of unresolvedRows) {
    const entry = unresolved.get(row.targetKey) ?? { target: row.targetText, count: 0 };

    entry.count += 1;
    unresolved.set(row.targetKey, entry);
  }

  return {
    complete: failed.length === 0,
    duplicateStrategy: request.duplicateStrategy,
    totals: {
      created: created.length,
      appended: appended.length,
      skipped: skipped.length,
      failed: failed.length,
      foldersCreated: folderCounter.created
    },
    created: created.slice(0, 500),
    appended: appended.slice(0, 500),
    skipped: skipped.slice(0, REPORT_LIST_MAX),
    failed,
    unresolvedLinks: [...unresolved.values()].sort((a, b) => b.count - a.count).slice(0, REPORT_LIST_MAX),
    unresolvedAttachments: summarizeAttachments(items).slice(0, REPORT_LIST_MAX),
    warnings: warnings.slice(0, REPORT_LIST_MAX)
  };
}
