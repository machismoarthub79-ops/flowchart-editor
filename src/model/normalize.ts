import { fromLegacy, isLegacy } from './legacy';
import { ROLES, SHAPES } from './types';
import type { DEdge, DNode, DNote, Diagram, Role, Shape } from './types';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface NormalizeResult {
  diagram: Diagram;
  /** Every automatic fix, also stored in diagram.notes. */
  changes: DNote[];
}

const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * Turn any parsed JSON into a valid v1 Diagram. Never throws on shape problems;
 * every fix is reported in `changes`.
 */
export function normalize(input: unknown): NormalizeResult {
  const changes: DNote[] = [];
  const note = (action: string, detail: string) => changes.push({ action, detail });

  let src: unknown = input;
  if (isLegacy(src)) {
    const mapped = fromLegacy(src);
    if (mapped) {
      note('converted', 'Imported from a non-v1 format');
      src = mapped;
    }
  }
  const root: Obj = isObj(src) ? src : {};
  const rawNodes = Array.isArray(root.nodes) ? root.nodes : [];
  const rawEdges = Array.isArray(root.edges) ? root.edges : [];

  // ---- nodes
  const nodes: DNode[] = [];
  const used = new Set<string>();
  const idMap = new Map<string, string>(); // merged / renamed id -> final id
  const dupKey = new Map<string, string>(); // shape|label -> id
  let counter = 0;
  const freshId = (prefix: string, taken: Set<string>) => {
    let id: string;
    do id = `${prefix}${++counter}`;
    while (taken.has(id));
    return id;
  };

  for (const raw of rawNodes) {
    if (!isObj(raw)) {
      note('dropped', 'Removed a node that was not an object');
      continue;
    }
    let id =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : typeof raw.id === 'number'
          ? String(raw.id)
          : '';
    const label = typeof raw.label === 'string' ? raw.label.trim() : '';
    let shape = raw.shape as Shape | undefined;
    if (shape !== undefined && !SHAPES.includes(shape)) {
      note('fixed', `Unknown shape "${String(raw.shape)}" on "${label || id}" → step`);
      shape = 'step';
    }
    let role = raw.role as Role | undefined;
    if (role !== undefined && !ROLES.includes(role)) {
      note('fixed', `Unknown role "${String(raw.role)}" on "${label || id}" → default`);
      role = 'default';
    }
    // merge duplicate label+shape (not groups, not unlabeled)
    const key = `${shape ?? 'step'}|${label.toLowerCase()}`;
    if (label && shape !== 'group' && shape !== 'merge' && dupKey.has(key)) {
      const keep = dupKey.get(key)!;
      if (id) idMap.set(id, keep);
      note('merged', `Merged duplicate node "${label}"`);
      continue;
    }
    if (!id) {
      id = freshId('n', used);
      note('fixed', `Gave node "${label || '(unlabeled)'}" the id ${id}`);
    } else if (used.has(id)) {
      const newId = freshId('n', used);
      note('fixed', `Duplicate id "${id}" renamed to ${newId}`);
      idMap.set(id, idMap.get(id) ?? id); // edges keep pointing at the first one
      id = newId;
    }
    used.add(id);
    const n: DNode = { id, label };
    if (typeof raw.sublabel === 'string' && raw.sublabel.trim()) n.sublabel = raw.sublabel.trim();
    if (shape) n.shape = shape;
    if (role) n.role = role;
    if (typeof raw.parent === 'string' && raw.parent) n.parent = raw.parent;
    else if (raw.parent === null) n.parent = null;
    for (const k of ['x', 'y', 'w', 'h'] as const) {
      const v = num(raw[k]);
      if (v !== undefined) n[k] = k === 'w' || k === 'h' ? Math.max(8, v) : v;
    }
    if (typeof raw.pinned === 'boolean') n.pinned = raw.pinned;
    const c = num(raw.confidence);
    if (c !== undefined) n.confidence = clamp01(c);
    for (const k of Object.keys(raw)) {
      if (
        ![
          'id',
          'label',
          'sublabel',
          'shape',
          'role',
          'parent',
          'x',
          'y',
          'w',
          'h',
          'pinned',
          'confidence',
        ].includes(k)
      ) {
        note('dropped', `Removed unknown field "${k}" from node ${id}`);
      }
    }
    nodes.push(n);
    if (label && n.shape !== 'group' && n.shape !== 'merge') dupKey.set(key, id);
  }

  // parents must exist and be groups; no self/cyclic parents
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    if (!n.parent) continue;
    const p = byId.get(idMap.get(n.parent) ?? n.parent);
    if (!p || p.shape !== 'group' || p.id === n.id) {
      note('fixed', `"${n.label || n.id}" had an invalid parent group; detached`);
      n.parent = null;
    } else n.parent = p.id;
  }
  for (const n of nodes) {
    const seen = new Set<string>([n.id]);
    let cur = n.parent ? byId.get(n.parent) : undefined;
    while (cur) {
      if (seen.has(cur.id)) {
        note('fixed', `Group cycle at "${n.label || n.id}"; detached`);
        n.parent = null;
        break;
      }
      seen.add(cur.id);
      cur = cur.parent ? byId.get(cur.parent) : undefined;
    }
  }

  // ---- edges
  const edges: DEdge[] = [];
  const eUsed = new Set<string>();
  const seenPair = new Set<string>();
  let eCounter = 0;
  for (const raw of rawEdges) {
    if (!isObj(raw)) {
      note('dropped', 'Removed an edge that was not an object');
      continue;
    }
    const s0 = String(raw.source ?? '');
    const t0 = String(raw.target ?? '');
    const source = byId.has(s0) ? s0 : (idMap.get(s0) ?? s0);
    const target = byId.has(t0) ? t0 : (idMap.get(t0) ?? t0);
    if (!byId.has(source) || !byId.has(target)) {
      note('dropped', `Removed edge ${s0 || '?'} → ${t0 || '?'}: endpoint missing`);
      continue;
    }
    let label = typeof raw.label === 'string' ? raw.label.trim().toUpperCase() : '';
    if (label.length > 14) {
      note('fixed', `Shortened label "${label}" to 14 characters`);
      label = label.slice(0, 14).trim();
    }
    const dir = raw.direction === 'both' || raw.direction === 'none' ? raw.direction : 'forward';
    const style = raw.style === 'dashed' ? 'dashed' : 'solid';
    const pair = `${source}>${target}|${label}|${style}|${dir}`;
    if (seenPair.has(pair)) {
      note('dropped', `Removed duplicate edge ${source} → ${target}`);
      continue;
    }
    seenPair.add(pair);
    let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
    if (!id || eUsed.has(id)) {
      do id = `e${++eCounter}`;
      while (eUsed.has(id));
    }
    eUsed.add(id);
    const e: DEdge = { id, source, target };
    if (label) e.label = label;
    if (style === 'dashed') e.style = 'dashed';
    if (dir !== 'forward') e.direction = dir;
    if (raw.highlight === true) e.highlight = true;
    const c = num(raw.confidence);
    if (c !== undefined) e.confidence = clamp01(c);
    edges.push(e);
  }

  // ---- meta + notes
  const m = isObj(root.meta) ? root.meta : {};
  const meta: NonNullable<Diagram['meta']> = {};
  if (typeof m.title === 'string' && m.title.trim()) meta.title = m.title.trim();
  if (['flowchart', 'state', 'tree', 'architecture'].includes(m.type as string))
    meta.type = m.type as 'flowchart';
  if (m.direction === 'TB' || m.direction === 'LR') meta.direction = m.direction;

  const notes: DNote[] = [];
  if (Array.isArray(root.notes)) {
    for (const n of root.notes) {
      if (isObj(n) && typeof n.action === 'string' && typeof n.detail === 'string')
        notes.push({ action: n.action, detail: n.detail });
    }
  }
  const diagram: Diagram = { version: 1, meta, nodes, edges };
  if (notes.length || changes.length)
    diagram.notes = [
      ...notes,
      ...changes.map((c) => ({ action: `normalized:${c.action}`, detail: c.detail })),
    ];
  return { diagram, changes };
}
