import type { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { VaultFolder } from "../models/VaultFolder.js";
import { VaultLink } from "../models/VaultLink.js";
import {
  VAULT_CANON_STATUSES,
  VAULT_ENTITY_TYPES,
  VaultPage,
  type VaultCreatedBy,
  type VaultPageLean
} from "../models/VaultPage.js";
import type { VaultRevisionSource } from "../models/VaultRevision.js";
import { normalizeTitleKey, replaceWikiLinkTargets } from "../utils/vaultMarkdown.js";
import { indexPageLinks, reconcileLinksForPage } from "./vaultLinkService.js";
import { parsePageFields, parseTitle, type VaultPageFields } from "./vaultPageInput.js";
import { getPageRevision, snapshotPageRevision } from "./vaultRevisionService.js";
import { toPageSummary, toPageView } from "./vaultSerializers.js";
import { assertSessionProfileRefs } from "./vaultSessionProfile.js";
import { VAULT_TEMPLATES } from "./vaultTemplates.js";
import {
  escapeRegExp,
  invalidInput,
  parseOptionalObjectId,
  parseVaultObjectId,
  readBodyObject,
  readEnum,
  readInteger,
  readListQuery,
  readPagination,
  readQueryString,
  normalizeTags,
  type VaultContext
} from "./vaultValidation.js";

export const VAULT_MAX_PAGES = 5000;
const SORT_ORDER_LIMIT = 1_000_000;
const LINK_REWRITE_ATTEMPTS = 3;

export function isDuplicateKeyError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

function titleConflict() {
  return new AppError(
    "Another page in this campaign already uses that title.",
    409,
    "VAULT_TITLE_CONFLICT",
    { field: "title" }
  );
}

export async function findPageOrThrow(ctx: VaultContext, pageId: Types.ObjectId) {
  const page = await VaultPage.findOne({ _id: pageId, campaignId: ctx.campaignId })
    .lean<VaultPageLean>()
    .exec();

  if (!page) {
    throw new AppError("Page was not found.", 404, "VAULT_PAGE_NOT_FOUND");
  }

  return page;
}

export async function assertFolderInCampaign(ctx: VaultContext, folderId: Types.ObjectId | null) {
  if (folderId && !(await VaultFolder.exists({ _id: folderId, campaignId: ctx.campaignId }).exec())) {
    throw new AppError("Folder was not found.", 404, "VAULT_FOLDER_NOT_FOUND");
  }
}

async function nextSortOrder(ctx: VaultContext, folderId: Types.ObjectId | null) {
  const last = await VaultPage.findOne({ campaignId: ctx.campaignId, folderId })
    .sort({ sortOrder: -1 })
    .select({ sortOrder: 1 })
    .lean<{ sortOrder: number }>()
    .exec();

  return last ? last.sortOrder + 1 : 0;
}

export async function createPage(
  ctx: VaultContext,
  body: unknown,
  options: { createdBy?: VaultCreatedBy; source?: VaultRevisionSource } = {}
) {
  const input = readBodyObject(body);
  const fields = parsePageFields(input, null);
  const { title, titleKey } = parseTitle(input.title);
  const entityType = fields.entityType ?? "note";
  const template = input.useTemplate === true ? VAULT_TEMPLATES[entityType] : null;
  const folderId = fields.folderId ?? null;

  await assertFolderInCampaign(ctx, folderId);

  if (entityType === "session" && fields.profile) {
    await assertSessionProfileRefs(ctx, fields.profile);
  }

  if ((await VaultPage.countDocuments({ campaignId: ctx.campaignId }).exec()) >= VAULT_MAX_PAGES) {
    throw new AppError("The vault page limit has been reached.", 409, "VAULT_PAGE_LIMIT_REACHED", {
      limit: VAULT_MAX_PAGES
    });
  }

  let created;

  try {
    created = await VaultPage.create({
      campaignId: ctx.campaignId,
      ownerId: ctx.ownerId,
      folderId,
      title,
      titleKey,
      aliases: fields.aliases ?? [],
      aliasKeys: fields.aliasKeys ?? [],
      tags: fields.tags ?? template?.tags ?? [],
      entityType,
      canonStatus: fields.canonStatus ?? "canon",
      gmOnly: fields.gmOnly ?? true,
      properties: fields.properties ?? {},
      profile: fields.profile ?? template?.profile ?? {},
      content: fields.content ?? template?.content ?? "",
      sortOrder: await nextSortOrder(ctx, folderId),
      createdBy: options.createdBy ?? "user"
    });
  } catch (error) {
    throw isDuplicateKeyError(error) ? titleConflict() : error;
  }

  const page = created.toObject() as VaultPageLean;

  await snapshotPageRevision(ctx, page, options.source ?? options.createdBy ?? "user");
  await reconcileLinksForPage(ctx, page);
  await indexPageLinks(ctx, page._id, page.content);

  return toPageView(page);
}

export async function getPage(ctx: VaultContext, pageId: Types.ObjectId) {
  return toPageView(await findPageOrThrow(ctx, pageId));
}

export async function listPages(ctx: VaultContext, query: Record<string, unknown>) {
  const { limit, offset } = readPagination(query, { defaultLimit: 50, maxLimit: 100 });
  const filter: Record<string, unknown> = { campaignId: ctx.campaignId };
  const folder = readQueryString(query.folderId, "folderId", 24);

  if (folder === "root") {
    filter.folderId = null;
  } else if (folder !== undefined) {
    filter.folderId = parseVaultObjectId(folder, "folderId");
  }

  const entityTypes = readListQuery(query.entityType, "entityType");

  if (entityTypes.length > 0) {
    filter.entityType = {
      $in: entityTypes.map((type) => readEnum(type, "entityType", VAULT_ENTITY_TYPES))
    };
  }

  const canonStatus = readQueryString(query.canonStatus, "canonStatus", 20);

  if (canonStatus !== undefined) {
    filter.canonStatus = readEnum(canonStatus, "canonStatus", VAULT_CANON_STATUSES);
  }

  const tags = readListQuery(query.tags, "tags");

  if (tags.length > 0) {
    filter.tags = { $all: normalizeTags(tags) };
  }

  const archived = readEnum(readQueryString(query.archived, "archived", 10) ?? "exclude", "archived", [
    "exclude",
    "include",
    "only"
  ] as const);

  if (archived === "exclude") {
    filter.archivedAt = null;
  } else if (archived === "only") {
    filter.archivedAt = { $ne: null };
  }

  const titlePrefix = readQueryString(query.titlePrefix, "titlePrefix", 100);

  if (titlePrefix !== undefined) {
    filter.titleKey = { $regex: `^${escapeRegExp(normalizeTitleKey(titlePrefix))}` };
  }

  const sortKey = readEnum(readQueryString(query.sort, "sort", 10) ?? "manual", "sort", [
    "manual",
    "title",
    "updated"
  ] as const);
  const sort: Record<string, 1 | -1> =
    sortKey === "updated"
      ? { updatedAt: -1, _id: 1 }
      : sortKey === "title"
        ? { titleKey: 1, _id: 1 }
        : { sortOrder: 1, titleKey: 1, _id: 1 };

  const [pages, total] = await Promise.all([
    VaultPage.find(filter).sort(sort).skip(offset).limit(limit).lean<VaultPageLean[]>().exec(),
    VaultPage.countDocuments(filter).exec()
  ]);

  return { items: pages.map(toPageSummary), total, limit, offset };
}

function readBaseRevision(input: Record<string, unknown>, required: boolean) {
  if (input.baseRevision === undefined && !required) {
    return null;
  }

  return readInteger(input.baseRevision, "baseRevision", { min: 1, max: 1_000_000_000 });
}

/** Rewrites [[Old title]] links in other pages after a rename; returns how many pages changed. */
async function rewriteInboundLinks(
  ctx: VaultContext,
  page: VaultPageLean,
  oldTitleKey: string
) {
  const sourceIds = await VaultLink.distinct("sourcePageId", {
    campaignId: ctx.campaignId,
    targetPageId: page._id,
    targetKey: oldTitleKey,
    sourcePageId: { $ne: page._id }
  }).exec();
  let rewritten = 0;

  for (const sourceId of sourceIds as Types.ObjectId[]) {
    for (let attempt = 0; attempt < LINK_REWRITE_ATTEMPTS; attempt += 1) {
      const source = await VaultPage.findOne({
        _id: sourceId,
        campaignId: ctx.campaignId,
        archivedAt: null
      })
        .lean<VaultPageLean>()
        .exec();

      if (!source) {
        break;
      }

      const content = replaceWikiLinkTargets(source.content, (link) =>
        link.targetKey === oldTitleKey ? page.title : null
      );

      if (content === source.content) {
        break;
      }

      const updated = await VaultPage.findOneAndUpdate(
        { _id: source._id, campaignId: ctx.campaignId, revision: source.revision },
        { $set: { content }, $inc: { revision: 1 } },
        { new: true }
      )
        .lean<VaultPageLean>()
        .exec();

      if (updated) {
        await snapshotPageRevision(ctx, updated, "user");
        await indexPageLinks(ctx, updated._id, updated.content);
        rewritten += 1;
        break;
      }
    }
  }

  return rewritten;
}

async function saveWithRevisionGuard(
  ctx: VaultContext,
  existing: VaultPageLean,
  baseRevision: number,
  fields: VaultPageFields,
  options: { rewriteLinks: boolean; source: VaultRevisionSource }
) {
  if (existing.archivedAt) {
    throw new AppError("Archived pages must be restored before editing.", 409, "VAULT_PAGE_ARCHIVED");
  }

  const set: Record<string, unknown> = { ...fields };
  const titleChanged = fields.titleKey !== undefined && fields.titleKey !== existing.titleKey;

  if (titleChanged && options.rewriteLinks) {
    // Links inside the page itself that name the old title follow the rename.
    const content = replaceWikiLinkTargets(fields.content ?? existing.content, (link) =>
      link.targetKey === existing.titleKey ? (fields.title ?? existing.title) : null
    );

    if (content !== existing.content) {
      set.content = content;
    }
  }

  const conflict = async () => {
    const current = await findPageOrThrow(ctx, existing._id);

    return new AppError(
      "This page was changed elsewhere. Reload it before saving.",
      409,
      "VAULT_PAGE_CONFLICT",
      { page: toPageView(current) }
    );
  };

  if (existing.revision !== baseRevision) {
    throw await conflict();
  }

  let updated: VaultPageLean | null;

  try {
    updated = await VaultPage.findOneAndUpdate(
      { _id: existing._id, campaignId: ctx.campaignId, revision: baseRevision, archivedAt: null },
      { $set: set, $inc: { revision: 1 } },
      { new: true, runValidators: true }
    )
      .lean<VaultPageLean>()
      .exec();
  } catch (error) {
    throw isDuplicateKeyError(error) ? titleConflict() : error;
  }

  if (!updated) {
    throw await conflict();
  }

  await snapshotPageRevision(ctx, updated, options.source);

  let rewrittenPages = 0;

  if (titleChanged && options.rewriteLinks) {
    rewrittenPages = await rewriteInboundLinks(ctx, updated, existing.titleKey);
  }

  if (
    titleChanged ||
    fields.aliasKeys !== undefined ||
    updated.aliasKeys.join("\n") !== existing.aliasKeys.join("\n")
  ) {
    await reconcileLinksForPage(ctx, updated);
  }

  if (set.content !== undefined) {
    await indexPageLinks(ctx, updated._id, updated.content);
  }

  return { page: updated, rewrittenPages };
}

/** Optimistic-concurrency save: `baseRevision` must match the stored revision or nothing is written. */
export async function updatePage(
  ctx: VaultContext,
  pageId: Types.ObjectId,
  body: unknown,
  options: { source?: VaultRevisionSource } = {}
) {
  const input = readBodyObject(body);
  const baseRevision = readBaseRevision(input, true) as number;
  const existing = await findPageOrThrow(ctx, pageId);
  const fields = parsePageFields(input, existing);

  if (fields.folderId !== undefined) {
    await assertFolderInCampaign(ctx, fields.folderId);
  }

  if ((fields.entityType ?? existing.entityType) === "session" && fields.profile) {
    await assertSessionProfileRefs(ctx, fields.profile);
  }

  const { page } = await saveWithRevisionGuard(ctx, existing, baseRevision, fields, {
    rewriteLinks: input.rewriteLinks === true,
    source: options.source ?? "user"
  });

  return toPageView(page);
}

export async function renamePage(ctx: VaultContext, pageId: Types.ObjectId, body: unknown) {
  const input = readBodyObject(body);
  const baseRevision = readBaseRevision(input, false);
  const existing = await findPageOrThrow(ctx, pageId);
  const fields = parsePageFields({ title: input.title }, existing);

  if (fields.title === undefined) {
    throw invalidInput("title is required.", "title");
  }

  const { page, rewrittenPages } = await saveWithRevisionGuard(
    ctx,
    existing,
    baseRevision ?? existing.revision,
    fields,
    { rewriteLinks: input.rewriteLinks === true, source: "user" }
  );

  return { page: toPageView(page), rewrittenPages };
}

/** Moves a page between folders and orders it among its siblings; does not change its revision. */
export async function movePage(ctx: VaultContext, pageId: Types.ObjectId, body: unknown) {
  const input = readBodyObject(body);
  const existing = await findPageOrThrow(ctx, pageId);
  const baseRevision = readBaseRevision(input, false);

  if (baseRevision !== null && baseRevision !== existing.revision) {
    throw new AppError("This page was changed elsewhere. Reload it before moving.", 409, "VAULT_PAGE_CONFLICT", {
      page: toPageView(existing)
    });
  }

  const folderId =
    input.folderId === undefined ? existing.folderId : parseOptionalObjectId(input.folderId, "folderId");

  await assertFolderInCampaign(ctx, folderId);

  const sortOrder =
    input.sortOrder === undefined
      ? await nextSortOrder(ctx, folderId)
      : readInteger(input.sortOrder, "sortOrder", { min: -SORT_ORDER_LIMIT, max: SORT_ORDER_LIMIT });
  const moved = await VaultPage.findOneAndUpdate(
    { _id: pageId, campaignId: ctx.campaignId },
    { $set: { folderId, sortOrder } },
    { new: true }
  )
    .lean<VaultPageLean>()
    .exec();

  return toPageView(moved ?? existing);
}

export async function archivePage(ctx: VaultContext, pageId: Types.ObjectId) {
  const existing = await findPageOrThrow(ctx, pageId);

  if (existing.archivedAt) {
    return toPageView(existing);
  }

  const archived = await VaultPage.findOneAndUpdate(
    { _id: pageId, campaignId: ctx.campaignId },
    { $set: { archivedAt: new Date() } },
    { new: true }
  )
    .lean<VaultPageLean>()
    .exec();

  if (!archived) {
    throw new AppError("Page was not found.", 404, "VAULT_PAGE_NOT_FOUND");
  }

  await reconcileLinksForPage(ctx, archived);

  return toPageView(archived);
}

export async function restorePage(ctx: VaultContext, pageId: Types.ObjectId) {
  const existing = await findPageOrThrow(ctx, pageId);

  if (!existing.archivedAt) {
    return toPageView(existing);
  }

  let restored: VaultPageLean | null;

  try {
    restored = await VaultPage.findOneAndUpdate(
      { _id: pageId, campaignId: ctx.campaignId },
      { $set: { archivedAt: null } },
      { new: true }
    )
      .lean<VaultPageLean>()
      .exec();
  } catch (error) {
    throw isDuplicateKeyError(error)
      ? new AppError(
          "Another page now uses this title. Rename one of them first.",
          409,
          "VAULT_TITLE_CONFLICT",
          { field: "title" }
        )
      : error;
  }

  if (!restored) {
    throw new AppError("Page was not found.", 404, "VAULT_PAGE_NOT_FOUND");
  }

  await reconcileLinksForPage(ctx, restored);
  await indexPageLinks(ctx, restored._id, restored.content);

  return toPageView(restored);
}

/**
 * Restores a stored revision as a new revision. The stored title is kept out if another live page
 * has taken it since; the content is always restored.
 */
export async function restorePageRevision(
  ctx: VaultContext,
  pageId: Types.ObjectId,
  revision: number,
  body: unknown
) {
  const input = readBodyObject(body ?? {});
  const existing = await findPageOrThrow(ctx, pageId);
  const snapshot = await getPageRevision(ctx, pageId, revision);
  const baseRevision = readBaseRevision(input, false) ?? existing.revision;
  const titleKey = normalizeTitleKey(snapshot.title);
  const titleTaken =
    titleKey !== existing.titleKey &&
    (await VaultPage.exists({
      campaignId: ctx.campaignId,
      titleKey,
      archivedAt: null,
      _id: { $ne: pageId }
    }).exec());
  const fields: VaultPageFields = { content: snapshot.content };

  if (!titleTaken && snapshot.title !== existing.title) {
    Object.assign(fields, parsePageFields({ title: snapshot.title }, existing));
  }

  const { page } = await saveWithRevisionGuard(ctx, existing, baseRevision, fields, {
    rewriteLinks: false,
    source: "restore"
  });

  return toPageView(page);
}

/** Creates the page a broken [[link]] points at, which makes every link to it resolve. */
export async function createPageFromBrokenLink(ctx: VaultContext, body: unknown) {
  const input = readBodyObject(body);
  const targetKey = normalizeTitleKey(
    typeof input.targetKey === "string" ? input.targetKey : ""
  );
  const link = targetKey
    ? await VaultLink.findOne({ campaignId: ctx.campaignId, targetKey, targetPageId: null })
        .select({ targetText: 1 })
        .lean<{ targetText: string }>()
        .exec()
    : null;

  if (!link) {
    throw new AppError("No broken link points at that target.", 404, "VAULT_BROKEN_LINK_NOT_FOUND");
  }

  const entityType = input.entityType === undefined ? "note" : readEnum(input.entityType, "entityType", VAULT_ENTITY_TYPES);
  const page = await createPage(ctx, {
    title: link.targetText,
    entityType,
    folderId: input.folderId ?? null,
    useTemplate: input.useTemplate !== false
  });
  const resolvedLinks = await VaultLink.countDocuments({
    campaignId: ctx.campaignId,
    targetPageId: parseVaultObjectId(page.id, "id")
  }).exec();

  return { page, resolvedLinks };
}
