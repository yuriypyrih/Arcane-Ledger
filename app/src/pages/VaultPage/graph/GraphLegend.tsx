import type { VaultGraph } from "../../../api/vault";
import { ENTITY_META, RELATIONSHIP_LABELS, relationshipColor } from "../entityMeta";
import styles from "./GraphView.module.css";

/** Entity colors for the types in view, and how the two edge kinds are drawn. */
function GraphLegend({ graph, inline = false }: { graph: VaultGraph; inline?: boolean }) {
  const types = [...new Set(graph.nodes.map((node) => node.entityType))];
  const relationTypes = [
    ...new Set(graph.edges.flatMap((edge) => (edge.kind === "relationship" ? [edge.type] : [])))
  ];

  return (
    <div className={inline ? styles.legendInline : styles.legend} aria-label="Graph legend">
      <ul className={styles.legendList} aria-label="Page types">
        {types.map((type) => (
          <li key={type}>
            <span className={styles.swatch} style={{ background: ENTITY_META[type].color }} aria-hidden="true" />
            {ENTITY_META[type].label}
          </li>
        ))}
      </ul>
      <ul className={styles.legendList} aria-label="Edge kinds">
        <li>
          <svg width="22" height="8" aria-hidden="true">
            <line x1="1" y1="4" x2="21" y2="4" stroke="var(--theme-text-muted)" strokeWidth="1.5" strokeDasharray="3 3" />
          </svg>
          Link in text
        </li>
        {relationTypes.length > 0 ? (
          <li>
            <svg width="22" height="8" aria-hidden="true">
              <line x1="1" y1="4" x2="21" y2="4" stroke="var(--theme-text-secondary)" strokeWidth="3" />
            </svg>
            Relationship (color by kind)
          </li>
        ) : null}
        {relationTypes.map((type) => (
          <li key={type}>
            <span className={styles.swatch} style={{ background: relationshipColor(type) }} aria-hidden="true" />
            {RELATIONSHIP_LABELS[type]?.replace(/ (of|in|by)$/, "") ?? type}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default GraphLegend;
