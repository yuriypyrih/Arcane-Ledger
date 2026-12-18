import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode
} from "react";
import { listVaultTemplates, openVaultDailyNote, type VaultEntityType, type VaultTemplate } from "../../../api/vault";
import { showToast, useAppDispatch } from "../../../store";
import { VaultDocumentStore } from "./documentStore";
import { readPref, writePref } from "./localPrefs";
import { usePanels, type PanelsApi } from "./usePanels";
import { useVaultTree, type VaultTree } from "./useVaultTree";
import {
  emptyWorkspace,
  GRAPH_TAB,
  pageTab,
  sanitizeWorkspace,
  workspaceReducer,
  type WorkspaceAction,
  type WorkspaceState
} from "./workspaceState";

export type ExplorerMode = "files" | "search" | "archive";
export type PaletteMode = "commands" | "switcher";
export type ExplorerRequest =
  | { nonce: number; kind: "new-page" | "new-folder"; parentId: string | null }
  | { nonce: number; kind: "search"; q: string; tags: string[] };

export type ViewMode = "edit" | "split" | "preview";

type VaultContextValue = {
  campaignId: string;
  docs: VaultDocumentStore;
  tree: VaultTree;
  workspace: WorkspaceState;
  dispatchWorkspace: (action: WorkspaceAction) => void;
  panels: PanelsApi;
  templates: VaultTemplate[];
  explorerMode: ExplorerMode;
  setExplorerMode: (mode: ExplorerMode) => void;
  explorerRequest: ExplorerRequest | null;
  requestExplorer: (request: DistributiveOmit<ExplorerRequest, "nonce">) => void;
  selectedFolderId: string | null;
  setSelectedFolderId: (folderId: string | null) => void;
  palette: PaletteMode | null;
  setPalette: (mode: PaletteMode | null) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  historyPageId: string | null;
  setHistoryPageId: (pageId: string | null) => void;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  notify: (text: string, type?: "info" | "success" | "warning" | "error") => void;
  openPage: (pageId: string, options?: { side?: boolean }) => void;
  openGraph: () => void;
  closeTab: (key: string) => void;
  createPageAndOpen: (input: {
    title: string;
    folderId?: string | null;
    entityType?: VaultEntityType;
  }) => Promise<void>;
  openDailyNote: () => Promise<void>;
  /** The page the right sidebar describes: the focused pane's page tab. */
  focusedPageId: string | null;
};

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;

const VaultContext = createContext<VaultContextValue | null>(null);

export function useVault(): VaultContextValue {
  const value = useContext(VaultContext);
  if (!value) throw new Error("useVault must be used inside VaultProvider.");
  return value;
}

function localDate() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function isViewMode(value: unknown): value is ViewMode {
  return value === "edit" || value === "split" || value === "preview";
}

/** Module-wide so request numbers keep rising across remounts (panes ignore numbers they consumed). */
let requestCounter = 0;

const VIEW_MODE_KEY = "arcane-ledger:vault:view-mode";

export function VaultProvider({ campaignId, children }: { campaignId: string; children: ReactNode }) {
  const reduxDispatch = useAppDispatch();
  const tree = useVaultTree(campaignId);
  const panels = usePanels();
  const { setCollapsed: setPanelCollapsed, setDrawer: setPanelDrawer } = panels;
  const workspaceKey = `arcane-ledger:vault:${campaignId}:workspace`;
  const [workspace, dispatchWorkspace] = useReducer(workspaceReducer, emptyWorkspace, () => {
    const stored = readPref<WorkspaceState | null>(workspaceKey, null, (value): value is WorkspaceState => value !== undefined);
    return sanitizeWorkspace(stored) ?? emptyWorkspace;
  });
  const [templates, setTemplates] = useState<VaultTemplate[]>([]);
  const [explorerMode, setExplorerMode] = useState<ExplorerMode>("files");
  const [explorerRequest, setExplorerRequest] = useState<ExplorerRequest | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [palette, setPalette] = useState<PaletteMode | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [historyPageId, setHistoryPageId] = useState<string | null>(null);
  const [viewMode, setViewModeState] = useState<ViewMode>(() => readPref<ViewMode>(VIEW_MODE_KEY, "split", isViewMode));

  const notify = useCallback(
    (text: string, type: "info" | "success" | "warning" | "error" = "info") => {
      reduxDispatch(showToast({ text, type }));
    },
    [reduxDispatch]
  );

  const upsertSummary = tree.upsertSummary;
  const docs = useMemo(
    () =>
      new VaultDocumentStore({
        campaignId,
        onPageSaved: upsertSummary,
        onNotice: (notice) => reduxDispatch(showToast({ text: notice.text, type: notice.type }))
      }),
    [campaignId, reduxDispatch, upsertSummary]
  );

  useEffect(() => {
    return () => {
      docs.flushAll();
      docs.dispose();
    };
  }, [docs]);

  useEffect(() => {
    writePref(workspaceKey, {
      tabs: workspace.tabs.map((tab) => tab.key),
      active: workspace.active,
      split: workspace.split
    });
  }, [workspace, workspaceKey]);

  useEffect(() => {
    let cancelled = false;
    listVaultTemplates(campaignId, { suppressFailureToast: true })
      .then((result) => {
        if (!cancelled) setTemplates(result.items);
      })
      .catch(() => {
        // Templates only label the entity-type choices; creating pages works without them.
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId]);

  const setViewMode = useCallback((mode: ViewMode) => {
    setViewModeState(mode);
    writePref(VIEW_MODE_KEY, mode);
  }, []);

  const requestExplorer = useCallback((request: DistributiveOmit<ExplorerRequest, "nonce">) => {
    requestCounter += 1;
    setExplorerRequest({ ...request, nonce: requestCounter } as ExplorerRequest);
    setExplorerMode(request.kind === "search" ? "search" : "files");
    setPanelCollapsed("left", false);
    setPanelDrawer("left");
  }, [setPanelCollapsed, setPanelDrawer]);

  const openPage = useCallback((pageId: string, options?: { side?: boolean }) => {
    dispatchWorkspace({ type: "open", tab: pageTab(pageId), side: options?.side });
    setPanelDrawer(null);
    void docs.load(pageId);
  }, [docs, setPanelDrawer]);

  const openGraph = useCallback(() => {
    dispatchWorkspace({ type: "open", tab: GRAPH_TAB });
    setPanelDrawer(null);
  }, [setPanelDrawer]);

  const closeTab = useCallback(
    (key: string) => {
      if (key !== "graph") void docs.flush(key);
      dispatchWorkspace({ type: "close", key });
    },
    [docs]
  );

  const createPageAndOpen = useCallback(
    async (input: { title: string; folderId?: string | null; entityType?: VaultEntityType }) => {
      try {
        const page = await tree.createPage({
          title: input.title,
          folderId: input.folderId ?? null,
          entityType: input.entityType ?? "note",
          useTemplate: true
        });
        docs.adopt(page);
        openPage(page.id);
      } catch (error) {
        notify(error instanceof Error ? error.message : "The page could not be created.", "error");
      }
    },
    [docs, notify, openPage, tree]
  );

  const openDailyNote = useCallback(async () => {
    try {
      const result = await openVaultDailyNote(campaignId, { date: localDate() }, { suppressFailureToast: true });
      tree.upsertSummary(result.page);
      docs.adopt(result.page);
      openPage(result.page.id);
      if (result.created) notify("Created today's note.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "The daily note could not be opened.", "error");
    }
  }, [campaignId, docs, notify, openPage, tree]);

  const focusedKey = workspace.focusedPane === "secondary" && workspace.split ? workspace.split : workspace.active;
  const focusedTab = workspace.tabs.find((tab) => tab.key === focusedKey);
  const focusedPageId = focusedTab?.kind === "page" ? focusedTab.pageId : null;

  // Reopen restored tabs' documents once.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    for (const tab of workspace.tabs) {
      if (tab.kind === "page") void docs.load(tab.pageId);
    }
  }, [docs, workspace.tabs]);

  const value: VaultContextValue = {
    campaignId,
    docs,
    tree,
    workspace,
    dispatchWorkspace,
    panels,
    templates,
    explorerMode,
    setExplorerMode,
    explorerRequest,
    requestExplorer,
    selectedFolderId,
    setSelectedFolderId,
    palette,
    setPalette,
    shortcutsOpen,
    setShortcutsOpen,
    historyPageId,
    setHistoryPageId,
    viewMode,
    setViewMode,
    notify,
    openPage,
    openGraph,
    closeTab,
    createPageAndOpen,
    openDailyNote,
    focusedPageId
  };

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}
