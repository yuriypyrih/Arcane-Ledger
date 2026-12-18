import { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { VaultAiOperation, type VaultAiOperationLean } from "../models/VaultAiOperation.js";
import { VaultFolder } from "../models/VaultFolder.js";
import { VaultPage, type VaultPageLean } from "../models/VaultPage.js";
import { VaultRelationship } from "../models/VaultRelationship.js";
import { deleteFolder } from "./vaultFolderService.js";
import { archivePage, updatePage } from "./vaultPageService.js";
import { deleteRelationship } from "./vaultRelationshipService.js";
import {
  hasUndoConflict,
  planUndo,
  type UndoState,
  type UndoStep
} from "./vaultAiUndoPlan.js";
import { parseVaultObjectId, type VaultContext } from "./vaultValidation.js";

const ids = (values: Array<Types.ObjectId | undefined>) => values.filter((id): id is Types.ObjectId => !!id);

async function loadUndoState(ctx: VaultContext, operation: VaultAiOperationLean): Promise<UndoState> {
  const pending = operation.changes.filter((change) => !change.undone);
  const pageIds = ids(pending.map((change) => change.pageId));
  const relationshipIds = ids(pending.map((change) => change.relationshipId));
  const folderIds = ids(pending.map((change) => change.folderId));
  const createdPageIds = ids(pending.filter((change) => change.action === "create_page").map((change) => change.pageId));
  const [pages, relationships, folders] = await Promise.all([
    VaultPage.find({ campaignId: ctx.campaignId, _id: { $in: pageIds } })
      .lean<VaultPageLean[]>()
      .exec(),
    VaultRelationship.find({ campaignId: ctx.campaignId, _id: { $in: relationshipIds } })
      .select({ updatedAt: 1 })
      .lean<Array<{ _id: Types.ObjectId; updatedAt: Date }>>()
      .exec(),
    VaultFolder.find({ campaignId: ctx.campaignId, _id: { $in: folderIds } })
      .select({ _id: 1 })
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec()
  ]);
  const state: UndoState = { pages: new Map(), relationships: new Map(), folders: new Map() };

  for (const id of pageIds) {
    const page = pages.find((entry) => entry._id.equals(id));

    state.pages.set(
      id.toString(),
      page ? { revision: page.revision, archived: page.archivedAt !== null, content: page.content } : null
    );
  }

  for (const id of relationshipIds) {
    const relationship = relationships.find((entry) => entry._id.equals(id));

    state.relationships.set(id.toString(), relationship ? { updatedAt: relationship.updatedAt.toISOString() } : null);
  }

  for (const id of folderIds) {
    if (!folders.some((entry) => entry._id.equals(id))) {
      state.folders.set(id.toString(), null);
      continue;
    }

    // Pages this same undo is about to archive do not keep the folder alive.
    const [childFolders, livePages] = await Promise.all([
      VaultFolder.countDocuments({ campaignId: ctx.campaignId, parentId: id }).exec(),
      VaultPage.countDocuments({
        campaignId: ctx.campaignId,
        folderId: id,
        archivedAt: null,
        _id: { $nin: createdPageIds }
      }).exec()
    ]);

    state.folders.set(id.toString(), { childFolders, livePages });
  }

  return state;
}

async function revertStep(ctx: VaultContext, operation: VaultAiOperationLean, step: UndoStep) {
  const change = operation.changes[step.index];

  if (!change) {
    return;
  }

  if (step.action === "create_page" && change.pageId) {
    await archivePage(ctx, change.pageId);
  } else if (step.action === "append_to_page" && change.pageId) {
    const page = await VaultPage.findOne({ _id: change.pageId, campaignId: ctx.campaignId })
      .lean<VaultPageLean>()
      .exec();

    if (!page) {
      return;
    }

    // Guarded by the revision read just now: a concurrent edit makes this throw rather than overwrite.
    await updatePage(
      ctx,
      change.pageId,
      { baseRevision: page.revision, content: page.content.slice(0, Number(change.before?.contentLength)) },
      { source: "ai" }
    );
  } else if (step.action === "create_relationship" && change.relationshipId) {
    await deleteRelationship(ctx, change.relationshipId);
  } else if (step.action === "create_folder" && change.folderId) {
    await deleteFolder(ctx, change.folderId, { mode: "move-to-parent" });
  }
}

export type UndoResult = {
  operationId: string;
  status: "undone";
  results: Array<Omit<UndoStep, "verdict"> & { result: UndoStep["verdict"] | "reverted" | "failed" }>;
};

/**
 * Reverses an operation's writes. All-or-nothing preflight: if any change cannot be reversed safely
 * (edited since, archived, ...) nothing is touched and a 409 lists every change. Reverted changes are
 * flagged on the record, so a retry after a mid-way failure continues where it stopped.
 */
export async function undoAiOperation(ctx: VaultContext, operationIdText: string): Promise<UndoResult> {
  const operationId = parseVaultObjectId(operationIdText, "operationId");
  const operation = await VaultAiOperation.findOne({
    _id: operationId,
    campaignId: ctx.campaignId,
    ownerId: ctx.ownerId
  })
    .lean<VaultAiOperationLean>()
    .exec();

  if (!operation) {
    throw new AppError("AI operation was not found.", 404, "AI_OPERATION_NOT_FOUND");
  }

  if (operation.changes.length === 0) {
    throw new AppError("This operation wrote nothing, so there is nothing to undo.", 409, "AI_NOTHING_TO_UNDO");
  }

  if (operation.status === "undone") {
    return { operationId: operation._id.toString(), status: "undone", results: [] };
  }

  const steps = planUndo(operation.changes, await loadUndoState(ctx, operation));

  if (hasUndoConflict(steps)) {
    throw new AppError(
      "Some changes were edited after Quick Capture wrote them, so nothing was undone. Review the listed changes first.",
      409,
      "AI_UNDO_CONFLICT",
      {
        results: steps.map(({ verdict, ...step }) => ({ ...step, result: verdict }))
      }
    );
  }

  const results: UndoResult["results"] = [];
  let failed = false;

  for (const { verdict, ...step } of steps) {
    if (failed) {
      results.push({ ...step, result: "failed", reason: "Not attempted because an earlier change failed." });
      continue;
    }

    if (verdict !== "revert") {
      results.push({ ...step, result: verdict });

      if (verdict === "already-gone" || verdict === "kept") {
        await markUndone(operation._id, step.index);
      }

      continue;
    }

    try {
      await revertStep(ctx, operation, { ...step, verdict });
      await markUndone(operation._id, step.index);
      results.push({ ...step, result: "reverted" });
    } catch (error) {
      failed = true;
      results.push({
        ...step,
        result: "failed",
        reason: error instanceof AppError ? error.message : "The change could not be reverted."
      });
    }
  }

  if (failed) {
    throw new AppError(
      "Undo stopped part-way. The changes already reverted are marked; run undo again to continue.",
      409,
      "AI_UNDO_INCOMPLETE",
      { results }
    );
  }

  await VaultAiOperation.updateOne({ _id: operation._id }, { $set: { status: "undone" } }).exec();

  return { operationId: operation._id.toString(), status: "undone", results };
}

async function markUndone(operationId: Types.ObjectId, index: number) {
  await VaultAiOperation.updateOne(
    { _id: operationId },
    { $set: { [`changes.${index}.undone`]: true } }
  ).exec();
}
