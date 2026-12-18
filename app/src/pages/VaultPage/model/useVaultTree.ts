import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isApiAbortError } from "../../../api/client";
import {
  archiveVaultPage,
  createVaultFolder,
  createVaultPage,
  deleteVaultFolder,
  listVaultFolders,
  listVaultPages,
  moveVaultPage,
  restoreVaultPage,
  updateVaultFolder,
  type CreateVaultPageBody,
  type VaultFolder,
  type VaultFolderDeleteMode,
  type VaultPage,
  type VaultPageSummary
} from "../../../api/vault";
import { buildTitleIndex } from "../markdown/wikiLinks";

const QUIET = { suppressFailureToast: true } as const;
const PAGE_SIZE = 100;

export function toSummary(page: VaultPage): VaultPageSummary {
  const { properties: _properties, profile: _profile, content: _content, ...summary } = page;
  return summary;
}

export type VaultTree = ReturnType<typeof useVaultTree>;

/** Folders and page summaries for the explorer, link resolution, and pickers. */
export function useVaultTree(campaignId: string) {
  const [folders, setFolders] = useState<VaultFolder[]>([]);
  const [pages, setPages] = useState<VaultPageSummary[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const run = ++generation.current;
    setStatus((current) => (current === "ready" ? current : "loading"));

    try {
      const folderResult = await listVaultFolders(campaignId, QUIET);
      const all: VaultPageSummary[] = [];
      let offset = 0;
      let total = 0;

      do {
        const result = await listVaultPages(campaignId, { limit: PAGE_SIZE, offset, sort: "manual" }, QUIET);
        all.push(...result.items);
        total = result.total;
        offset += PAGE_SIZE;
        if (result.items.length === 0) break;
      } while (offset < total);

      if (run !== generation.current) return;
      setFolders(folderResult.items);
      setPages(all);
      setError(null);
      setStatus("ready");
    } catch (caught) {
      if (isApiAbortError(caught) || run !== generation.current) return;
      setError(caught instanceof Error ? caught.message : "The vault could not be loaded.");
      setStatus("error");
    }
  }, [campaignId]);

  useEffect(() => {
    void refresh();
    return () => {
      generation.current += 1;
    };
  }, [refresh]);

  const titleIndex = useMemo(() => buildTitleIndex(pages), [pages]);
  const pagesById = useMemo(() => new Map(pages.map((page) => [page.id, page])), [pages]);
  const foldersById = useMemo(() => new Map(folders.map((folder) => [folder.id, folder])), [folders]);

  const upsertSummary = useCallback((page: VaultPage | VaultPageSummary) => {
    const summary: VaultPageSummary = "content" in page ? toSummary(page) : page;
    setPages((current) => {
      if (summary.archivedAt) return current.filter((item) => item.id !== summary.id);
      const index = current.findIndex((item) => item.id === summary.id);
      if (index === -1) return [...current, summary];
      const next = [...current];
      next[index] = summary;
      return next;
    });
  }, []);

  const createPage = useCallback(
    async (body: CreateVaultPageBody) => {
      const page = await createVaultPage(campaignId, body, QUIET);
      upsertSummary(page);
      return page;
    },
    [campaignId, upsertSummary]
  );

  const createFolder = useCallback(
    async (name: string, parentId: string | null) => {
      const folder = await createVaultFolder(campaignId, { name, parentId }, QUIET);
      setFolders((current) => [...current, folder]);
      return folder;
    },
    [campaignId]
  );

  const patchFolder = useCallback(
    async (folderId: string, body: { name?: string; parentId?: string | null; sortOrder?: number }) => {
      const folder = await updateVaultFolder(campaignId, folderId, body, QUIET);
      setFolders((current) => current.map((item) => (item.id === folder.id ? folder : item)));
      return folder;
    },
    [campaignId]
  );

  const removeFolder = useCallback(
    async (folderId: string, mode: VaultFolderDeleteMode) => {
      const result = await deleteVaultFolder(campaignId, folderId, mode, QUIET);
      await refresh();
      return result;
    },
    [campaignId, refresh]
  );

  const movePage = useCallback(
    async (pageId: string, folderId: string | null, sortOrder?: number) => {
      const page = await moveVaultPage(campaignId, pageId, { folderId, sortOrder }, QUIET);
      upsertSummary(page);
      return page;
    },
    [campaignId, upsertSummary]
  );

  const archivePage = useCallback(
    async (pageId: string) => {
      const page = await archiveVaultPage(campaignId, pageId, QUIET);
      upsertSummary(page);
      return page;
    },
    [campaignId, upsertSummary]
  );

  const restorePage = useCallback(
    async (pageId: string) => {
      const page = await restoreVaultPage(campaignId, pageId, QUIET);
      upsertSummary(page);
      return page;
    },
    [campaignId, upsertSummary]
  );

  return {
    folders,
    pages,
    status,
    error,
    titleIndex,
    pagesById,
    foldersById,
    refresh,
    upsertSummary,
    createPage,
    createFolder,
    patchFolder,
    removeFolder,
    movePage,
    archivePage,
    restorePage
  };
}

export function folderPathOf(
  folderId: string | null,
  foldersById: Map<string, VaultFolder>
): VaultFolder[] {
  const path: VaultFolder[] = [];
  let current = folderId ? foldersById.get(folderId) : undefined;

  while (current && path.length < 20) {
    path.unshift(current);
    current = current.parentId ? foldersById.get(current.parentId) : undefined;
  }

  return path;
}
