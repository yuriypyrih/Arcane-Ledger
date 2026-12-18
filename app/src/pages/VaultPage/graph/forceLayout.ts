/** A small force-directed layout (repulsion with a spatial grid, springs, centering). */

export type SimNode = {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Pinned position while dragged. */
  fx: number | null;
  fy: number | null;
};

export type SimLink = { source: number; target: number };

const CHARGE = 70;
const CUTOFF = 220;
const LINK_DISTANCE = 56;
const CENTER_PULL = 0.035;
const VELOCITY_DECAY = 0.55;
const ALPHA_DECAY = 0.0228;
const ALPHA_MIN = 0.004;

export class ForceSimulation {
  alpha = 1;
  readonly nodes: SimNode[];
  private readonly links: SimLink[];
  private readonly degree: number[];

  constructor(ids: string[], links: SimLink[], focusIndex: number | null) {
    const count = ids.length;
    const radius = 30 * Math.sqrt(count);
    this.nodes = ids.map((id, index) => {
      const angle = index * 2.399963; // golden angle spreads the seed without overlap
      const distance = radius * Math.sqrt((index + 0.5) / count);
      const isFocus = index === focusIndex;
      return {
        id,
        x: isFocus ? 0 : Math.cos(angle) * distance,
        y: isFocus ? 0 : Math.sin(angle) * distance,
        vx: 0,
        vy: 0,
        fx: null,
        fy: null
      };
    });
    this.links = links;
    this.degree = new Array<number>(count).fill(0);
    for (const link of links) {
      this.degree[link.source]! += 1;
      this.degree[link.target]! += 1;
    }
  }

  get settled() {
    return this.alpha < ALPHA_MIN;
  }

  reheat(alpha = 0.4) {
    this.alpha = Math.max(this.alpha, alpha);
  }

  tick() {
    const { nodes, alpha } = this;
    this.alpha += (0 - alpha) * ALPHA_DECAY;

    // Repulsion: only neighbours in the same or adjacent grid cells matter.
    const grid = new Map<number, number[]>();
    const cellKey = (cx: number, cy: number) => cx * 73856093 ^ cy * 19349663;
    nodes.forEach((node, index) => {
      const key = cellKey(Math.floor(node.x / CUTOFF), Math.floor(node.y / CUTOFF));
      const bucket = grid.get(key);
      if (bucket) bucket.push(index);
      else grid.set(key, [index]);
    });

    nodes.forEach((node, index) => {
      const cx = Math.floor(node.x / CUTOFF);
      const cy = Math.floor(node.y / CUTOFF);
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          const bucket = grid.get(cellKey(cx + dx, cy + dy));
          if (!bucket) continue;
          for (const other of bucket) {
            if (other <= index) continue;
            const target = nodes[other]!;
            let ox = target.x - node.x;
            let oy = target.y - node.y;
            let distance = Math.hypot(ox, oy);
            if (distance > CUTOFF) continue;
            if (distance < 1) {
              ox = (index % 2 === 0 ? 1 : -1) * 0.5;
              oy = 0.5;
              distance = 1;
            }
            const force = (CHARGE * this.alpha) / distance;
            const fx = (ox / distance) * force;
            const fy = (oy / distance) * force;
            node.vx -= fx;
            node.vy -= fy;
            target.vx += fx;
            target.vy += fy;
          }
        }
      }
    });

    for (const link of this.links) {
      const source = nodes[link.source]!;
      const target = nodes[link.target]!;
      const ox = target.x + target.vx - source.x - source.vx;
      const oy = target.y + target.vy - source.y - source.vy;
      const distance = Math.hypot(ox, oy) || 1;
      const strength = 1 / Math.min(this.degree[link.source]!, this.degree[link.target]!);
      const pull = ((distance - LINK_DISTANCE) / distance) * this.alpha * strength * 0.9;
      const bias = this.degree[link.source]! / (this.degree[link.source]! + this.degree[link.target]!);
      target.vx -= ox * pull * bias;
      target.vy -= oy * pull * bias;
      source.vx += ox * pull * (1 - bias);
      source.vy += oy * pull * (1 - bias);
    }

    for (const node of nodes) {
      node.vx -= node.x * CENTER_PULL * this.alpha;
      node.vy -= node.y * CENTER_PULL * this.alpha;

      if (node.fx !== null && node.fy !== null) {
        node.x = node.fx;
        node.y = node.fy;
        node.vx = 0;
        node.vy = 0;
      } else {
        node.vx *= VELOCITY_DECAY;
        node.vy *= VELOCITY_DECAY;
        node.x += node.vx;
        node.y += node.vy;
      }
    }
  }
}
