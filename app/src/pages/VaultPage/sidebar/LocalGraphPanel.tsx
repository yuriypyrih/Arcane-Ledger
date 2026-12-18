import { Network } from "lucide-react";
import GraphCanvas from "../graph/GraphCanvas";
import GraphLegend from "../graph/GraphLegend";
import { useVaultGraph } from "../graph/useVaultGraph";
import { useDocument } from "../model/useDocument";
import { useVault } from "../model/VaultContext";
import { useState } from "react";
import controls from "../vaultControls.module.css";
import styles from "./sidebar.module.css";

/** Neighborhood of the focused page, at a chosen depth. */
function LocalGraphPanel({ pageId }: { pageId: string }) {
  const { campaignId, openPage, openGraph, tree } = useVault();
  const doc = useDocument(pageId);
  const revision = doc?.server?.revision ?? 0;
  const [depth, setDepth] = useState(1);
  const { graph, status, error } = useVaultGraph(campaignId, { mode: "local", pageId, depth, nodeCap: 150 }, true, revision * 1000 + tree.pages.length);

  return (
    <div className={styles.panel}>
      <div className={styles.sectionHead}>
        <label className={styles.fieldLabel}>
          Depth
          <select className={controls.select} aria-label="Local graph depth" value={depth} onChange={(event) => setDepth(Number(event.target.value))}>
            {[1, 2, 3, 4].map((value) => (
              <option key={value} value={value}>
                {value} step{value > 1 ? "s" : ""}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={controls.textButton} onClick={openGraph}>
          <Network size={13} aria-hidden="true" /> Full graph
        </button>
      </div>
      {error ? <p className={controls.error}>{error}</p> : null}
      <div className={styles.graphBox} aria-busy={status === "loading"}>
        {graph && graph.nodes.length > 1 ? <GraphCanvas graph={graph} compact onOpen={(id) => openPage(id)} /> : null}
        {graph && graph.nodes.length <= 1 && status !== "loading" ? <p className={controls.empty}>This page is not connected to others yet.</p> : null}
      </div>
      {graph?.truncated ? <p className={controls.muted}>Showing the first {graph.nodeCap} pages.</p> : null}
      {graph && graph.nodes.length > 1 ? <GraphLegend graph={graph} inline /> : null}
    </div>
  );
}

export default LocalGraphPanel;
