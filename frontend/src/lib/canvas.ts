// .canvas documents (Obsidian's format + NoteVault's "nv" extras) and the
// geometry the canvas view needs: ports, edge curves, shapes, bounds.

export type Side = "top" | "right" | "bottom" | "left";
export type NodeType = "text" | "file" | "link" | "group" | "nv-shape" | "nv-drawing";

export interface Stroke {
  points: Array<[number, number]>;
  color: string;
  width: number;
}

export interface CNode {
  id: string;
  type: NodeType;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  text?: string;
  file?: string;
  url?: string;
  label?: string;
  nv?: { shape?: string; strokes?: Stroke[]; [k: string]: unknown };
}

export type EdgeRouting = "bezier" | "straight" | "orthogonal" | "smoothstep";

export const EDGE_ROUTINGS: Array<{ id: EdgeRouting; label: string }> = [
  { id: "bezier", label: "Curva" },
  { id: "straight", label: "Recta" },
  { id: "orthogonal", label: "Ortogonal" },
  { id: "smoothstep", label: "Ortogonal suave" },
];

export interface CEdge {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide: Side;
  toSide: Side;
  fromEnd?: "none" | "arrow";
  toEnd?: "none" | "arrow";
  color?: string;
  label?: string;
  nv?: { style?: "solid" | "dashed" | "dotted"; routing?: EdgeRouting; [k: string]: unknown };
}

export function edgeRouting(edge: { nv?: Record<string, unknown> }): EdgeRouting {
  const r = edge.nv?.routing;
  return r === "straight" || r === "orthogonal" || r === "smoothstep" ? r : "bezier";
}

export interface CanvasDoc {
  nodes: CNode[];
  edges: CEdge[];
}

export interface Rect { x: number; y: number; width: number; height: number }

/** Obsidian's six preset colours. */
export const PRESET_COLORS: Record<string, string> = {
  "1": "#e5484d", "2": "#f76b15", "3": "#e2a336", "4": "#30a46c", "5": "#05a2c2", "6": "#8e4ec6",
};

export function colorOf(c: string | undefined, fallback = "var(--nv-line-strong)"): string {
  if (!c) return fallback;
  return PRESET_COLORS[c] ?? (/^#[0-9a-f]{6}$/i.test(c) ? c : fallback);
}

export const SHAPES: Array<{ id: string; name: string; w: number; h: number }> = [
  { id: "start_end", name: "Inicio / Fin", w: 140, h: 50 },
  { id: "process", name: "Proceso", w: 160, h: 60 },
  { id: "decision", name: "Decisión", w: 150, h: 80 },
  { id: "io", name: "Entrada / Salida", w: 160, h: 60 },
  { id: "connector", name: "Conector", w: 60, h: 60 },
  { id: "predefined", name: "Subrutina", w: 160, h: 60 },
  { id: "database", name: "Base de datos", w: 140, h: 80 },
  { id: "manual_input", name: "Entrada manual", w: 160, h: 60 },
  { id: "display", name: "Documento / Pantalla", w: 160, h: 70 },
  { id: "comment", name: "Comentario", w: 150, h: 60 },
];

/** SVG path of a flowchart shape filling a w×h box. */
export function shapePath(kind: string, w: number, h: number): string {
  const s = Math.min(w, h);
  switch (kind) {
    case "start_end": {
      const r = h / 2;
      return `M${r},0 H${w - r} A${r},${r} 0 0 1 ${w - r},${h} H${r} A${r},${r} 0 0 1 ${r},0 Z`;
    }
    case "decision":
      return `M${w / 2},0 L${w},${h / 2} L${w / 2},${h} L0,${h / 2} Z`;
    case "io": {
      const k = Math.min(w * 0.18, 24);
      return `M${k},0 H${w} L${w - k},${h} H0 Z`;
    }
    case "connector": {
      const r = s / 2;
      return `M${w / 2 - r},${h / 2} a${r},${r} 0 1 0 ${2 * r},0 a${r},${r} 0 1 0 ${-2 * r},0 Z`;
    }
    case "predefined":
      return `M0,0 H${w} V${h} H0 Z M${Math.min(12, w / 8)},0 V${h} M${w - Math.min(12, w / 8)},0 V${h}`;
    case "database": {
      const e = Math.min(h * 0.18, 14);
      return `M0,${e} A${w / 2},${e} 0 0 1 ${w},${e} V${h - e} A${w / 2},${e} 0 0 1 0,${h - e} Z M0,${e} A${w / 2},${e} 0 0 0 ${w},${e}`;
    }
    case "manual_input":
      return `M0,${h * 0.3} L${w},0 V${h} H0 Z`;
    case "display": {
      const d = h * 0.15;
      return `M0,0 H${w} V${h - d} Q${w * 0.75},${h - 3 * d} ${w / 2},${h - d} T0,${h - d} Z`;
    }
    case "comment":
      return `M${Math.min(14, w / 6)},0 H0 V${h} H${Math.min(14, w / 6)}`;
    default:
      return `M6,0 H${w - 6} Q${w},0 ${w},6 V${h - 6} Q${w},${h} ${w - 6},${h} H6 Q0,${h} 0,${h - 6} V6 Q0,0 6,0 Z`;
  }
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * Where an edge touches a side: `t` is the position along that side (0 = the start, 1 = the end, 0.5 = the middle, the
 * default and the only place JSON Canvas itself knows). Always on the outline, never off it.
 */
export function portPoint(n: Rect, side: Side, t = 0.5): [number, number] {
  const k = clamp01(t);
  switch (side) {
    case "top": return [n.x + n.width * k, n.y];
    case "bottom": return [n.x + n.width * k, n.y + n.height];
    case "left": return [n.x, n.y + n.height * k];
    default: return [n.x + n.width, n.y + n.height * k];
  }
}

/**
 * The position along its side where an edge starts or ends. It lives in the edge's `nv` extras (`fromT` / `toT`), so the
 * file stays a valid Obsidian canvas: another app simply draws the edge from the middle of the side.
 */
export function edgeT(edge: { nv?: Record<string, unknown> }, end: "from" | "to"): number {
  const v = edge.nv?.[end === "from" ? "fromT" : "toT"];
  return typeof v === "number" && Number.isFinite(v) ? clamp01(v) : 0.5;
}

/** The `nv` extras for a new edge, or undefined when both ends are in the middle (nothing to store). */
export function anchorExtras(fromT: number, toT: number): { fromT?: number; toT?: number } | undefined {
  const out: { fromT?: number; toT?: number } = {};
  if (Math.abs(fromT - 0.5) > 1e-6) out.fromT = Math.round(clamp01(fromT) * 1000) / 1000;
  if (Math.abs(toT - 0.5) > 1e-6) out.toT = Math.round(clamp01(toT) * 1000) / 1000;
  return Object.keys(out).length ? out : undefined;
}

export interface ResolvedEdgeAnchors {
  fromT: number;
  toT: number;
}

export const DEFAULT_MIN_SEPARATION = 24;

/**
 * Resolves attachment positions (t values) for edges.
 * When multiple edges connect to the same side of a node, they are distributed
 * with an obligatory minimum separation margin so they do not overlap, and ordered
 * geometrically to prevent crossing lines.
 */
export function resolveEdgeAnchors(
  nodes: readonly CNode[] | ReadonlyMap<string, CNode>,
  edges: readonly CEdge[],
  minSeparation = DEFAULT_MIN_SEPARATION,
): Map<string, ResolvedEdgeAnchors> {
  const nodeMap: ReadonlyMap<string, CNode> = (
    Array.isArray(nodes) ? new Map(nodes.map((n) => [n.id, n])) : nodes
  ) as ReadonlyMap<string, CNode>;
  const result = new Map<string, ResolvedEdgeAnchors>();

  for (const e of edges) {
    result.set(e.id, { fromT: edgeT(e, "from"), toT: edgeT(e, "to") });
  }

  interface EndpointRef {
    edgeId: string;
    end: "from" | "to";
    oppositeNodeId: string;
    hasCustomT: boolean;
    rawT: number;
  }

  const groups = new Map<string, { node: CNode; side: Side; endpoints: EndpointRef[] }>();

  for (const e of edges) {
    const fromNode = nodeMap.get(e.fromNode);
    if (fromNode) {
      const key = `${e.fromNode}:${e.fromSide}`;
      let group = groups.get(key);
      if (!group) {
        group = { node: fromNode, side: e.fromSide, endpoints: [] };
        groups.set(key, group);
      }
      const rawT = edgeT(e, "from");
      const hasCustomT = Math.abs(rawT - 0.5) > 0.001;
      group.endpoints.push({ edgeId: e.id, end: "from", oppositeNodeId: e.toNode, hasCustomT, rawT });
    }

    const toNode = nodeMap.get(e.toNode);
    if (toNode) {
      const key = `${e.toNode}:${e.toSide}`;
      let group = groups.get(key);
      if (!group) {
        group = { node: toNode, side: e.toSide, endpoints: [] };
        groups.set(key, group);
      }
      const rawT = edgeT(e, "to");
      const hasCustomT = Math.abs(rawT - 0.5) > 0.001;
      group.endpoints.push({ edgeId: e.id, end: "to", oppositeNodeId: e.fromNode, hasCustomT, rawT });
    }
  }

  for (const { node, side, endpoints } of groups.values()) {
    const K = endpoints.length;
    if (K <= 1) continue;

    const isHorizontal = side === "top" || side === "bottom";
    const L = isHorizontal ? node.width : node.height;
    if (L <= 0) continue;

    const cornerPad = Math.min(14, Math.max(6, L * 0.1));
    const usable = Math.max(0, L - 2 * cornerPad);
    if (usable <= 0) continue;

    const getOppCoord = (ep: EndpointRef) => {
      const opp = nodeMap.get(ep.oppositeNodeId);
      if (!opp) return 0;
      return isHorizontal ? opp.x + opp.width / 2 : opp.y + opp.height / 2;
    };

    const hasAnyCustom = endpoints.some((ep) => ep.hasCustomT);

    if (!hasAnyCustom) {
      endpoints.sort((a, b) => {
        const diff = getOppCoord(a) - getOppCoord(b);
        if (Math.abs(diff) > 1e-4) return diff;
        return a.edgeId.localeCompare(b.edgeId) || a.end.localeCompare(b.end);
      });

      const maxPossibleSep = usable / Math.max(1, K - 1);
      const effectiveMinSep = Math.min(minSeparation, maxPossibleSep);
      let spacing = Math.min(48, Math.max(effectiveMinSep, usable / (K + 1)));
      if ((K - 1) * spacing > usable) {
        spacing = maxPossibleSep;
      }

      const totalSpan = (K - 1) * spacing;
      const startPos = (L - totalSpan) / 2;

      for (let i = 0; i < K; i++) {
        const pos = startPos + i * spacing;
        const t = Math.max(0.01, Math.min(0.99, pos / L));
        const ep = endpoints[i]!;
        const res = result.get(ep.edgeId)!;
        if (ep.end === "from") res.fromT = t;
        else res.toT = t;
      }
    } else {
      endpoints.sort((a, b) => {
        const posA = a.hasCustomT ? a.rawT * L : L / 2;
        const posB = b.hasCustomT ? b.rawT * L : L / 2;
        if (Math.abs(posA - posB) > 1e-4) return posA - posB;
        const diff = getOppCoord(a) - getOppCoord(b);
        if (Math.abs(diff) > 1e-4) return diff;
        return a.edgeId.localeCompare(b.edgeId) || a.end.localeCompare(b.end);
      });

      const maxPossibleSep = usable / Math.max(1, K - 1);
      const sep = Math.min(minSeparation, maxPossibleSep);
      const pos = endpoints.map((ep) => (ep.hasCustomT ? ep.rawT * L : L / 2));

      pos[0] = Math.max(cornerPad, pos[0]!);
      for (let i = 1; i < K; i++) {
        if (pos[i]! < pos[i - 1]! + sep) {
          pos[i] = pos[i - 1]! + sep;
        }
      }

      if (pos[K - 1]! > L - cornerPad) {
        pos[K - 1] = L - cornerPad;
      }
      for (let i = K - 2; i >= 0; i--) {
        if (pos[i]! > pos[i + 1]! - sep) {
          pos[i] = pos[i + 1]! - sep;
        }
      }

      for (let i = 0; i < K; i++) {
        const clampedPos = Math.max(cornerPad, Math.min(L - cornerPad, pos[i]!));
        const t = Math.max(0.01, Math.min(0.99, clampedPos / L));
        const ep = endpoints[i]!;
        const res = result.get(ep.edgeId)!;
        if (ep.end === "from") res.fromT = t;
        else res.toT = t;
      }
    }
  }

  return result;
}

export interface BorderHit {
  side: Side;
  /** Position along that side, 0..1. */
  t: number;
  /** The point on the outline that was hit (what the connection starts from). */
  x: number;
  y: number;
  /** How far the pointer is from the outline. */
  distance: number;
}

/**
 * Whether (x, y) is on the outline of `n`: within `tol` outside it, or inside it by at most `tol` (never more than a
 * quarter of the smaller side, so a small card keeps a body to grab). Returns the nearest point of the outline, on which
 * side and how far along it. Near the middle of a side the point sticks to the middle, so aligned lines are easy.
 */
export function borderHit(n: Rect, x: number, y: number, tol: number): BorderHit | null {
  const inside = x >= n.x && x <= n.x + n.width && y >= n.y && y <= n.y + n.height;
  const limit = inside ? Math.min(tol, Math.min(n.width, n.height) / 4) : tol;
  const sides: Array<[Side, number]> = [
    ["top", Math.abs(y - n.y)],
    ["bottom", Math.abs(y - (n.y + n.height))],
    ["left", Math.abs(x - n.x)],
    ["right", Math.abs(x - (n.x + n.width))],
  ];
  let best: { side: Side; d: number } | null = null;
  for (const [side, perpendicular] of sides) {
    const horizontal = side === "top" || side === "bottom";
    // Distance to the SEGMENT of that side: beyond its ends the distance grows with the overshoot.
    const along = horizontal ? x : y;
    const from = horizontal ? n.x : n.y;
    const to = from + (horizontal ? n.width : n.height);
    const overshoot = along < from ? from - along : along > to ? along - to : 0;
    const d = Math.hypot(perpendicular, overshoot);
    if (d <= limit && (!best || d < best.d)) best = { side, d };
  }
  if (!best) return null;
  const horizontal = best.side === "top" || best.side === "bottom";
  const length = horizontal ? n.width : n.height;
  let t = clamp01(((horizontal ? x - n.x : y - n.y)) / Math.max(1, length));
  if (Math.abs(t - 0.5) * length <= tol) t = 0.5;
  const [px, py] = portPoint(n, best.side, t);
  return { side: best.side, t, x: px, y: py, distance: best.d };
}

const NORMAL: Record<Side, [number, number]> = {
  top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0],
};

/** The grid: cards and edges snap to multiples of this many canvas units. */
export const GRID = 20;
export const MIN_WIDTH = 40;
export const MIN_HEIGHT = 30;

export const snapTo = (v: number, on: boolean): number => (on ? Math.round(v / GRID) * GRID : v);

/**
 * The offset to move a group of cards by when the pointer moved (dx, dy): it is chosen so that the ANCHOR card (the one being
 * dragged) lands exactly on the grid, and every other card moves by the same amount, so the group keeps its shape. Snapping
 * each card on its own would drag cards that sit off-grid to different places and scramble the layout.
 */
export function snappedDelta(anchor: readonly [number, number], dx: number, dy: number, on: boolean): [number, number] {
  return [snapTo(anchor[0] + dx, on) - anchor[0], snapTo(anchor[1] + dy, on) - anchor[1]];
}

/**
 * The rectangle after dragging `handle` by (dx, dy). The EDGES that move are the ones snapped to the grid, and the opposite
 * edges do not move at all (snapping the width and the position separately made them drift).
 */
export function resizeRect(start: Rect, handle: string, dx: number, dy: number, snap: boolean): Rect {
  const right0 = start.x + start.width;
  const bottom0 = start.y + start.height;
  let x = start.x;
  let y = start.y;
  let right = right0;
  let bottom = bottom0;
  if (handle.includes("e")) right = Math.max(start.x + MIN_WIDTH, snapTo(right0 + dx, snap));
  if (handle.includes("w")) x = Math.min(right0 - MIN_WIDTH, snapTo(start.x + dx, snap));
  if (handle.includes("s")) bottom = Math.max(start.y + MIN_HEIGHT, snapTo(bottom0 + dy, snap));
  if (handle.includes("n")) y = Math.min(bottom0 - MIN_HEIGHT, snapTo(start.y + dy, snap));
  return { x, y, width: right - x, height: bottom - y };
}

/** A rectangle with its four edges on the grid (the smallest size is kept). */
export function snapRect(n: Rect): Rect {
  const x = snapTo(n.x, true);
  const y = snapTo(n.y, true);
  const right = Math.max(x + MIN_WIDTH, snapTo(n.x + n.width, true));
  const bottom = Math.max(y + MIN_HEIGHT, snapTo(n.y + n.height, true));
  return { x, y, width: right - x, height: bottom - y };
}

/**
 * Where the grid's background starts. The dots are drawn at the CENTRE of each tile of the background, so the tile has to
 * start half a cell before the origin: that way a dot falls on every multiple of the grid, exactly where cards snap to.
 */
export const gridBackgroundOffset = (viewPos: number, cell: number): number => viewPos - cell / 2;

export type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/**
 * Which resize handle a point of the outline stands for: the corner when it is within `corner` of one, otherwise the side.
 * The whole outline resizes the card, so the handles a card draws are only a hint of where.
 */
export function resizeHandleAt(n: Rect, hit: Pick<BorderHit, "side" | "t">, corner: number): ResizeHandle {
  const horizontal = hit.side === "top" || hit.side === "bottom";
  const length = horizontal ? n.width : n.height;
  const along = hit.t * length;
  const c = Math.min(corner, length / 3);
  const first = along <= c;
  const last = along >= length - c;
  if (horizontal) {
    const v = hit.side === "top" ? "n" : "s";
    return (first ? v + "w" : last ? v + "e" : v) as ResizeHandle;
  }
  const h = hit.side === "left" ? "w" : "e";
  return (first ? "n" + h : last ? "s" + h : h) as ResizeHandle;
}

/** The pointer that shows what dragging each handle does (Tailwind classes). */
export const RESIZE_CURSOR: Record<ResizeHandle, string> = {
  n: "cursor-ns-resize", s: "cursor-ns-resize", e: "cursor-ew-resize", w: "cursor-ew-resize",
  ne: "cursor-nesw-resize", sw: "cursor-nesw-resize", nw: "cursor-nwse-resize", se: "cursor-nwse-resize",
};

function simplifyPolyline(pts: Array<[number, number]>): Array<[number, number]> {
  const dedup: Array<[number, number]> = [];
  for (const p of pts) {
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.5) dedup.push(p);
  }
  if (dedup.length <= 2) return dedup;
  const out: Array<[number, number]> = [dedup[0]!];
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = out[out.length - 1]!;
    const b = dedup[i]!;
    const c = dedup[i + 1]!;
    const collinearX = Math.abs(a[0] - b[0]) < 0.5 && Math.abs(b[0] - c[0]) < 0.5;
    const collinearY = Math.abs(a[1] - b[1]) < 0.5 && Math.abs(b[1] - c[1]) < 0.5;
    if (!collinearX && !collinearY) out.push(b);
  }
  out.push(dedup[dedup.length - 1]!);
  return out;
}

function polylineMidpoint(pts: Array<[number, number]>): [number, number] {
  if (pts.length === 0) return [0, 0];
  if (pts.length === 1) return pts[0]!;
  let total = 0;
  const segs: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    segs.push(len);
    total += len;
  }
  if (total < 1e-6) return pts[0]!;
  let target = total / 2;
  for (let i = 0; i < segs.length; i++) {
    const len = segs[i]!;
    if (target <= len || i === segs.length - 1) {
      const ratio = len > 1e-6 ? target / len : 0;
      const p0 = pts[i]!;
      const p1 = pts[i + 1]!;
      return [p0[0] + (p1[0] - p0[0]) * ratio, p0[1] + (p1[1] - p0[1]) * ratio];
    }
    target -= len;
  }
  return pts[pts.length - 1]!;
}

function orthogonalPoints(a: Rect, as: Side, b: Rect, bs: Side, at: number, bt: number): Array<[number, number]> {
  const p1 = portPoint(a, as, at);
  const p2 = portPoint(b, bs, bt);
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  const n1 = NORMAL[as];
  const n2 = NORMAL[bs];
  const stub = 24;
  const s1: [number, number] = [x1 + n1[0] * stub, y1 + n1[1] * stub];
  const s2: [number, number] = [x2 + n2[0] * stub, y2 + n2[1] * stub];
  const h1 = as === "left" || as === "right";
  const h2 = bs === "left" || bs === "right";

  let pts: Array<[number, number]>;
  if (h1 && h2) {
    if (as === bs) {
      const mx = as === "right" ? Math.max(s1[0], s2[0]) : Math.min(s1[0], s2[0]);
      pts = [p1, [mx, y1], [mx, y2], p2];
    } else if ((as === "right" && s1[0] <= s2[0]) || (as === "left" && s1[0] >= s2[0])) {
      const mx = (x1 + x2) / 2;
      pts = [p1, [mx, y1], [mx, y2], p2];
    } else {
      let my: number;
      if (a.y + a.height + 8 <= b.y) my = (a.y + a.height + b.y) / 2;
      else if (b.y + b.height + 8 <= a.y) my = (b.y + b.height + a.y) / 2;
      else {
        const topY = Math.min(a.y, b.y) - stub;
        const botY = Math.max(a.y + a.height, b.y + b.height) + stub;
        const avgY = (y1 + y2) / 2;
        my = Math.abs(avgY - topY) <= Math.abs(botY - avgY) ? topY : botY;
      }
      pts = [p1, s1, [s1[0], my], [s2[0], my], s2, p2];
    }
  } else if (!h1 && !h2) {
    if (as === bs) {
      const my = as === "bottom" ? Math.max(s1[1], s2[1]) : Math.min(s1[1], s2[1]);
      pts = [p1, [x1, my], [x2, my], p2];
    } else if ((as === "bottom" && s1[1] <= s2[1]) || (as === "top" && s1[1] >= s2[1])) {
      const my = (y1 + y2) / 2;
      pts = [p1, [x1, my], [x2, my], p2];
    } else {
      let mx: number;
      if (a.x + a.width + 8 <= b.x) mx = (a.x + a.width + b.x) / 2;
      else if (b.x + b.width + 8 <= a.x) mx = (b.x + b.width + a.x) / 2;
      else {
        const leftX = Math.min(a.x, b.x) - stub;
        const rightX = Math.max(a.x + a.width, b.x + b.width) + stub;
        const avgX = (x1 + x2) / 2;
        mx = Math.abs(avgX - leftX) <= Math.abs(rightX - avgX) ? leftX : rightX;
      }
      pts = [p1, s1, [mx, s1[1]], [mx, s2[1]], s2, p2];
    }
  } else if (h1 && !h2) {
    if ((x2 - x1) * n1[0] >= stub && (y1 - y2) * n2[1] >= stub) {
      pts = [p1, [x2, y1], p2];
    } else if ((s2[0] - s1[0]) * n1[0] >= 0) {
      pts = [p1, s1, [s2[0], s1[1]], s2, p2];
    } else {
      pts = [p1, s1, [s1[0], s2[1]], s2, p2];
    }
  } else {
    if ((y2 - y1) * n1[1] >= stub && (x1 - x2) * n2[0] >= stub) {
      pts = [p1, [x1, y2], p2];
    } else if ((s2[1] - s1[1]) * n1[1] >= 0) {
      pts = [p1, s1, [s1[0], s2[1]], s2, p2];
    } else {
      pts = [p1, s1, [s2[0], s1[1]], s2, p2];
    }
  }
  return simplifyPolyline(pts);
}

function polylineSvgPath(pts: Array<[number, number]>, radius = 0): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0]![0]},${pts[0]![1]}`;
  if (radius <= 0 || pts.length === 2) {
    return `M${pts[0]![0]},${pts[0]![1]} ${pts.slice(1).map((p) => `L${p[0]},${p[1]}`).join(" ")}`;
  }
  const parts: string[] = [`M${pts[0]![0]},${pts[0]![1]}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!;
    const cur = pts[i]!;
    const next = pts[i + 1]!;
    const d1x = prev[0] - cur[0];
    const d1y = prev[1] - cur[1];
    const d2x = next[0] - cur[0];
    const d2y = next[1] - cur[1];
    const l1 = Math.hypot(d1x, d1y);
    const l2 = Math.hypot(d2x, d2y);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    if (r < 0.5) {
      parts.push(`L${cur[0]},${cur[1]}`);
      continue;
    }
    const pBeforeX = cur[0] + (d1x / l1) * r;
    const pBeforeY = cur[1] + (d1y / l1) * r;
    const pAfterX = cur[0] + (d2x / l2) * r;
    const pAfterY = cur[1] + (d2y / l2) * r;
    parts.push(`L${pBeforeX},${pBeforeY} Q${cur[0]},${cur[1]} ${pAfterX},${pAfterY}`);
  }
  const last = pts[pts.length - 1]!;
  parts.push(`L${last[0]},${last[1]}`);
  return parts.join(" ");
}

/** SVG path for an edge between two nodes, supporting bezier, straight, orthogonal and rounded-orthogonal routing. */
export function edgePath(
  a: Rect,
  as: Side,
  b: Rect,
  bs: Side,
  at = 0.5,
  bt = 0.5,
  routing: EdgeRouting = "bezier",
): { d: string; mid: [number, number]; startDir: [number, number]; endDir: [number, number] } {
  const [x1, y1] = portPoint(a, as, at);
  const [x2, y2] = portPoint(b, bs, bt);
  const inwardStart: [number, number] = [-NORMAL[as][0], -NORMAL[as][1]];
  const inwardEnd: [number, number] = [-NORMAL[bs][0], -NORMAL[bs][1]];

  if (routing === "straight") {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const endDir: [number, number] = len > 1e-6 ? [dx / len, dy / len] : inwardEnd;
    const startDir: [number, number] = len > 1e-6 ? [-dx / len, -dy / len] : inwardStart;
    return {
      d: `M${x1},${y1} L${x2},${y2}`,
      mid: [(x1 + x2) / 2, (y1 + y2) / 2],
      startDir,
      endDir,
    };
  }

  if (routing === "orthogonal" || routing === "smoothstep") {
    const pts = orthogonalPoints(a, as, b, bs, at, bt);
    const d = polylineSvgPath(pts, routing === "smoothstep" ? 12 : 0);
    return {
      d,
      mid: polylineMidpoint(pts),
      startDir: inwardStart,
      endDir: inwardEnd,
    };
  }

  const k = Math.max(40, Math.min(200, Math.hypot(x2 - x1, y2 - y1) / 2));
  const c1: [number, number] = [x1 + NORMAL[as][0] * k, y1 + NORMAL[as][1] * k];
  const c2: [number, number] = [x2 + NORMAL[bs][0] * k, y2 + NORMAL[bs][1] * k];
  // Point at t = 0.5 of the cubic.
  const mid: [number, number] = [
    (x1 + 3 * c1[0] + 3 * c2[0] + x2) / 8,
    (y1 + 3 * c1[1] + 3 * c2[1] + y2) / 8,
  ];
  return {
    d: `M${x1},${y1} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${x2},${y2}`,
    mid,
    startDir: inwardStart,
    endDir: inwardEnd,
  };
}

/** The side of `n` facing the point (x, y). */
export function nearestSide(n: Rect, x: number, y: number): Side {
  const dx = (x - (n.x + n.width / 2)) / Math.max(1, n.width);
  const dy = (y - (n.y + n.height / 2)) / Math.max(1, n.height);
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "right" : "left";
  return dy > 0 ? "bottom" : "top";
}

export function bounds(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.width);
    y1 = Math.max(y1, r.y + r.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function contains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y
    && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function newId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Freehand points (canvas coordinates) → a drawing node with local points. */
export function drawingNode(points: Array<[number, number]>, color: string, width: number): CNode | null {
  if (points.length < 2) return null;
  const pad = width + 4;
  const b = bounds(points.map(([x, y]) => ({ x, y, width: 0, height: 0 })))!;
  const x = b.x - pad;
  const y = b.y - pad;
  return {
    id: newId(), type: "nv-drawing", x, y,
    width: Math.max(20, b.width + 2 * pad), height: Math.max(20, b.height + 2 * pad),
    nv: { strokes: [{ points: points.map(([px, py]) => [Math.round((px - x) * 10) / 10, Math.round((py - y) * 10) / 10]), color, width }] },
  };
}

/** Drop edges whose ends are gone (after deleting nodes). */
export function pruneEdges(doc: CanvasDoc): CanvasDoc {
  const ids = new Set(doc.nodes.map((n) => n.id));
  return { nodes: doc.nodes, edges: doc.edges.filter((e) => ids.has(e.fromNode) && ids.has(e.toNode)) };
}

/** Copy nodes (and the edges between them) with new ids, shifted by (dx, dy). */
export function cloneNodes(doc: CanvasDoc, ids: Set<string>, dx: number, dy: number): CanvasDoc {
  const map = new Map<string, string>();
  const nodes = doc.nodes.filter((n) => ids.has(n.id)).map((n) => {
    const id = newId();
    map.set(n.id, id);
    return { ...structuredClone(n), id, x: n.x + dx, y: n.y + dy };
  });
  const edges = doc.edges
    .filter((e) => map.has(e.fromNode) && map.has(e.toNode))
    .map((e) => ({ ...e, id: newId(), fromNode: map.get(e.fromNode)!, toNode: map.get(e.toNode)! }));
  return { nodes, edges };
}
