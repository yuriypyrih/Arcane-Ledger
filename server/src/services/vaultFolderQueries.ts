import { VaultFolder, type VaultFolderLean } from "../models/VaultFolder.js";
import type { VaultContext } from "./vaultValidation.js";

export const VAULT_MAX_FOLDER_DEPTH = 12;

export async function listFolderList(ctx: VaultContext) {
  return VaultFolder.find({ campaignId: ctx.campaignId })
    .sort({ sortOrder: 1, name: 1, _id: 1 })
    .lean<VaultFolderLean[]>()
    .exec();
}

export async function listFolderMap(ctx: VaultContext) {
  return new Map((await listFolderList(ctx)).map((folder) => [folder._id.toString(), folder]));
}

/** Folder ids from the root down to `folderId`, using one load of the campaign's folders. */
export function folderPathIds(folders: Map<string, VaultFolderLean>, folderId: string | null) {
  const path: string[] = [];
  let cursor = folderId;

  while (cursor && folders.has(cursor) && path.length <= VAULT_MAX_FOLDER_DEPTH) {
    path.unshift(cursor);
    cursor = folders.get(cursor)?.parentId?.toString() ?? null;
  }

  return path;
}
