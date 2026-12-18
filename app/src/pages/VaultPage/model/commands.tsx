import {
  Archive,
  CalendarCheck,
  Columns2,
  Eye,
  FilePlus,
  FolderPlus,
  History,
  Keyboard,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Pencil,
  Search,
  SquareSplitHorizontal,
  X
} from "lucide-react";
import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import {
  getThemeModePreference,
  updateThemeModePreference
} from "../../../storage/preferences";
import { useVault } from "./VaultContext";

export type KeyBinding = { code: string; alt?: boolean; shift?: boolean; mod?: boolean };

export type VaultCommand = {
  id: string;
  title: string;
  icon?: ReactNode;
  /** Label shown in the palette and the shortcuts list. */
  shortcut?: string;
  keys?: KeyBinding;
  run: () => void;
};

const CODE_CHARACTERS: Record<string, string> = {
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\"
};

function expectedCharacter(code: string) {
  if (code.startsWith("Key")) return code.slice(3).toLowerCase();
  if (code.startsWith("Digit")) return code.slice(5);
  return CODE_CHARACTERS[code] ?? "";
}

function isTextEntry(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function useVaultCommands() {
  const vault = useVault();
  const {
    panels,
    workspace,
    dispatchWorkspace,
    requestExplorer,
    selectedFolderId,
    setExplorerMode,
    setPalette,
    setShortcutsOpen,
    setViewMode,
    setHistoryPageId,
    focusedPageId,
    openDailyNote,
    openGraph,
    closeTab
  } = vault;
  const { leftCollapsed, rightCollapsed, setCollapsed, setDrawer } = panels;

  const togglePanel = useCallback(
    (side: "left" | "right") => {
      // On narrow screens the panels are drawers; on wide ones they collapse.
      if (window.matchMedia("(max-width: 899px)").matches) {
        setDrawer(panels.drawer === side ? null : side);
      } else {
        setCollapsed(side, side === "left" ? !leftCollapsed : !rightCollapsed);
      }
    },
    [leftCollapsed, panels.drawer, rightCollapsed, setCollapsed, setDrawer]
  );

  const stepTab = useCallback(
    (delta: number) => {
      const index = workspace.tabs.findIndex((tab) => tab.key === workspace.active);
      if (workspace.tabs.length === 0) return;
      const next = workspace.tabs[(index + delta + workspace.tabs.length) % workspace.tabs.length]!;
      dispatchWorkspace({ type: "activate", key: next.key });
    },
    [dispatchWorkspace, workspace.active, workspace.tabs]
  );

  const commands = useMemo<VaultCommand[]>(
    () => [
      { id: "new-page", title: "New page", icon: <FilePlus size={14} />, shortcut: "Alt+N", keys: { code: "KeyN", alt: true }, run: () => requestExplorer({ kind: "new-page", parentId: selectedFolderId }) },
      { id: "new-folder", title: "New folder", icon: <FolderPlus size={14} />, shortcut: "Alt+Shift+N", keys: { code: "KeyN", alt: true, shift: true }, run: () => requestExplorer({ kind: "new-folder", parentId: selectedFolderId }) },
      { id: "daily-note", title: "Open today's note", icon: <CalendarCheck size={14} />, shortcut: "Alt+D", keys: { code: "KeyD", alt: true }, run: () => void openDailyNote() },
      { id: "quick-switcher", title: "Go to page (quick switcher)", icon: <Search size={14} />, shortcut: "Alt+O", keys: { code: "KeyO", alt: true }, run: () => setPalette("switcher") },
      { id: "search", title: "Search the vault", icon: <Search size={14} />, shortcut: "Alt+Shift+F", keys: { code: "KeyF", alt: true, shift: true }, run: () => requestExplorer({ kind: "search", q: "", tags: [] }) },
      { id: "graph", title: "Open graph view", icon: <Network size={14} />, shortcut: "Alt+G", keys: { code: "KeyG", alt: true }, run: openGraph },
      { id: "archive", title: "Show archived pages", icon: <Archive size={14} />, run: () => { setExplorerMode("archive"); setCollapsed("left", false); setDrawer("left"); } },
      { id: "toggle-left", title: "Toggle file panel", icon: <PanelLeft size={14} />, shortcut: "Alt+B", keys: { code: "KeyB", alt: true }, run: () => togglePanel("left") },
      { id: "toggle-right", title: "Toggle details panel", icon: <PanelRight size={14} />, shortcut: "Alt+Shift+B", keys: { code: "KeyB", alt: true, shift: true }, run: () => togglePanel("right") },
      { id: "split", title: "Toggle split view", icon: <SquareSplitHorizontal size={14} />, shortcut: "Alt+\\", keys: { code: "Backslash", alt: true }, run: () => {
        if (workspace.split !== null) dispatchWorkspace({ type: "setSplit", key: null });
        else {
          const index = workspace.tabs.findIndex((tab) => tab.key === workspace.active);
          const other = workspace.tabs[(index + 1) % Math.max(1, workspace.tabs.length)];
          if (other && other.key !== workspace.active) dispatchWorkspace({ type: "setSplit", key: other.key });
        }
      } },
      { id: "close-tab", title: "Close tab", icon: <X size={14} />, shortcut: "Alt+W", keys: { code: "KeyW", alt: true }, run: () => workspace.active && closeTab(workspace.active) },
      { id: "next-tab", title: "Next tab", shortcut: "Alt+]", keys: { code: "BracketRight", alt: true }, run: () => stepTab(1) },
      { id: "previous-tab", title: "Previous tab", shortcut: "Alt+[", keys: { code: "BracketLeft", alt: true }, run: () => stepTab(-1) },
      { id: "view-edit", title: "Editor view: edit only", icon: <Pencil size={14} />, run: () => setViewMode("edit") },
      { id: "view-split", title: "Editor view: edit and preview", icon: <Columns2 size={14} />, run: () => setViewMode("split") },
      { id: "view-preview", title: "Editor view: preview only", icon: <Eye size={14} />, run: () => setViewMode("preview") },
      { id: "history", title: "Page history", icon: <History size={14} />, run: () => focusedPageId && setHistoryPageId(focusedPageId) },
      { id: "theme", title: "Switch theme (light/dark)", icon: <Moon size={14} />, run: () => updateThemeModePreference(getThemeModePreference() === "dark" ? "light" : "dark") },
      { id: "shortcuts", title: "Keyboard shortcuts", icon: <Keyboard size={14} />, shortcut: "?", run: () => setShortcutsOpen(true) }
    ],
    [closeTab, dispatchWorkspace, focusedPageId, openDailyNote, openGraph, requestExplorer, selectedFolderId, setCollapsed, setDrawer, setExplorerMode, setHistoryPageId, setPalette, setShortcutsOpen, setViewMode, stepTab, togglePanel, workspace.active, workspace.split, workspace.tabs]
  );

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.isComposing || event.repeat) return;
      const inText = isTextEntry(event.target);

      // Ctrl/Cmd+K works everywhere, like most editors.
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === "KeyK") {
        event.preventDefault();
        setPalette("commands");
        return;
      }

      if (event.key === "?" && !inText && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const command = commands.find(
        (item) => item.keys && item.keys.code === event.code && Boolean(item.keys.shift) === event.shiftKey
      );
      if (!command) return;

      // Option+letter types a symbol on some layouts; never swallow real typing.
      const typed = event.key.length === 1 && event.key.toLowerCase() !== expectedCharacter(event.code);
      if (inText && typed) return;

      event.preventDefault();
      command.run();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [commands, setPalette, setShortcutsOpen]);

  return commands;
}
