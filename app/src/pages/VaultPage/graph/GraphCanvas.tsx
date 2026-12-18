import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import type { VaultGraph } from "../../../api/vault";
import { ENTITY_META, relationshipColor } from "../entityMeta";
import { ForceSimulation, type SimLink } from "./forceLayout";
import styles from "./GraphCanvas.module.css";

type GraphCanvasProps = {
  graph: VaultGraph;
  onOpen: (pageId: string) => void;
  /** Smaller labels and no zoom hint, for the sidebar. */
  compact?: boolean;
};

type Transform = { x: number; y: number; k: number };

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;

/**
 * SVG graph with pan, zoom, node dragging and neighbour highlight. Positions are written straight
 * to the DOM from the simulation loop, so hovering or filtering never restarts the layout.
 */
function GraphCanvas({ graph, onOpen, compact = false }: GraphCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const viewportRef = useRef<SVGGElement>(null);
  const nodeRefs = useRef(new Map<string, SVGGElement>());
  const edgeRefs = useRef(new Map<string, SVGLineElement>());
  const transformRef = useRef<Transform>({ x: 0, y: 0, k: 1 });
  const simRef = useRef<ForceSimulation | null>(null);
  const frameRef = useRef<number | null>(null);
  const dragRef = useRef<
    | { kind: "pan"; startX: number; startY: number; originX: number; originY: number }
    | { kind: "node"; id: string; moved: boolean; startX: number; startY: number }
    | null
  >(null);
  const [hover, setHover] = useState<string | null>(null);
  const [zoomLabel, setZoomLabel] = useState(1);

  const indexById = useMemo(() => new Map(graph.nodes.map((node, index) => [node.id, index])), [graph.nodes]);
  const neighbors = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const edge of graph.edges) {
      if (!map.has(edge.source)) map.set(edge.source, new Set());
      if (!map.has(edge.target)) map.set(edge.target, new Set());
      map.get(edge.source)!.add(edge.target);
      map.get(edge.target)!.add(edge.source);
    }
    return map;
  }, [graph.edges]);
  const degree = useMemo(() => new Map([...neighbors].map(([id, set]) => [id, set.size])), [neighbors]);

  function applyTransform() {
    const { x, y, k } = transformRef.current;
    viewportRef.current?.setAttribute("transform", `translate(${x} ${y}) scale(${k})`);
  }

  function paint() {
    const sim = simRef.current;
    if (!sim) return;
    for (const node of sim.nodes) {
      nodeRefs.current.get(node.id)?.setAttribute("transform", `translate(${node.x.toFixed(1)} ${node.y.toFixed(1)})`);
    }
    for (const edge of graph.edges) {
      const source = indexById.get(edge.source);
      const target = indexById.get(edge.target);
      const line = edgeRefs.current.get(edge.id);
      if (!line || source === undefined || target === undefined) continue;
      const a = sim.nodes[source]!;
      const b = sim.nodes[target]!;
      line.setAttribute("x1", a.x.toFixed(1));
      line.setAttribute("y1", a.y.toFixed(1));
      line.setAttribute("x2", b.x.toFixed(1));
      line.setAttribute("y2", b.y.toFixed(1));
    }
  }

  function run() {
    if (frameRef.current !== null) return;
    const step = () => {
      frameRef.current = null;
      const sim = simRef.current;
      if (!sim) return;
      const iterations = sim.nodes.length > 600 ? 2 : 1;
      for (let i = 0; i < iterations; i += 1) sim.tick();
      paint();
      if (!sim.settled || dragRef.current?.kind === "node") frameRef.current = requestAnimationFrame(step);
    };
    frameRef.current = requestAnimationFrame(step);
  }

  // (Re)build the simulation whenever the graph data changes.
  useEffect(() => {
    const links: SimLink[] = [];
    for (const edge of graph.edges) {
      const source = indexById.get(edge.source);
      const target = indexById.get(edge.target);
      if (source !== undefined && target !== undefined) links.push({ source, target });
    }
    const focusIndex = graph.focusId ? (indexById.get(graph.focusId) ?? null) : null;
    simRef.current = new ForceSimulation(graph.nodes.map((node) => node.id), links, focusIndex);
    if (focusIndex !== null) {
      const focus = simRef.current.nodes[focusIndex]!;
      focus.fx = 0;
      focus.fy = 0;
    }
    const svg = svgRef.current;
    const width = svg?.clientWidth || 600;
    const height = svg?.clientHeight || 400;
    transformRef.current = { x: width / 2, y: height / 2, k: compact ? 0.8 : 1 };
    applyTransform();
    paint();
    run();

    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, indexById, compact]);

  function toGraphPoint(clientX: number, clientY: number) {
    const rect = svgRef.current!.getBoundingClientRect();
    const { x, y, k } = transformRef.current;
    return { x: (clientX - rect.left - x) / k, y: (clientY - rect.top - y) / k };
  }

  function handleWheel(event: WheelEvent<SVGSVGElement>) {
    const rect = svgRef.current!.getBoundingClientRect();
    const { x, y, k } = transformRef.current;
    const nextK = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k * Math.exp(-event.deltaY * 0.0015)));
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    transformRef.current = { k: nextK, x: px - ((px - x) / k) * nextK, y: py - ((py - y) / k) * nextK };
    applyTransform();
    setZoomLabel(Math.round(nextK * 10) / 10);
  }

  function handleBackgroundDown(event: PointerEvent<SVGSVGElement>) {
    if (event.target !== event.currentTarget && (event.target as Element).closest("[data-node-id]")) return;
    dragRef.current = {
      kind: "pan",
      startX: event.clientX,
      startY: event.clientY,
      originX: transformRef.current.x,
      originY: transformRef.current.y
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleNodeDown(event: PointerEvent<SVGGElement>, id: string) {
    event.stopPropagation();
    dragRef.current = { kind: "node", id, moved: false, startX: event.clientX, startY: event.clientY };
    svgRef.current?.setPointerCapture(event.pointerId);
  }

  function handleMove(event: PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.kind === "pan") {
      transformRef.current = {
        ...transformRef.current,
        x: drag.originX + event.clientX - drag.startX,
        y: drag.originY + event.clientY - drag.startY
      };
      applyTransform();
      return;
    }
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return;
    drag.moved = true;
    const sim = simRef.current;
    const index = indexById.get(drag.id);
    if (!sim || index === undefined) return;
    const point = toGraphPoint(event.clientX, event.clientY);
    const node = sim.nodes[index]!;
    node.fx = point.x;
    node.fy = point.y;
    sim.reheat(0.3);
    run();
  }

  function handleUp(event: PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    dragRef.current = null;
    if (svgRef.current?.hasPointerCapture(event.pointerId)) svgRef.current.releasePointerCapture(event.pointerId);
    if (drag?.kind !== "node") return;
    const sim = simRef.current;
    const index = indexById.get(drag.id);
    if (sim && index !== undefined && graph.focusId !== drag.id) {
      sim.nodes[index]!.fx = null;
      sim.nodes[index]!.fy = null;
    }
    if (!drag.moved) onOpen(drag.id);
  }

  const highlighted = hover ? new Set([hover, ...(neighbors.get(hover) ?? [])]) : null;
  const showLabels = zoomLabel >= 0.6 || graph.nodes.length <= 60;

  return (
    <svg
      ref={svgRef}
      className={styles.svg}
      role="img"
      aria-label={`Link graph with ${graph.nodes.length} pages. Click a page to open it.`}
      onWheel={handleWheel}
      onPointerDown={handleBackgroundDown}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
    >
      <g ref={viewportRef}>
        <g>
          {graph.edges.map((edge) => {
            const dim = highlighted && !(highlighted.has(edge.source) && highlighted.has(edge.target) && (edge.source === hover || edge.target === hover));
            return (
              <line
                key={edge.id}
                ref={(element) => {
                  if (element) edgeRefs.current.set(edge.id, element);
                  else edgeRefs.current.delete(edge.id);
                }}
                className={edge.kind === "relationship" ? styles.relationEdge : styles.linkEdge}
                stroke={edge.kind === "relationship" ? relationshipColor(edge.type) : undefined}
                strokeWidth={edge.kind === "link" ? Math.min(3, 1 + Math.log2(edge.count)) : 2.4}
                opacity={dim ? 0.08 : 1}
              >
                <title>{edge.kind === "relationship" ? `${edge.label || edge.type}` : `Links (${edge.count})`}</title>
              </line>
            );
          })}
        </g>
        <g>
          {graph.nodes.map((node) => {
            const meta = ENTITY_META[node.entityType];
            const radius = 5 + Math.min(8, degree.get(node.id) ?? 0);
            const dim = highlighted ? !highlighted.has(node.id) : false;
            const isFocus = graph.focusId === node.id;
            return (
              <g
                key={node.id}
                ref={(element) => {
                  if (element) nodeRefs.current.set(node.id, element);
                  else nodeRefs.current.delete(node.id);
                }}
                data-node-id={node.id}
                className={styles.node}
                opacity={dim ? 0.15 : 1}
                onPointerDown={(event) => handleNodeDown(event, node.id)}
                onPointerEnter={() => setHover(node.id)}
                onPointerLeave={() => setHover(null)}
              >
                <circle r={radius} fill={meta.color} stroke={isFocus ? "var(--theme-text-primary)" : "var(--theme-surface-panel)"} strokeWidth={isFocus ? 3 : 1.5} />
                {showLabels || hover === node.id || isFocus ? (
                  <text y={radius + 11} textAnchor="middle" className={compact ? styles.labelSmall : styles.label}>
                    {node.title.length > 28 ? `${node.title.slice(0, 27)}...` : node.title}
                  </text>
                ) : null}
                <title>{`${node.title} (${meta.label})`}</title>
              </g>
            );
          })}
        </g>
      </g>
    </svg>
  );
}

export default GraphCanvas;
