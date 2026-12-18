import { CalendarCheck, FilePlus, Network, Search } from "lucide-react";
import { useMediaQuery } from "../../../lib/useMediaQuery";
import { MEDIA_QUERIES } from "../../../styles/breakpoints";
import GraphView from "../graph/GraphView";
import { useVault } from "../model/VaultContext";
import type { VaultTab } from "../model/workspaceState";
import PageView from "./PageView";
import TabStrip from "./TabStrip";
import clsx from "clsx";
import controls from "../vaultControls.module.css";
import styles from "./Workspace.module.css";

function Pane({ tab, pane }: { tab: VaultTab; pane: "primary" | "secondary" }) {
  const { dispatchWorkspace, workspace } = useVault();
  const focused = workspace.focusedPane === pane;

  return (
    <section
      role="tabpanel"
      id={`vault-pane-${tab.key}`}
      aria-labelledby={`vault-tab-${tab.key}`}
      className={clsx(styles.pane, workspace.split !== null && focused && styles.paneFocused)}
      onPointerDownCapture={() => !focused && dispatchWorkspace({ type: "focusPane", pane })}
      onFocusCapture={() => !focused && dispatchWorkspace({ type: "focusPane", pane })}
    >
      {tab.kind === "graph" ? <GraphView /> : <PageView key={tab.pageId} pageId={tab.pageId} />}
    </section>
  );
}

/** Center area: tab strip and one or two panes. */
function Workspace() {
  const { workspace, requestExplorer, selectedFolderId, openDailyNote, openGraph, setPalette } = useVault();
  const narrow = useMediaQuery(MEDIA_QUERIES.mdDown);
  const primary = workspace.tabs.find((tab) => tab.key === workspace.active);
  const secondary = !narrow ? workspace.tabs.find((tab) => tab.key === workspace.split) : undefined;

  return (
    <div className={styles.workspace}>
      <TabStrip />
      {primary ? (
        <div className={clsx(styles.panes, secondary && styles.panesSplit)}>
          <Pane tab={primary} pane="primary" />
          {secondary ? <Pane tab={secondary} pane="secondary" /> : null}
        </div>
      ) : (
        <div className={styles.empty}>
          <h2 className={styles.emptyTitle}>Your GM Vault</h2>
          <p className={controls.muted}>Open a page from the file panel, or start something new.</p>
          <div className={styles.emptyActions}>
            <button type="button" className={controls.textButton} onClick={() => requestExplorer({ kind: "new-page", parentId: selectedFolderId })}>
              <FilePlus size={14} aria-hidden="true" /> New page
            </button>
            <button type="button" className={controls.textButton} onClick={() => setPalette("switcher")}>
              <Search size={14} aria-hidden="true" /> Go to page
            </button>
            <button type="button" className={controls.textButton} onClick={() => void openDailyNote()}>
              <CalendarCheck size={14} aria-hidden="true" /> Today&apos;s note
            </button>
            <button type="button" className={controls.textButton} onClick={openGraph}>
              <Network size={14} aria-hidden="true" /> Graph
            </button>
          </div>
          <p className={controls.muted}>Press Ctrl/Cmd+K for every command.</p>
        </div>
      )}
    </div>
  );
}

export default Workspace;
