import type { CheckItem } from '../../protocol';
import type { Box, Diagram } from '../../model/types';
import { analyze } from '../../model/analyze';
import { measure } from '../layout/layout';
import { EDGE_LABEL_FONT } from '../render/svg';
import { findCrossings } from '../layout/crossings';
import { segHitsBox } from '../layout/route';
import type { P, Route } from '../layout/route';

export type Fix =
  { type: 'move'; id: string; dx: number; dy: number } | { type: 'snap'; ids: string[] };
export interface Finding extends CheckItem {
  fix?: Fix;
}

const inter = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? { w, h } : null;
};
/** Does the rect overlap the node's real outline (diamonds are not their bounding box)? */
function overlapsShape(rect: Box, shape: string | undefined, b: Box): boolean {
  if (!inter(rect, b)) return false;
  if (shape !== 'decision') return true;
  const cx = b.x + b.w / 2,
    cy = b.y + b.h / 2;
  const px = Math.min(Math.max(cx, rect.x), rect.x + rect.w);
  const py = Math.min(Math.max(cy, rect.y), rect.y + rect.h);
  return Math.abs(px - cx) / (b.w / 2) + Math.abs(py - cy) / (b.h / 2) < 1;
}
const contains = (outer: Box, inner: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;

export function runChecks(
  d: Diagram,
  boxes: Map<string, Box>,
  routes: Map<string, Route>,
): Finding[] {
  const out: Finding[] = [];
  const name = (id: string) => d.nodes.find((n) => n.id === id)?.label || id;
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  const real = d.nodes.filter((n) => n.shape !== 'group');

  // (2) partial overlap of boxes
  for (let i = 0; i < real.length; i++) {
    for (let j = i + 1; j < real.length; j++) {
      const a = boxes.get(real[i].id),
        b = boxes.get(real[j].id);
      if (!a || !b) continue;
      const o = inter(a, b);
      if (!o) continue;
      const dir = a.x <= b.x ? 1 : -1;
      out.push({
        id: 'overlap',
        severity: 'warning',
        refs: [real[i].id, real[j].id],
        message: `'${name(real[i].id)}' and '${name(real[j].id)}' overlap by ${Math.round(o.w)}×${Math.round(o.h)}px — move '${name(real[j].id)}' ${dir > 0 ? 'right' : 'left'} ${Math.round(o.w + 8)}px.`,
        fix: { type: 'move', id: real[j].id, dx: dir * Math.ceil((o.w + 8) / 4) * 4, dy: 0 },
      });
    }
  }
  // (3) box sticking out of its group
  for (const n of d.nodes) {
    if (!n.parent) continue;
    const g = boxes.get(n.parent),
      b = boxes.get(n.id);
    if (g && b && !contains(g, b))
      out.push({
        id: 'outside-group',
        severity: 'warning',
        refs: [n.id, n.parent],
        message: `'${name(n.id)}' sticks out of group '${name(n.parent)}' — use Re-layout or drag it back inside.`,
      });
  }
  // (1,4,7,8) per-edge
  const labelRects: { id: string; r: Box }[] = [];
  for (const e of d.edges) {
    const r = routes.get(e.id);
    if (!r) continue;
    const pts = r.points;
    for (let i = 0; i < pts.length - 1; i++) {
      if (pts[i].x !== pts[i + 1].x && pts[i].y !== pts[i + 1].y) {
        out.push({
          id: 'slanted',
          severity: 'warning',
          refs: [e.id],
          message: `Arrow '${name(e.source)}' → '${name(e.target)}' has a slanted segment.`,
        });
        break;
      }
    }
    for (const n of real) {
      if (n.id === e.source || n.id === e.target) continue;
      const b = boxes.get(n.id);
      if (!b) continue;
      let hit = false;
      for (let i = 0; i < pts.length - 1 && !hit; i++) hit = segHitsBox(pts[i], pts[i + 1], b);
      if (hit)
        out.push({
          id: 'through-box',
          severity: 'warning',
          refs: [e.id, n.id],
          message: `Arrow '${name(e.source)}' → '${name(e.target)}' passes through '${name(n.id)}' — move '${name(n.id)}' aside or re-layout.`,
        });
    }
    // (7) end within 8px of a corner
    for (const [pt, nid] of [
      [pts[0], e.source],
      [pts[pts.length - 1], e.target],
    ] as [P, string][]) {
      const b = boxes.get(nid);
      const shape = byId.get(nid)?.shape;
      if (!b || shape === 'decision' || shape === 'merge') continue;
      const corners: P[] = [
        { x: b.x, y: b.y },
        { x: b.x + b.w, y: b.y },
        { x: b.x, y: b.y + b.h },
        { x: b.x + b.w, y: b.y + b.h },
      ];
      if (
        corners.some(
          (c) => Math.abs(c.x - pt.x) + Math.abs(c.y - pt.y) < 8 && b.w >= 24 && b.h >= 24,
        )
      ) {
        out.push({
          id: 'near-corner',
          severity: 'info',
          refs: [e.id, nid],
          message: `Arrow end on '${name(nid)}' is within 8px of a corner.`,
        });
      }
    }
    if (e.label && r.label) {
      const lw = measure(e.label, EDGE_LABEL_FONT) + e.label.length + 8,
        lh = 12;
      const cx = r.label.orientation === 'v' ? r.label.x + 8 + lw / 2 : r.label.x;
      const cy = r.label.orientation === 'v' ? r.label.y : r.label.y - 8 - lh / 2;
      const rect = { x: cx - lw / 2, y: cy - lh / 2, w: lw, h: lh };
      labelRects.push({ id: e.id, r: rect });
      for (const n of real) {
        const b = boxes.get(n.id);
        if (b && overlapsShape(rect, n.shape, b))
          out.push({
            id: 'label-covered',
            severity: 'warning',
            refs: [e.id, n.id],
            message: `Label '${e.label}' on '${name(e.source)}' → '${name(e.target)}' is covered by '${name(n.id)}'.`,
          });
      }
    }
    // (12) dangling / duplicate
    if (!boxes.get(e.source) || !boxes.get(e.target))
      out.push({
        id: 'dangling',
        severity: 'warning',
        refs: [e.id],
        message: `Edge ${e.id} points to a missing node.`,
      });
  }
  // (12) duplicate edges
  const seen = new Map<string, string>();
  for (const e of d.edges) {
    const k = `${e.source}>${e.target}`;
    if (seen.has(k))
      out.push({
        id: 'duplicate-edge',
        severity: 'warning',
        refs: [e.id, seen.get(k)!],
        message: `Two arrows connect '${name(e.source)}' → '${name(e.target)}'.`,
      });
    else seen.set(k, e.id);
  }
  // (5,6) parallel segments of different edges too close / stacked
  type Seg = { e: string; a: P; b: P };
  const segs: Seg[] = [];
  for (const [id, r] of routes)
    for (let i = 0; i < r.points.length - 1; i++)
      segs.push({ e: id, a: r.points[i], b: r.points[i + 1] });
  const reported = new Set<string>();
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const s = segs[i],
        t = segs[j];
      if (s.e === t.e) continue;
      const vs = s.a.x === s.b.x,
        vt = t.a.x === t.b.x;
      if (vs !== vt) continue;
      const dist = vs ? Math.abs(s.a.x - t.a.x) : Math.abs(s.a.y - t.a.y);
      if (dist >= 11.5) continue;
      const lo = vs
        ? Math.max(Math.min(s.a.y, s.b.y), Math.min(t.a.y, t.b.y))
        : Math.max(Math.min(s.a.x, s.b.x), Math.min(t.a.x, t.b.x));
      const hi = vs
        ? Math.min(Math.max(s.a.y, s.b.y), Math.max(t.a.y, t.b.y))
        : Math.min(Math.max(s.a.x, s.b.x), Math.max(t.a.x, t.b.x));
      if (hi - lo <= 4) continue;
      const key = [s.e, t.e].sort().join('|');
      if (reported.has(key)) continue;
      reported.add(key);
      const E = (id: string) => d.edges.find((x) => x.id === id)!;
      out.push({
        id: dist <= 4 ? 'stacked' : 'too-close',
        severity: 'warning',
        refs: [s.e, t.e],
        message: `Arrows '${name(E(s.e).source)}' → '${name(E(s.e).target)}' and '${name(E(t.e).source)}' → '${name(E(t.e).target)}' run ${dist <= 4 ? 'on top of each other' : `only ${Math.round(dist)}px apart`} — re-layout to separate them.`,
      });
    }
  }
  // (13) crossing arrows ("jumping lines"): hops are drawn where there is room
  const crossings = findCrossings(routes);
  const arrow = (id: string) => {
    const e = d.edges.find((x) => x.id === id);
    return e ? `'${name(e.source)}' → '${name(e.target)}'` : id;
  };
  if (crossings.length) {
    const refs = [...new Set(crossings.flatMap((c) => [c.hopper, c.over]))];
    out.push({
      id: 'crossings',
      severity: 'info',
      refs,
      message: `${crossings.length} arrow crossing${crossings.length === 1 ? '' : 's'} (${crossings.filter((c) => c.drawn).length} drawn as hops): ${crossings
        .slice(0, 3)
        .map((c) => `${arrow(c.hopper)} jumps over ${arrow(c.over)}`)
        .join('; ')}${crossings.length > 3 ? '; …' : ''}.`,
    });
  }
  for (const c of crossings.filter((c) => !c.drawn)) {
    out.push({
      id: 'crossing-no-hop',
      severity: 'warning',
      refs: [c.hopper, c.over],
      message: `${arrow(c.hopper)} crosses ${arrow(c.over)} too close to a corner or another hop to draw a jump — move one of the nodes.`,
    });
  }
  // (9) off-grid
  const off = d.nodes.filter(
    (n) => n.pinned && [n.x, n.y, n.w, n.h].some((v) => v !== undefined && v % 4 !== 0),
  );
  if (off.length)
    out.push({
      id: 'off-grid',
      severity: 'info',
      refs: off.map((n) => n.id),
      message: `${off.length} pinned node(s) are off the 4px grid.`,
      fix: { type: 'snap', ids: off.map((n) => n.id) },
    });
  // (10) counts / highlights
  const hl =
    d.edges.filter((e) => e.highlight).length + d.nodes.filter((n) => n.role === 'focal').length;
  if (hl > 2)
    out.push({
      id: 'too-many-highlights',
      severity: 'info',
      refs: [],
      message: `${hl} highlighted items — keep it to 2 or fewer.`,
    });
  const a = analyze(d);
  for (const w of a.warnings)
    out.push({
      id: w.startsWith('Large') ? 'too-large' : 'decision-exits',
      severity: 'info',
      refs: [],
      message: w,
    });
  return out;
}
