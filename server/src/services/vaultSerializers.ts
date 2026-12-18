import type { VaultFolderLean } from "../models/VaultFolder.js";
import type {
  VaultCanonStatus,
  VaultCreatedBy,
  VaultEntityType,
  VaultPageLean,
  VaultPropertyValue
} from "../models/VaultPage.js";
import type { VaultRevisionLean, VaultRevisionSource } from "../models/VaultRevision.js";

export type VaultPageSummary = {
  id: string;
  folderId: string | null;
  title: string;
  aliases: string[];
  tags: string[];
  entityType: VaultEntityType;
  canonStatus: VaultCanonStatus;
  gmOnly: boolean;
  revision: number;
  sortOrder: number;
  archivedAt: string | null;
  createdBy: VaultCreatedBy;
  createdAt: string;
  updatedAt: string;
};

export type VaultPageView = VaultPageSummary & {
  properties: Record<string, VaultPropertyValue>;
  profile: Record<string, unknown>;
  content: string;
};

export type VaultFolderView = {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
};

export type VaultRevisionSummary = {
  revision: number;
  title: string;
  source: VaultRevisionSource;
  savedAt: string;
  contentLength: number;
};

export function toPageSummary(page: VaultPageLean): VaultPageSummary {
  return {
    id: page._id.toString(),
    folderId: page.folderId ? page.folderId.toString() : null,
    title: page.title,
    aliases: page.aliases,
    tags: page.tags,
    entityType: page.entityType,
    canonStatus: page.canonStatus,
    gmOnly: page.gmOnly,
    revision: page.revision,
    sortOrder: page.sortOrder,
    archivedAt: page.archivedAt ? page.archivedAt.toISOString() : null,
    createdBy: page.createdBy,
    createdAt: page.createdAt.toISOString(),
    updatedAt: page.updatedAt.toISOString()
  };
}

export function toPageView(page: VaultPageLean): VaultPageView {
  return {
    ...toPageSummary(page),
    properties: page.properties ?? {},
    profile: page.profile ?? {},
    content: page.content
  };
}

export function toFolderView(folder: VaultFolderLean): VaultFolderView {
  return {
    id: folder._id.toString(),
    parentId: folder.parentId ? folder.parentId.toString() : null,
    name: folder.name,
    sortOrder: folder.sortOrder
  };
}

export function toRevisionSummary(revision: VaultRevisionLean): VaultRevisionSummary {
  return {
    revision: revision.revision,
    title: revision.title,
    source: revision.source,
    savedAt: revision.savedAt.toISOString(),
    contentLength: revision.content.length
  };
}
