import type { DEdge, DNode, Diagram, Shape } from '../../model/types';
import type { Fix } from '../checks/geometry';
import { S, commit, nextId } from '../state';

const snap4 = (v: number) => Math.round(v / 4) * 4;

export function descendants(d: Diagram, id: string): string[] {
  const out: string[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const n of d.nodes)
      if (n.parent === cur) {
        out.push(n.id);
        stack.push(n.id);
      }
  }
  return out;
}

export function addNode(shape: Shape): string | undefined {
  if (!S.diagram) return undefined;
  const sel = [...S.selection].filter((id) =>
    S.diagram!.nodes.some((n) => n.id === id && n.shape !== 'group'),
  );
  const id = nextId(
    'n',
    S.diagram.nodes.map((n) => n.id),
  );
  const names: Record<Shape, string> = {
    terminal: 'Start / End',
    step: 'New step',
    decision: 'Decision?',
    merge: '',
    store: 'Store',
    io: 'Input / Output',
    note: 'Note',
    group: 'Group',
  };
  commit((d) => {
    const parent = sel.length === 1 ? (d.nodes.find((n) => n.id === sel[0])?.parent ?? null) : null;
    const node: DNode = { id, label: names[shape], shape };
    if (parent) node.parent = parent;
    d.nodes.push(node);
    if (sel.length === 1 && shape !== 'group')
      d.edges.push({
        id: nextId(
          'e',
          d.edges.map((e) => e.id),
        ),
        source: sel[0],
        target: id,
      });
  });
  S.selection = new Set([id]);
  S.pendingEdit = shape === 'merge' ? undefined : id;
  return id;
}

export function deleteSelection(): void {
  if (!S.diagram || !S.selection.size) return;
  const sel = new Set(S.selection);
  commit((d) => {
    const groups = new Set(
      d.nodes.filter((n) => sel.has(n.id) && n.shape === 'group').map((n) => n.id),
    );
    for (const n of d.nodes) if (n.parent && groups.has(n.parent)) n.parent = null;
    d.nodes = d.nodes.filter((n) => !sel.has(n.id));
    const gone = new Set(sel);
    d.edges = d.edges.filter((e) => !sel.has(e.id) && !gone.has(e.source) && !gone.has(e.target));
  });
  S.selection.clear();
}

export function duplicateSelection(): void {
  if (!S.diagram) return;
  const ids = [...S.selection].filter((id) =>
    S.diagram!.nodes.some((n) => n.id === id && n.shape !== 'group'),
  );
  if (!ids.length) return;
  const created: string[] = [];
  commit((d) => {
    const map = new Map<string, string>();
    const taken = d.nodes.map((n) => n.id);
    for (const id of ids) {
      const src = d.nodes.find((n) => n.id === id)!;
      const nid = nextId('n', taken);
      taken.push(nid);
      map.set(id, nid);
      const b = S.boxes.get(id)!;
      d.nodes.push({ ...src, id: nid, x: snap4(b.x + 24), y: snap4(b.y + 24), pinned: true });
      created.push(nid);
    }
    const etaken = d.edges.map((e) => e.id);
    for (const e of [...d.edges]) {
      if (map.has(e.source) && map.has(e.target)) {
        const eid = nextId('e', etaken);
        etaken.push(eid);
        d.edges.push({ ...e, id: eid, source: map.get(e.source)!, target: map.get(e.target)! });
      }
    }
  });
  S.selection = new Set(created);
}

export function nudge(dx: number, dy: number): void {
  if (!S.diagram) return;
  const ids = new Set<string>();
  for (const id of S.selection) {
    const n = S.diagram.nodes.find((x) => x.id === id);
    if (!n) continue;
    ids.add(id);
    if (n.shape === 'group') for (const c of descendants(S.diagram, id)) ids.add(c);
  }
  if (!ids.size) return;
  commit((d) => {
    for (const n of d.nodes) {
      if (!ids.has(n.id) || n.shape === 'group') continue;
      const b = S.boxes.get(n.id);
      if (!b) continue;
      n.x = snap4(b.x + dx);
      n.y = snap4(b.y + dy);
      n.pinned = true;
    }
  });
}

export function reverseSelectedEdges(): void {
  if (!S.diagram) return;
  commit((d) => {
    for (const e of d.edges) if (S.selection.has(e.id)) [e.source, e.target] = [e.target, e.source];
  });
}

export function groupSelection(): void {
  if (!S.diagram) return;
  const ids = [...S.selection].filter((id) =>
    S.diagram!.nodes.some((n) => n.id === id && n.shape !== 'group'),
  );
  if (!ids.length) return;
  const gid = nextId(
    'g',
    S.diagram.nodes.map((n) => n.id),
  );
  commit((d) => {
    d.nodes.unshift({ id: gid, label: 'Group', shape: 'group' });
    for (const n of d.nodes) if (ids.includes(n.id)) n.parent = gid;
  });
  S.selection = new Set([gid]);
  S.pendingEdit = gid;
}

export function ungroupSelection(): void {
  if (!S.diagram) return;
  const gids = [...S.selection].filter((id) =>
    S.diagram!.nodes.some((n) => n.id === id && n.shape === 'group'),
  );
  if (!gids.length) return;
  commit((d) => {
    for (const g of d.nodes.filter((n) => gids.includes(n.id)))
      for (const c of d.nodes) if (c.parent === g.id) c.parent = g.parent ?? null;
    d.nodes = d.nodes.filter((n) => !gids.includes(n.id));
  });
  S.selection.clear();
}

export function unpinAll(): void {
  commit((d) => {
    for (const n of d.nodes) {
      delete n.pinned;
      delete n.x;
      delete n.y;
    }
  });
}

export function setNodeProps(ids: string[], props: Partial<DNode>): void {
  commit((d) => {
    for (const n of d.nodes) if (ids.includes(n.id)) Object.assign(n, props);
  });
}

export function setEdgeProps(ids: string[], props: Partial<DEdge>): void {
  commit((d) => {
    for (const e of d.edges) if (ids.includes(e.id)) Object.assign(e, props);
  });
}

export function applyFix(fix: Fix): void {
  commit((d) => {
    if (fix.type === 'move') {
      const n = d.nodes.find((x) => x.id === fix.id);
      const b = S.boxes.get(fix.id);
      if (n && b) {
        n.x = snap4(b.x + fix.dx);
        n.y = snap4(b.y + fix.dy);
        n.pinned = true;
      }
    } else {
      for (const n of d.nodes) {
        if (!fix.ids.includes(n.id)) continue;
        for (const k of ['x', 'y', 'w', 'h'] as const) if (n[k] !== undefined) n[k] = snap4(n[k]!);
      }
    }
  });
}

export function addEdge(source: string, target: string): void {
  if (!S.diagram || source === target) return;
  const id = nextId(
    'e',
    S.diagram.edges.map((e) => e.id),
  );
  commit((d) => d.edges.push({ id, source, target }));
  S.selection = new Set([id]);
}
