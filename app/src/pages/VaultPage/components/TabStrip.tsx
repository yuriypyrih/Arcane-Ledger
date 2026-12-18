import { Columns2, Network, X } from "lucide-react";
import { useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import clsx from "clsx";
import EntityIcon from "../EntityIcon";
import { useDocumentsVersion } from "../model/useDocument";
import { useVault } from "../model/VaultContext";
import type { VaultTab } from "../model/workspaceState";
import styles from "./TabStrip.module.css";
import controls from "../vaultControls.module.css";

/** Open tabs: reorder by drag, close with the x or middle click, dirty and saving markers. */
function TabStrip() {
  const { workspace, dispatchWorkspace, docs, tree, closeTab } = useVault();
  useDocumentsVersion();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);

  function titleOf(tab: VaultTab) {
    if (tab.kind === "graph") return "Graph";
    return docs.get(tab.pageId)?.draft?.title ?? tree.pagesById.get(tab.pageId)?.title ?? "Page";
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = workspace.tabs.length;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next = workspace.tabs[(index + (event.key === "ArrowRight" ? 1 : count - 1)) % count]!;
      dispatchWorkspace({ type: "activate", key: next.key });
      requestAnimationFrame(() => document.getElementById(`vault-tab-${next.key}`)?.focus());
    } else if (event.key === "Delete" || (event.key === "Backspace" && (event.metaKey || event.ctrlKey))) {
      event.preventDefault();
      closeTab(workspace.tabs[index]!.key);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>, index: number) {
    event.preventDefault();
    if (dragIndex !== null && dragIndex !== index) {
      dispatchWorkspace({ type: "move", from: dragIndex, to: index });
    }
    setDragIndex(null);
    setOverIndex(null);
  }

  function handleAux(event: MouseEvent, key: string) {
    if (event.button === 1) {
      event.preventDefault();
      closeTab(key);
    }
  }

  if (workspace.tabs.length === 0) return <div className={styles.strip} aria-hidden="true" />;

  return (
    <div className={styles.strip}>
      <div ref={stripRef} role="tablist" aria-label="Open pages" className={styles.tabs}>
        {workspace.tabs.map((tab, index) => {
          const isActive = workspace.active === tab.key;
          const isSplit = workspace.split === tab.key;
          const doc = tab.kind === "page" ? docs.get(tab.pageId) : undefined;
          const state = doc?.save;
          const entityType = tab.kind === "page" ? (doc?.draft?.entityType ?? tree.pagesById.get(tab.pageId)?.entityType) : undefined;

          return (
            <div
              key={tab.key}
              className={clsx(styles.tab, isActive && styles.tabActive, isSplit && styles.tabSplit, overIndex === index && dragIndex !== index && styles.tabDropTarget)}
              draggable
              onDragStart={(event) => {
                setDragIndex(index);
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", tab.key);
              }}
              onDragOver={(event) => {
                if (dragIndex === null) return;
                event.preventDefault();
                setOverIndex(index);
              }}
              onDrop={(event) => handleDrop(event, index)}
              onDragEnd={() => {
                setDragIndex(null);
                setOverIndex(null);
              }}
              onMouseDown={(event) => handleAux(event, tab.key)}
            >
              <button
                type="button"
                role="tab"
                id={`vault-tab-${tab.key}`}
                aria-selected={isActive || isSplit}
                aria-controls={`vault-pane-${tab.key}`}
                tabIndex={isActive ? 0 : -1}
                className={styles.tabButton}
                onClick={(event) => {
                  if (event.altKey && workspace.active !== tab.key) dispatchWorkspace({ type: "setSplit", key: tab.key });
                  else dispatchWorkspace({ type: "activate", key: tab.key });
                }}
                onKeyDown={(event) => handleKeyDown(event, index)}
                title={`${titleOf(tab)}${isSplit ? " (side pane)" : ""}. Alt+click opens it to the side.`}
              >
                {tab.kind === "graph" ? <Network size={13} aria-hidden="true" /> : entityType ? <EntityIcon type={entityType} size={13} /> : null}
                <span className={styles.tabTitle}>{titleOf(tab)}</span>
                {state === "saving" ? <span className={styles.dot} data-state="saving" role="img" aria-label="Saving" /> : null}
                {state === "dirty" ? <span className={styles.dot} data-state="dirty" role="img" aria-label="Unsaved changes" /> : null}
                {state === "conflict" || state === "error" || state === "offline" ? (
                  <span className={styles.dot} data-state="problem" role="img" aria-label={state === "conflict" ? "Conflict" : state === "offline" ? "Offline" : "Save failed"} />
                ) : null}
              </button>
              <button
                type="button"
                tabIndex={-1}
                className={styles.closeButton}
                aria-label={`Close ${titleOf(tab)}`}
                onClick={() => closeTab(tab.key)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className={clsx(controls.iconButton, workspace.split !== null && controls.iconButtonActive)}
        aria-pressed={workspace.split !== null}
        title="Split view: show the next tab beside this one (Alt+\)"
        aria-label="Toggle split view"
        disabled={workspace.tabs.length < 2}
        onClick={() => {
          if (workspace.split !== null) dispatchWorkspace({ type: "setSplit", key: null });
          else {
            const index = workspace.tabs.findIndex((tab) => tab.key === workspace.active);
            const other = workspace.tabs[(index + 1) % workspace.tabs.length];
            if (other) dispatchWorkspace({ type: "setSplit", key: other.key });
          }
        }}
      >
        <Columns2 size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

export default TabStrip;
