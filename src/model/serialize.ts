import type { Diagram, DNode, DEdge } from './types';

const NODE_KEYS = [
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
];
const EDGE_KEYS = [
  'id',
  'source',
  'target',
  'label',
  'style',
  'direction',
  'highlight',
  'confidence',
];

function pick<T extends object>(o: T, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const v = (o as Record<string, unknown>)[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/**
 * Stable, git-friendly serialisation. Coordinates are written only for pinned
 * nodes; layout recomputes the rest.
 */
export function serialize(d: Diagram): string {
  const nodes = d.nodes.map((n: DNode) => {
    const o = pick(n, NODE_KEYS);
    if (!n.pinned) {
      delete o.x;
      delete o.y;
      if (n.shape !== 'group') {
        delete o.w;
        delete o.h;
      }
    }
    return o;
  });
  const out: Record<string, unknown> = { version: 1 };
  if (d.$schema) out.$schema = d.$schema;
  if (d.meta) out.meta = d.meta;
  out.nodes = nodes;
  out.edges = d.edges.map((e: DEdge) => pick(e, EDGE_KEYS));
  if (d.notes?.length) out.notes = d.notes;
  const ordered: Record<string, unknown> = {};
  for (const k of ['$schema', 'version', 'meta', 'nodes', 'edges', 'notes']) {
    if (k in out) ordered[k] = out[k];
  }
  return JSON.stringify(ordered, null, 2) + '\n';
}
