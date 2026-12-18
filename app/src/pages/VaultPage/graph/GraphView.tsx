import { useMemo, useState } from "react";
import { VAULT_ENTITY_TYPES, type VaultEntityType } from "../../../api/vault";
import { ENTITY_META } from "../entityMeta";
import { useVault } from "../model/VaultContext";
import { folderPathOf } from "../model/useVaultTree";
import GraphCanvas from "./GraphCanvas";
import GraphLegend from "./GraphLegend";
import { useVaultGraph } from "./useVaultGraph";
import controls from "../vaultControls.module.css";
import styles from "./GraphView.module.css";

const CAPS = [100, 300, 600, 1000];

/** The graph tab: whole-vault or local view with filters, legend and a truncation notice. */
function GraphView() {
  const { campaignId, tree, openPage, focusedPageId, workspace } = useVault();
  const [tagText, setTagText] = useState("");
  const [folderId, setFolderId] = useState("");
  const [entityType, setEntityType] = useState<"" | VaultEntityType>("");
  const [showLinks, setShowLinks] = useState(true);
  const [showRelationships, setShowRelationships] = useState(true);
  const [nodeCap, setNodeCap] = useState(300);
  const [local, setLocal] = useState(false);
  const [depth, setDepth] = useState(2);
  const [reloadKey, setReloadKey] = useState(0);

  // The graph tab itself is never a page, so "local" follows the last page tab in focus.
  const lastPageTab = workspace.tabs.find((tab) => tab.kind === "page" && tab.key === workspace.active) ?? workspace.tabs.find((tab) => tab.kind === "page");
  const localPageId = focusedPageId ?? (lastPageTab?.kind === "page" ? lastPageTab.pageId : null);
  const tags = useMemo(() => tagText.split(/[\s,]+/).map((tag) => tag.replace(/^#/, "").toLowerCase()).filter(Boolean), [tagText]);

  const query = useMemo(
    () => ({
      mode: local && localPageId ? ("local" as const) : ("global" as const),
      pageId: local && localPageId ? localPageId : undefined,
      depth: local ? depth : undefined,
      tags,
      folderId: folderId || undefined,
      entityType: entityType || undefined,
      links: showLinks,
      relationships: showRelationships,
      nodeCap
    }),
    [depth, entityType, folderId, local, localPageId, nodeCap, showLinks, showRelationships, tags]
  );
  const { graph, status, error } = useVaultGraph(campaignId, query, true, reloadKey);

  return (
    <div className={styles.view}>
      <div className={styles.toolbar} role="group" aria-label="Graph filters">
        <input className={controls.input} aria-label="Filter by tags" placeholder="Tags" value={tagText} onChange={(event) => setTagText(event.target.value)} />
        <select className={controls.select} aria-label="Filter by folder" value={folderId} onChange={(event) => setFolderId(event.target.value)}>
          <option value="">All folders</option>
          <option value="root">Top level only</option>
          {tree.folders.map((folder) => (
            <option key={folder.id} value={folder.id}>
              {folderPathOf(folder.id, tree.foldersById).map((item) => item.name).join(" / ")}
            </option>
          ))}
        </select>
        <select className={controls.select} aria-label="Filter by entity type" value={entityType} onChange={(event) => setEntityType(event.target.value as "" | VaultEntityType)}>
          <option value="">Any type</option>
          {VAULT_ENTITY_TYPES.map((type) => (
            <option key={type} value={type}>
              {ENTITY_META[type].label}
            </option>
          ))}
        </select>
        <label className={styles.check}>
          <input type="checkbox" checked={showLinks} onChange={(event) => setShowLinks(event.target.checked)} /> Links
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={showRelationships} onChange={(event) => setShowRelationships(event.target.checked)} /> Relationships
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={local} disabled={!localPageId} onChange={(event) => setLocal(event.target.checked)} /> Local
        </label>
        {local ? (
          <label className={styles.check}>
            Depth
            <select className={controls.select} aria-label="Local graph depth" value={depth} onChange={(event) => setDepth(Number(event.target.value))}>
              {[1, 2, 3, 4].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className={styles.check}>
          Max pages
          <select className={controls.select} aria-label="Maximum pages" value={nodeCap} onChange={(event) => setNodeCap(Number(event.target.value))}>
            {CAPS.map((cap) => (
              <option key={cap} value={cap}>
                {cap}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={controls.textButton} onClick={() => setReloadKey((value) => value + 1)}>
          Refresh
        </button>
      </div>

      {graph?.truncated ? (
        <p className={styles.notice} role="status">
          Showing the first {graph.nodeCap} pages only. Narrow the filters or raise &quot;Max pages&quot; to see more.
        </p>
      ) : null}
      {status === "error" ? <p className={controls.error}>{error}</p> : null}

      <div className={styles.canvas} aria-busy={status === "loading"}>
        {graph && graph.nodes.length > 0 ? <GraphCanvas graph={graph} onOpen={(pageId) => openPage(pageId)} /> : null}
        {graph && graph.nodes.length === 0 && status !== "loading" ? (
          <p className={controls.empty}>No pages match. Link pages with [[wiki links]] or add relationships to grow the graph.</p>
        ) : null}
        {status === "loading" && !graph ? <p className={controls.empty}>Loading graph...</p> : null}
        {graph && graph.nodes.length > 0 ? <GraphLegend graph={graph} /> : null}
      </div>
      {graph ? (
        <p className={styles.counts}>
          {graph.nodes.length} pages, {graph.edges.length} connections. Scroll to zoom, drag the background to pan, drag a page to move it.
        </p>
      ) : null}
    </div>
  );
}

export default GraphView;
