import { Link2, Network, Share2, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import clsx from "clsx";
import { useVault } from "../model/VaultContext";
import DetailsPanel from "./DetailsPanel";
import LinksPanel from "./LinksPanel";
import LocalGraphPanel from "./LocalGraphPanel";
import RelationshipsPanel from "./RelationshipsPanel";
import controls from "../vaultControls.module.css";
import styles from "./Sidebar.module.css";

type SidebarTab = "links" | "details" | "relations" | "graph";

const TABS: Array<{ id: SidebarTab; label: string; icon: typeof Link2 }> = [
  { id: "links", label: "Links", icon: Link2 },
  { id: "details", label: "Details", icon: SlidersHorizontal },
  { id: "relations", label: "Relations", icon: Share2 },
  { id: "graph", label: "Local graph", icon: Network }
];

/** Right panel: context for the page in the focused pane. */
function Sidebar() {
  const { focusedPageId, tree } = useVault();
  const [tab, setTab] = useState<SidebarTab>("links");
  const title = focusedPageId ? tree.pagesById.get(focusedPageId)?.title : null;

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const index = TABS.findIndex((item) => item.id === tab);
    const next = TABS[(index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
    setTab(next.id);
    document.getElementById(`vault-sidebar-tab-${next.id}`)?.focus();
  }

  return (
    <div className={styles.sidebar}>
      <div role="tablist" aria-label="Page context" className={styles.tabs}>
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`vault-sidebar-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="vault-sidebar-panel"
            tabIndex={tab === id ? 0 : -1}
            title={label}
            aria-label={label}
            className={clsx(controls.iconButton, tab === id && controls.iconButtonActive)}
            onClick={() => setTab(id)}
            onKeyDown={handleKeyDown}
          >
            <Icon size={15} aria-hidden="true" />
            <span className={styles.tabLabel}>{label}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" id="vault-sidebar-panel" aria-labelledby={`vault-sidebar-tab-${tab}`} className={styles.body}>
        {focusedPageId ? (
          <>
            {title ? <p className={styles.pageName}>{title}</p> : null}
            {tab === "links" ? <LinksPanel key={focusedPageId} pageId={focusedPageId} /> : null}
            {tab === "details" ? <DetailsPanel key={focusedPageId} pageId={focusedPageId} /> : null}
            {tab === "relations" ? <RelationshipsPanel key={focusedPageId} pageId={focusedPageId} /> : null}
            {tab === "graph" ? <LocalGraphPanel key={focusedPageId} pageId={focusedPageId} /> : null}
          </>
        ) : (
          <p className={controls.empty}>Open a page to see its links, properties, relationships and neighborhood.</p>
        )}
      </div>
    </div>
  );
}

export default Sidebar;
