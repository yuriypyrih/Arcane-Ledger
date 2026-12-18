import { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { VAULT_CONTENT_MAX_LENGTH, VaultPage, type VaultPageLean } from "../models/VaultPage.js";
import type { VaultAiChange } from "../models/VaultAiOperation.js";
import { normalizeTitleKey } from "../utils/vaultMarkdown.js";
import { AI_APPEND_MAX, type AiAction, type AiPlan } from "./vaultAiPlan.js";
import { createFolder } from "./vaultFolderService.js";
import { listFolderList } from "./vaultFolderQueries.js";
import { createPage, updatePage } from "./vaultPageService.js";
import { createRelationship } from "./vaultRelationshipService.js";
import type { VaultRelationshipView } from "./vaultRelationshipViews.js";
import { type VaultFolderView, type VaultPageSummary, type VaultPageView } from "./vaultSerializers.js";
import type { VaultContext } from "./vaultValidation.js";

/**
 * Applies a validated plan through the existing vault services. Nothing here trusts model output:
 * pages are found by title/alias in this campaign, restricted to the excerpt the model was shown
 * (plus pages created by this plan), and existing text is only ever appended to.
 */

export const AI_PAGES_CREATED_MAX = 10;
export const AI_FOLDERS_CREATED_MAX = 3;

export type ProposedChange = {
  pageId: string;
  title: string;
  kind: "existing-page-differs" | "append-not-applied";
  reason: string;
  proposed: {
    content?: string;
    append?: string;
    aliases?: string[];
    tags?: string[];
    profile?: Record<string, unknown>;
  };
};

export type SkippedAction = { index: number; type: AiAction["type"]; reason: string };

/** Accumulates as the plan is applied, so a failure part-way still leaves a record of what was written. */
export type ApplyOutcome = {
  changes: VaultAiChange[];
  createdPages: VaultPageSummary[];
  updatedPages: VaultPageSummary[];
  relationships: VaultRelationshipView[];
  createdFolders: VaultFolderView[];
  proposedChanges: ProposedChange[];
  skipped: SkippedAction[];
  /** Existing pages the plan relied on, by id. */
  citations: Map<string, string>;
};

export function emptyOutcome(): ApplyOutcome {
  return {
    changes: [],
    createdPages: [],
    updatedPages: [],
    relationships: [],
    createdFolders: [],
    proposedChanges: [],
    skipped: [],
    citations: new Map()
  };
}

const summaryOf = (view: VaultPageView): VaultPageSummary => {
  const { properties: _properties, profile: _profile, content: _content, ...summary } = view;

  return summary;
};

type FolderEntry = { id: Types.ObjectId; name: string; parentId: Types.ObjectId | null };

export async function applyAiPlan(
  ctx: VaultContext,
  plan: AiPlan,
  note: string,
  contextPageIds: ReadonlySet<string>,
  outcome: ApplyOutcome
) {
  const noteKey = normalizeTitleKey(note);
  const pageCache = new Map<string, VaultPageLean | null>();
  const createdIds = new Set<string>();
  const folders: FolderEntry[] = (await listFolderList(ctx)).map((folder) => ({
    id: folder._id,
    name: folder.name,
    parentId: folder.parentId
  }));
  let foldersCreated = 0;

  const remember = (page: VaultPageLean) => {
    for (const key of [page.titleKey, ...page.aliasKeys]) {
      if (!pageCache.get(key)) {
        pageCache.set(key, page);
      }
    }
  };

  const findLivePage = async (title: string) => {
    const key = normalizeTitleKey(title);

    if (pageCache.has(key)) {
      return pageCache.get(key) ?? null;
    }

    const candidates = await VaultPage.find({
      campaignId: ctx.campaignId,
      archivedAt: null,
      $or: [{ titleKey: key }, { aliasKeys: key }]
    })
      .sort({ createdAt: 1, _id: 1 })
      .lean<VaultPageLean[]>()
      .exec();
    const page = candidates.find((candidate) => candidate.titleKey === key) ?? candidates[0] ?? null;

    pageCache.set(key, page);

    return page;
  };

  /** An existing page the model may act on: one it was shown, or one this plan created. */
  const findActionablePage = async (title: string) => {
    const page = await findLivePage(title);
    const id = page?._id.toString();

    return page && id && (createdIds.has(id) || contextPageIds.has(id)) ? page : null;
  };

  const skip = (index: number, action: AiAction, reason: string) => {
    outcome.skipped.push({ index, type: action.type, reason });
  };

  const cite = (page: VaultPageLean) => {
    if (!createdIds.has(page._id.toString())) {
      outcome.citations.set(page._id.toString(), page.title);
    }
  };

  const findFolder = (name: string | null, parentId: Types.ObjectId | null) =>
    name === null
      ? null
      : (folders.find(
          (folder) =>
            normalizeTitleKey(folder.name) === normalizeTitleKey(name) &&
            (folder.parentId?.toString() ?? null) === (parentId?.toString() ?? null)
        ) ?? null);

  const indexed = plan.actions.map((action, index) => ({ action, index }));
  const phase = (type: AiAction["type"]) =>
    ({ reuse_page: 0, create_folder: 1, create_page: 2, append_to_page: 3, create_relationship: 4 })[type];

  for (const { action, index } of [...indexed].sort((a, b) => phase(a.action.type) - phase(b.action.type) || a.index - b.index)) {
    if (action.type === "reuse_page") {
      const page = await findActionablePage(action.title);

      if (page) {
        cite(page);
      } else {
        skip(index, action, "No such page among the pages provided as context.");
      }
    } else if (action.type === "create_folder") {
      const parent = action.parent === null ? null : findFolder(action.parent, null);

      if (action.parent !== null && !parent) {
        skip(index, action, "The parent folder was not found.");
      } else if (findFolder(action.name, parent?.id ?? null)) {
        skip(index, action, "A folder with that name already exists there; it was reused.");
      } else if (foldersCreated >= AI_FOLDERS_CREATED_MAX) {
        skip(index, action, `At most ${AI_FOLDERS_CREATED_MAX} folders are created per request.`);
      } else {
        try {
          const folder = await createFolder(ctx, { name: action.name, parentId: parent?.id.toString() ?? null });
          const folderId = new Types.ObjectId(folder.id);

          folders.push({ id: folderId, name: folder.name, parentId: parent?.id ?? null });
          foldersCreated += 1;
          outcome.createdFolders.push(folder);
          outcome.changes.push({
            action: "create_folder",
            folderId,
            before: null,
            after: { name: folder.name },
            undone: false
          });
        } catch (error) {
          if (!(error instanceof AppError)) {
            throw error;
          }

          skip(index, action, error.message);
        }
      }
    } else if (action.type === "create_page") {
      const key = normalizeTitleKey(action.title);
      const existing = await findLivePage(action.title);

      if (existing) {
        // Duplicate prevention: the title or an alias already belongs to a page. Reuse it and, if the
        // model had more to say, hand that back as a proposal instead of touching the page.
        cite(existing);
        const proposed = proposalFor(existing, action);

        if (proposed) {
          outcome.proposedChanges.push({
            pageId: existing._id.toString(),
            title: existing.title,
            kind: "existing-page-differs",
            reason: `A page named "${existing.title}" already exists, so it was reused and not changed.`,
            proposed
          });
        }

        skip(index, action, "A page with that title or alias already exists; it was reused.");
        continue;
      }

      const aliasKeys = action.aliases.map(normalizeTitleKey);

      if (![key, ...aliasKeys].some((candidate) => candidate.length > 0 && noteKey.includes(candidate))) {
        skip(index, action, "The page is not mentioned in the note, so it was not created.");
        continue;
      }

      if (createdIds.size >= AI_PAGES_CREATED_MAX) {
        skip(index, action, `At most ${AI_PAGES_CREATED_MAX} pages are created per request.`);
        continue;
      }

      const folder = findFolder(action.folder, null);
      const aliases: string[] = [];

      for (const alias of action.aliases) {
        // An alias that already names another page would make links ambiguous.
        if (!(await findLivePage(alias))) {
          aliases.push(alias);
        }
      }

      try {
        const page = await createPage(
          ctx,
          {
            title: action.title,
            entityType: action.entityType,
            aliases,
            tags: action.tags,
            // "canon" is the GM's call, never the model's.
            canonStatus: action.canonStatus === "canon" ? "speculation" : action.canonStatus,
            properties: { ai_created: true, ai_stub: true },
            content: action.content,
            folderId: folder?.id.toString() ?? null,
            ...(action.profile ? { profile: action.profile } : {})
          },
          { createdBy: "ai" }
        );
        const lean = (await VaultPage.findOne({ _id: page.id, campaignId: ctx.campaignId })
          .lean<VaultPageLean>()
          .exec()) as VaultPageLean;

        remember(lean);
        pageCache.set(key, lean);
        createdIds.add(page.id);
        outcome.createdPages.push(summaryOf(page));
        outcome.changes.push({
          action: "create_page",
          pageId: lean._id,
          before: null,
          after: { title: page.title, revision: page.revision },
          undone: false
        });
      } catch (error) {
        if (!(error instanceof AppError)) {
          throw error;
        }

        skip(index, action, error.message);
      }
    } else if (action.type === "append_to_page") {
      const page = await findActionablePage(action.title);

      if (!page) {
        skip(index, action, "No such page among the pages provided as context.");
        continue;
      }

      if (createdIds.has(page._id.toString())) {
        skip(index, action, "The page was created by this request; its content was not extended.");
        continue;
      }

      const separator = page.content.length === 0 ? "" : page.content.endsWith("\n") ? "\n" : "\n\n";
      const appended = `${separator}> *Added by Quick Capture (unverified)*\n\n${action.markdown.trim()}\n`;

      if (page.content.length + appended.length > VAULT_CONTENT_MAX_LENGTH || action.markdown.length > AI_APPEND_MAX) {
        skip(index, action, "The addition would exceed the page size limit.");
        continue;
      }

      try {
        const updated = await updatePage(
          ctx,
          page._id,
          { baseRevision: page.revision, content: page.content + appended },
          { source: "ai" }
        );

        cite(page);
        pageCache.delete(normalizeTitleKey(action.title));
        outcome.updatedPages.push(summaryOf(updated));
        outcome.changes.push({
          action: "append_to_page",
          pageId: page._id,
          before: { revision: page.revision, contentLength: page.content.length },
          after: { revision: updated.revision, appended },
          undone: false
        });
      } catch (error) {
        if (!(error instanceof AppError)) {
          throw error;
        }

        cite(page);
        outcome.proposedChanges.push({
          pageId: page._id.toString(),
          title: page.title,
          kind: "append-not-applied",
          reason: `${error.message} Nothing was written to this page.`,
          proposed: { append: action.markdown }
        });
        skip(index, action, error.message);
      }
    } else {
      const from = await findActionablePage(action.from);
      const to = await findActionablePage(action.to);

      if (!from || !to) {
        skip(index, action, "A relationship end is not among the pages provided as context or created here.");
        continue;
      }

      try {
        const created = await createRelationship(
          ctx,
          {
            fromPageId: from._id.toString(),
            toPageId: to._id.toString(),
            type: action.relType,
            label: action.label,
            notes: action.notes,
            canonStatus: "speculation"
          },
          { createdBy: "ai" }
        );
        const view = created as VaultRelationshipView;

        cite(from);
        cite(to);
        outcome.relationships.push(view);
        outcome.changes.push({
          action: "create_relationship",
          relationshipId: new Types.ObjectId(view.id),
          before: null,
          after: { fromPageId: view.fromPageId, toPageId: view.toPageId, type: view.storedType, updatedAt: view.updatedAt },
          undone: false
        });
      } catch (error) {
        if (!(error instanceof AppError)) {
          throw error;
        }

        skip(
          index,
          action,
          error.code === "VAULT_RELATIONSHIP_EXISTS" ? "These pages are already related; nothing was added." : error.message
        );
      }
    }
  }
}

/** What the model wanted to say about an existing page that the page does not already say. */
function proposalFor(existing: VaultPageLean, action: Extract<AiAction, { type: "create_page" }>) {
  const proposed: ProposedChange["proposed"] = {};
  const content = action.content.trim();
  const known = new Set([existing.titleKey, ...existing.aliasKeys]);
  const aliases = action.aliases.filter((alias) => !known.has(normalizeTitleKey(alias)));
  const tags = action.tags
    .map((tag) => tag.replace(/^#/, "").toLowerCase())
    .filter((tag) => !existing.tags.includes(tag));

  if (content && !existing.content.includes(content)) {
    proposed.content = content;
  }

  if (aliases.length > 0) {
    proposed.aliases = aliases;
  }

  if (tags.length > 0) {
    proposed.tags = tags;
  }

  if (action.profile && JSON.stringify(action.profile) !== JSON.stringify(existing.profile)) {
    proposed.profile = action.profile;
  }

  return Object.keys(proposed).length > 0 ? proposed : null;
}
