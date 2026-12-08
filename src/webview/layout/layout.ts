import ELK from 'elkjs/lib/elk.bundled.js';
import type { Box, DNode, Diagram, Direction } from '../../model/types';

const GRID = 4;
export const snap = (v: number, g = GRID): number => Math.round(v / g) * g;
const ceilGrid = (v: number): number => Math.ceil(v / GRID) * GRID;

let ctx2d: CanvasRenderingContext2D | null = null;
export function measure(text: string, font: string): number {
  ctx2d ??= document.createElement('canvas').getContext('2d');
  if (!ctx2d) return text.length * 7;
  ctx2d.font = font;
  return ctx2d.measureText(text).width;
}

export const LABEL_FONT = "600 12px 'Segoe UI', system-ui, sans-serif";
export const SUB_FONT = '9px ui-monospace, Menlo, Consolas, monospace';

/** Wrap a label into lines no wider than maxW. */
export function wrap(text: string, maxW: number, font = LABEL_FONT): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (measure(next, font) <= maxW || !cur) cur = next;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  lines.push(cur);
  return lines;
}

export function sizeFor(n: DNode): { w: number; h: number; lines: string[] } {
  const shape = n.shape ?? 'step';
  if (shape === 'merge') return { w: 8, h: 8, lines: [] };
  const maxText = shape === 'decision' ? 150 : 220;
  const lines = wrap(n.label, maxText);
  const textW = Math.max(
    ...lines.map((l) => measure(l, LABEL_FONT)),
    n.sublabel ? measure(n.sublabel, SUB_FONT) : 0,
  );
  const textH = lines.length * 15 + (n.sublabel ? 13 : 0);
  let w = Math.max(
    shape === 'decision' ? 200 : 160,
    ceilGrid(textW + (shape === 'decision' ? 80 : 32)),
  );
  let h = Math.max(
    shape === 'decision' ? 96 : 48,
    ceilGrid(textH + (shape === 'decision' ? 48 : 20)),
  );
  if (shape === 'note') h = Math.max(h, 48);
  if (n.w) w = n.w;
  if (n.h) h = n.h;
  return { w, h, lines };
}

/** Overlay saved geometry of pinned nodes on an automatic layout and refit groups. */
export function compose(d: Diagram, auto: Map<string, Box>): Map<string, Box> {
  const boxes = new Map(auto);
  const parents = new Set(d.nodes.map((n) => n.parent).filter(Boolean) as string[]);
  for (const n of d.nodes) {
    const b = boxes.get(n.id);
    if (!b || (n.shape === 'group' && parents.has(n.id))) continue;
    if (n.pinned && n.x !== undefined && n.y !== undefined)
      boxes.set(n.id, { x: n.x, y: n.y, w: n.w ?? b.w, h: n.h ?? b.h });
    else if (n.w || n.h) boxes.set(n.id, { ...b, w: n.w ?? b.w, h: n.h ?? b.h });
  }
  fitGroups(d, boxes);
  return boxes;
}

export interface LayoutResult {
  boxes: Map<string, Box>;
  direction: Direction;
}

const elk = new ELK();

/**
 * Automatic ELK placement (ignores pinned). Use compose() to overlay pinned
 * nodes. Edges are routed separately (route.ts).
 */
export async function layout(d: Diagram, defaultDir: Direction): Promise<LayoutResult> {
  const direction: Direction = d.meta?.direction ?? defaultDir;
  const sizes = new Map(d.nodes.map((n) => [n.id, sizeFor(n)]));
  const children = new Map<string | null, DNode[]>();
  for (const n of d.nodes) {
    const k = n.parent ?? null;
    if (!children.has(k)) children.set(k, []);
    children.get(k)!.push(n);
  }
  const build = (n: DNode): Record<string, unknown> => {
    const kids = children.get(n.id);
    const s = sizes.get(n.id)!;
    const node: Record<string, unknown> = { id: n.id, width: s.w, height: s.h };
    if (n.shape === 'group' || kids?.length) {
      node.children = (kids ?? []).map(build);
      node.layoutOptions = { 'elk.padding': '[top=32,left=16,bottom=16,right=16]' };
      delete node.width;
      delete node.height;
    }
    return node;
  };
  const graph = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction === 'TB' ? 'DOWN' : 'RIGHT',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.layered.spacing.nodeNodeBetweenLayers': '56',
      'elk.spacing.nodeNode': '40',
      'elk.layered.spacing.edgeNodeBetweenLayers': '24',
      'elk.edgeRouting': 'ORTHOGONAL',
      // follow the order in the file: later edges that close a cycle become the "back" edges
      'elk.layered.cycleBreaking.strategy': 'DEPTH_FIRST',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    },
    children: (children.get(null) ?? []).map(build),
    edges: d.edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
  };
  const out = (await elk.layout(graph as never)) as { children?: ElkNode[] };
  const boxes = new Map<string, Box>();
  const walk = (nodes: ElkNode[] | undefined, ox: number, oy: number) => {
    for (const n of nodes ?? []) {
      const x = ox + (n.x ?? 0);
      const y = oy + (n.y ?? 0);
      boxes.set(n.id, { x: snap(x), y: snap(y), w: n.width ?? 0, h: n.height ?? 0 });
      walk(n.children, x, y);
    }
  };
  walk(out.children, 0, 0);

  // normalise so everything starts at (32,32)
  let minX = Infinity;
  let minY = Infinity;
  for (const b of boxes.values()) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
  }
  if (isFinite(minX)) {
    for (const [id, b] of boxes)
      boxes.set(id, { ...b, x: snap(b.x + 32 - minX), y: snap(b.y + 32 - minY) });
  }
  return { boxes, direction };
}

interface ElkNode {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: ElkNode[];
}

/** Resize every group so it wraps its children (bottom-up). */
export function fitGroups(d: Diagram, boxes: Map<string, Box>): void {
  const depth = (n: DNode): number => {
    let k = 0;
    let cur = n;
    const byId = new Map(d.nodes.map((x) => [x.id, x]));
    while (cur.parent && k < 50) {
      cur = byId.get(cur.parent) ?? cur;
      k++;
      if (!cur.parent) break;
    }
    return k;
  };
  const groups = d.nodes.filter((n) => n.shape === 'group').sort((a, b) => depth(b) - depth(a));
  for (const g of groups) {
    const kids = d.nodes.filter((n) => n.parent === g.id);
    if (!kids.length) continue;
    let x1 = Infinity,
      y1 = Infinity,
      x2 = -Infinity,
      y2 = -Infinity;
    for (const k of kids) {
      const b = boxes.get(k.id);
      if (!b) continue;
      x1 = Math.min(x1, b.x);
      y1 = Math.min(y1, b.y);
      x2 = Math.max(x2, b.x + b.w);
      y2 = Math.max(y2, b.y + b.h);
    }
    if (isFinite(x1)) boxes.set(g.id, { x: x1 - 16, y: y1 - 32, w: x2 - x1 + 32, h: y2 - y1 + 48 });
  }
}
