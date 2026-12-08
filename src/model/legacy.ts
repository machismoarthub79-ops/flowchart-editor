import type { Diagram, DNode, DEdge } from './types';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined;

/** True when the object looks like an old / foreign format rather than v1. */
export function isLegacy(v: unknown): boolean {
  if (!isObj(v)) return false;
  if (v.version === 1 && Array.isArray(v.nodes) && Array.isArray(v.edges)) return false;
  return true;
}

/**
 * Map older or looser shapes (boxes/connections, nodes/links, steps/arrows,
 * from/to) onto v1. Best effort — normalize() cleans what is left.
 */
export function fromLegacy(v: unknown): Diagram | null {
  if (!isObj(v)) return null;
  const rawNodes = (v.nodes ?? v.boxes ?? v.steps ?? v.items ?? v.elements) as unknown;
  const rawEdges = (v.edges ?? v.links ?? v.connections ?? v.arrows ?? v.flows) as unknown;
  if (!Array.isArray(rawNodes)) return null;
  const nodes: DNode[] = [];
  rawNodes.forEach((n, i) => {
    if (typeof n === 'string') {
      nodes.push({ id: `n${i + 1}`, label: n });
      return;
    }
    if (!isObj(n)) return;
    const node: DNode = {
      id: str(n.id ?? n.key ?? n.name) ?? `n${i + 1}`,
      label: str(n.label ?? n.text ?? n.title ?? n.name) ?? '',
    };
    const sub = str(n.sublabel ?? n.subtitle ?? n.description);
    if (sub) node.sublabel = sub;
    const shape = str(n.shape ?? n.type ?? n.kind);
    if (shape) node.shape = mapShape(shape);
    const role = str(n.role);
    if (role) node.role = role as DNode['role'];
    const parent = str(n.parent ?? n.group);
    if (parent) node.parent = parent;
    if (typeof n.x === 'number') node.x = n.x;
    if (typeof n.y === 'number') node.y = n.y;
    if (typeof n.w === 'number' || typeof n.width === 'number') node.w = (n.w ?? n.width) as number;
    if (typeof n.h === 'number' || typeof n.height === 'number')
      node.h = (n.h ?? n.height) as number;
    if (typeof n.confidence === 'number') node.confidence = n.confidence;
    nodes.push(node);
  });
  const edges: DEdge[] = [];
  if (Array.isArray(rawEdges)) {
    rawEdges.forEach((e, i) => {
      if (Array.isArray(e) && e.length >= 2) {
        edges.push({
          id: `e${i + 1}`,
          source: String(e[0]),
          target: String(e[1]),
          label: str(e[2]),
        });
        return;
      }
      if (!isObj(e)) return;
      const edge: DEdge = {
        id: str(e.id) ?? `e${i + 1}`,
        source: str(e.source ?? e.from ?? e.start) ?? '',
        target: str(e.target ?? e.to ?? e.end) ?? '',
      };
      const label = str(e.label ?? e.text ?? e.name);
      if (label) edge.label = label;
      const style = str(e.style);
      if (style === 'dashed' || e.dashed === true) edge.style = 'dashed';
      const dir = str(e.direction);
      if (dir === 'both' || dir === 'none' || dir === 'forward') edge.direction = dir;
      if (e.bidirectional === true) edge.direction = 'both';
      if (typeof e.confidence === 'number') edge.confidence = e.confidence;
      edges.push(edge);
    });
  }
  const metaSrc = isObj(v.meta) ? v.meta : {};
  const title = str(metaSrc.title ?? v.title ?? v.name);
  const dirRaw = str(metaSrc.direction ?? v.direction ?? v.layout);
  const meta: NonNullable<Diagram['meta']> = {};
  if (title) meta.title = title;
  if (dirRaw && /^(lr|rl|horizontal)$/i.test(dirRaw)) meta.direction = 'LR';
  else if (dirRaw && /^(tb|bt|td|vertical)$/i.test(dirRaw)) meta.direction = 'TB';
  return { version: 1, meta, nodes, edges };
}

function mapShape(s: string): DNode['shape'] {
  const k = s.toLowerCase();
  const map: Record<string, DNode['shape']> = {
    start: 'terminal',
    end: 'terminal',
    oval: 'terminal',
    ellipse: 'terminal',
    terminator: 'terminal',
    process: 'step',
    rect: 'step',
    rectangle: 'step',
    box: 'step',
    action: 'step',
    diamond: 'decision',
    condition: 'decision',
    if: 'decision',
    rhombus: 'decision',
    database: 'store',
    db: 'store',
    cylinder: 'store',
    storage: 'store',
    input: 'io',
    output: 'io',
    parallelogram: 'io',
    data: 'io',
    sticky: 'note',
    comment: 'note',
    annotation: 'note',
    container: 'group',
    subgraph: 'group',
    cluster: 'group',
    dot: 'merge',
    junction: 'merge',
  };
  return (map[k] ?? k) as DNode['shape'];
}
