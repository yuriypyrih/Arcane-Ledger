import { Archive, CalendarCheck, FilePlus, FolderPlus, Files, Search } from "lucide-react";
import { useVault, type ExplorerMode } from "../model/VaultContext";
import ArchivePane from "./ArchivePane";
import FileTree from "./FileTree";
import SearchPane from "./SearchPane";
import styles from "./Explorer.module.css";
import controls from "../vaultControls.module.css";
import clsx from "clsx";

const MODES: Array<{ mode: ExplorerMode; label: string; icon: typeof Files }> = [
  { mode: "files", label: "Files", icon: Files },
  { mode: "search", label: "Search", icon: Search },
  { mode: "archive", label: "Archive", icon: Archive }
];

/** Left panel: file tree, full-text search, and the archive. */
function Explorer() {
  const { explorerMode, setExplorerMode, requestExplorer, selectedFolderId, openDailyNote } = useVault();

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const index = MODES.findIndex((item) => item.mode === explorerMode);
    const next = MODES[(index + (event.key === "ArrowRight" ? 1 : MODES.length - 1)) % MODES.length]!;
    setExplorerMode(next.mode);
    document.getElementById(`vault-explorer-tab-${next.mode}`)?.focus();
  }

  return (
    <div className={styles.explorer}>
      <div className={styles.toolbar}>
        <div role="tablist" aria-label="Explorer views" className={styles.tabs}>
          {MODES.map(({ mode, label, icon: Icon }) => (
            <button
              key={mode}
              type="button"
              role="tab"
              id={`vault-explorer-tab-${mode}`}
              aria-selected={explorerMode === mode}
              aria-controls="vault-explorer-panel"
              tabIndex={explorerMode === mode ? 0 : -1}
              title={label}
              aria-label={label}
              className={clsx(controls.iconButton, explorerMode === mode && controls.iconButtonActive)}
              onClick={() => setExplorerMode(mode)}
              onKeyDown={handleTabKeyDown}
            >
              <Icon size={15} aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className={styles.actions}>
          <button type="button" className={controls.iconButton} title="New page (Alt+N)" aria-label="New page" onClick={() => requestExplorer({ kind: "new-page", parentId: selectedFolderId })}>
            <FilePlus size={15} aria-hidden="true" />
          </button>
          <button type="button" className={controls.iconButton} title="New folder" aria-label="New folder" onClick={() => requestExplorer({ kind: "new-folder", parentId: selectedFolderId })}>
            <FolderPlus size={15} aria-hidden="true" />
          </button>
          <button type="button" className={controls.iconButton} title="Today's note (Alt+D)" aria-label="Open today's note" onClick={() => void openDailyNote()}>
            <CalendarCheck size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div role="tabpanel" id="vault-explorer-panel" aria-labelledby={`vault-explorer-tab-${explorerMode}`} className={styles.body}>
        {explorerMode === "files" ? <FileTree /> : null}
        {explorerMode === "search" ? <SearchPane /> : null}
        {explorerMode === "archive" ? <ArchivePane /> : null}
      </div>
    </div>
  );
}

export default Explorer;
