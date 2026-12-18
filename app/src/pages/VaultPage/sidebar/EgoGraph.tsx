import type { VaultRelationshipView } from "../../../api/vault";
import { ENTITY_META, relationshipColor, RELATIONSHIP_LABELS } from "../entityMeta";
import styles from "./sidebar.module.css";

type EgoGraphProps = {
  title: string;
  entityColor: string;
  relationships: VaultRelationshipView[];
  onOpen: (pageId: string) => void;
};

const WIDTH = 300;
const HEIGHT = 230;
const MAX_NODES = 14;

/** The page in the middle, everyone it is related to around it, edges colored by kind. */
function EgoGraph({ title, entityColor, relationships, onOpen }: EgoGraphProps) {
  const shown = relationships.slice(0, MAX_NODES);
  const hidden = relationships.length - shown.length;
  const cx = WIDTH / 2;
  const cy = HEIGHT / 2;
  const rx = WIDTH / 2 - 46;
  const ry = HEIGHT / 2 - 28;
  const kinds = [...new Set(shown.map((item) => item.type))];

  return (
    <div>
      <svg className={styles.ego} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label={`Relationships of ${title}`}>
        {shown.map((item, index) => {
          const angle = (index / shown.length) * Math.PI * 2 - Math.PI / 2;
          const x = cx + Math.cos(angle) * rx;
          const y = cy + Math.sin(angle) * ry;
          const color = relationshipColor(item.type);
          const label = item.type === "custom" ? item.label || "Related" : (RELATIONSHIP_LABELS[item.type] ?? item.type);
          return (
            <g key={item.id}>
              <line x1={cx} y1={cy} x2={x} y2={y} stroke={color} strokeWidth={2.2} strokeLinecap="round">
                <title>{label}</title>
              </line>
              <g
                className={styles.egoNode}
                role="button"
                tabIndex={0}
                aria-label={`${label} ${item.otherPage.title}. Open page.`}
                onClick={() => onOpen(item.otherPage.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onOpen(item.otherPage.id);
                  }
                }}
              >
                <circle cx={x} cy={y} r={9} fill={ENTITY_META[item.otherPage.entityType].color} stroke={color} strokeWidth={2.5} />
                <text x={x} y={y + 21} textAnchor="middle" className={styles.egoLabel}>
                  {item.otherPage.title.length > 18 ? `${item.otherPage.title.slice(0, 17)}...` : item.otherPage.title}
                </text>
              </g>
            </g>
          );
        })}
        <circle cx={cx} cy={cy} r={13} fill={entityColor} stroke="var(--theme-text-primary)" strokeWidth={2.5} />
        <text x={cx} y={cy + 27} textAnchor="middle" className={styles.egoLabel} fontWeight="700">
          {title.length > 22 ? `${title.slice(0, 21)}...` : title}
        </text>
      </svg>
      <ul aria-label="Relationship colors" style={{ display: "flex", flexWrap: "wrap", gap: "0.15rem 0.6rem", margin: "0.3rem 0 0", padding: 0, listStyle: "none", fontSize: "0.72rem" }}>
        {kinds.map((kind) => (
          <li key={kind} style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
            <span style={{ width: 10, height: 3, background: relationshipColor(kind), borderRadius: 2 }} aria-hidden="true" />
            {(RELATIONSHIP_LABELS[kind] ?? kind).replace(/ (of|in|by)$/, "")}
          </li>
        ))}
        {hidden > 0 ? <li>+{hidden} more in the list</li> : null}
      </ul>
    </div>
  );
}

export default EgoGraph;
