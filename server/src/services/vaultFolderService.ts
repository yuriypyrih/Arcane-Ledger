import type { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { VaultFolder, type VaultFolderLean } from "../models/VaultFolder.js";
import { VaultPage } from "../models/VaultPage.js";
import { reconcileLinksForPage } from "./vaultLinkService.js";
import { VAULT_MAX_FOLDER_DEPTH, folderPathIds, listFolderList } from "./vaultFolderQueries.js";
import { toFolderView } from "./vaultSerializers.js";
import {
  parseOptionalObjectId,
  readBodyObject,
  readEnum,
  readInteger,
  readQueryString,
  readString,
  type VaultContext
} from "./vaultValidation.js";
import { VAULT_FOLDER_NAME_MAX_LENGTH } from "../models/VaultFolder.js";
import type { VaultPageLean } from "../models/VaultPage.js";

export const VAULT_MAX_FOLDERS = 500;
const SORT_ORDER_LIMIT = 1_000_000;

function folderNotFound() {
  return new AppError("Folder was not found.", 404, "VAULT_FOLDER_NOT_FOUND");
}

export async function listFolders(ctx: VaultContext) {
  return { items: (await listFolderList(ctx)).map(toFolderView) };
}

async function nextFolderSortOrder(ctx: VaultContext, parentId: Types.ObjectId | null) {
  const last = await VaultFolder.findOne({ campaignId: ctx.campaignId, parentId })
    .sort({ sortOrder: -1 })
    .select({ sortOrder: 1 })
    .lean<{ sortOrder: number }>()
    .exec();

  return last ? last.sortOrder + 1 : 0;
}

/** A folder may not become its own ancestor, and the tree has a depth cap. */
function assertParentAllowed(
  folders: Map<string, VaultFolderLean>,
  folderId: string | null,
  parentId: Types.ObjectId | null
) {
  if (!parentId) {
    return;
  }

  if (!folders.has(parentId.toString())) {
    throw folderNotFound();
  }

  const ancestors = folderPathIds(folders, parentId.toString());

  if (folderId && ancestors.includes(folderId)) {
    throw new AppError("A folder cannot be moved into itself.", 409, "VAULT_FOLDER_CYCLE");
  }

  if (ancestors.length >= VAULT_MAX_FOLDER_DEPTH) {
    throw new AppError("Folders are nested too deeply.", 409, "VAULT_FOLDER_TOO_DEEP", {
      limit: VAULT_MAX_FOLDER_DEPTH
    });
  }
}

export async function createFolder(ctx: VaultContext, body: unknown) {
  const input = readBodyObject(body);
  const name = readString(input.name, "name", { max: VAULT_FOLDER_NAME_MAX_LENGTH, min: 1 });
  const parentId = parseOptionalObjectId(input.parentId, "parentId");
  const folders = await listFolderList(ctx);

  if (folders.length >= VAULT_MAX_FOLDERS) {
    throw new AppError("The vault folder limit has been reached.", 409, "VAULT_FOLDER_LIMIT_REACHED", {
      limit: VAULT_MAX_FOLDERS
    });
  }

  assertParentAllowed(new Map(folders.map((folder) => [folder._id.toString(), folder])), null, parentId);

  const folder = await VaultFolder.create({
    campaignId: ctx.campaignId,
    ownerId: ctx.ownerId,
    parentId,
    name,
    sortOrder:
      input.sortOrder === undefined
        ? await nextFolderSortOrder(ctx, parentId)
        : readInteger(input.sortOrder, "sortOrder", { min: -SORT_ORDER_LIMIT, max: SORT_ORDER_LIMIT })
  });

  return toFolderView(folder.toObject() as VaultFolderLean);
}

/** Renames, re-parents and/or reorders a folder. */
export async function updateFolder(ctx: VaultContext, folderId: Types.ObjectId, body: unknown) {
  const input = readBodyObject(body);
  const folders = new Map((await listFolderList(ctx)).map((folder) => [folder._id.toString(), folder]));
  const existing = folders.get(folderId.toString());

  if (!existing) {
    throw folderNotFound();
  }

  const set: Record<string, unknown> = {};

  if (input.name !== undefined) {
    set.name = readString(input.name, "name", { max: VAULT_FOLDER_NAME_MAX_LENGTH, min: 1 });
  }

  if (input.parentId !== undefined) {
    const parentId = parseOptionalObjectId(input.parentId, "parentId");

    assertParentAllowed(folders, folderId.toString(), parentId);
    set.parentId = parentId;

    if (input.sortOrder === undefined) {
      set.sortOrder = await nextFolderSortOrder(ctx, parentId);
    }
  }

  if (input.sortOrder !== undefined) {
    set.sortOrder = readInteger(input.sortOrder, "sortOrder", {
      min: -SORT_ORDER_LIMIT,
      max: SORT_ORDER_LIMIT
    });
  }

  const updated = await VaultFolder.findOneAndUpdate(
    { _id: folderId, campaignId: ctx.campaignId },
    { $set: set },
    { new: true, runValidators: true }
  )
    .lean<VaultFolderLean>()
    .exec();

  if (!updated) {
    throw folderNotFound();
  }

  return toFolderView(updated);
}

function descendantIds(folders: VaultFolderLean[], rootId: string) {
  const ids = [rootId];

  for (let index = 0; index < ids.length; index += 1) {
    for (const folder of folders) {
      if (folder.parentId?.toString() === ids[index]) {
        ids.push(folder._id.toString());
      }
    }
  }

  return ids;
}

/**
 * Deletes a folder. By default it must be empty. `move-to-parent` lifts its folders and pages to
 * the parent; `archive` archives every page inside the subtree and removes the subtree's folders.
 */
export async function deleteFolder(
  ctx: VaultContext,
  folderId: Types.ObjectId,
  query: Record<string, unknown>
) {
  const mode = readEnum(readQueryString(query.mode, "mode", 20) ?? "empty-only", "mode", [
    "empty-only",
    "move-to-parent",
    "archive"
  ] as const);
  const folders = await listFolderList(ctx);
  const existing = folders.find((folder) => folder._id.equals(folderId));

  if (!existing) {
    throw folderNotFound();
  }

  const subtree = descendantIds(folders, folderId.toString());
  const subtreeObjectIds = subtree.map((id) => folders.find((folder) => folder._id.toString() === id)?._id);
  const folderObjectIds = subtreeObjectIds.filter((id): id is Types.ObjectId => id !== undefined);
  const pageCount = await VaultPage.countDocuments({
    campaignId: ctx.campaignId,
    folderId: { $in: folderObjectIds }
  }).exec();

  if (mode === "empty-only" && (subtree.length > 1 || pageCount > 0)) {
    throw new AppError(
      "The folder is not empty. Move its contents or choose how to handle them.",
      409,
      "VAULT_FOLDER_NOT_EMPTY",
      { folders: subtree.length - 1, pages: pageCount }
    );
  }

  if (mode === "move-to-parent") {
    await VaultFolder.updateMany(
      { campaignId: ctx.campaignId, parentId: folderId },
      { $set: { parentId: existing.parentId } }
    ).exec();
    await VaultPage.updateMany(
      { campaignId: ctx.campaignId, folderId },
      { $set: { folderId: existing.parentId } }
    ).exec();
    await VaultFolder.deleteOne({ _id: folderId, campaignId: ctx.campaignId }).exec();

    return { deletedFolders: 1, archivedPages: 0, movedPages: pageCount };
  }

  let archivedPages = 0;

  if (mode === "archive") {
    const pages = await VaultPage.find({
      campaignId: ctx.campaignId,
      folderId: { $in: folderObjectIds },
      archivedAt: null
    })
      .lean<VaultPageLean[]>()
      .exec();

    const archivedAt = new Date();

    // Pages leave the folders that are being removed; live ones are archived, not deleted.
    await VaultPage.updateMany(
      { campaignId: ctx.campaignId, folderId: { $in: folderObjectIds }, archivedAt: null },
      { $set: { archivedAt } }
    ).exec();
    await VaultPage.updateMany(
      { campaignId: ctx.campaignId, folderId: { $in: folderObjectIds } },
      { $set: { folderId: null } }
    ).exec();

    for (const page of pages) {
      await reconcileLinksForPage(ctx, { ...page, archivedAt });
    }

    archivedPages = pages.length;
  }

  await VaultFolder.deleteMany({ campaignId: ctx.campaignId, _id: { $in: folderObjectIds } }).exec();

  return { deletedFolders: folderObjectIds.length, archivedPages, movedPages: 0 };
}
