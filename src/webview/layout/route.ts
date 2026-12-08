import type { Box, DNode, Diagram, Direction } from '../../model/types';
import { portPoint } from '../render/shapes';

export interface P {
  x: number;
  y: number;
}
export type Side = 'top' | 'bottom' | 'left' | 'right';

export interface Route {
  points: P[];
  srcSide: Side;
  tgtSide: Side;
  /** where the label goes: midpoint of the longest segment + its orientation */
  label?: { x: number; y: number; orientation: 'h' | 'v'; side?: 1 | -1 };
}

const swapP = (p: P): P => ({ x: p.y, y: p.x });
const swapB = (b: Box): Box => ({ x: b.y, y: b.x, w: b.h, h: b.w });
const swapSide = (s: Side): Side =>
  ({ top: 'left', bottom: 'right', left: 'top', right: 'bottom' })[s] as Side;
const grid = (v: number) => Math.round(v / 4) * 4;

export function segHitsBox(a: P, b: P, box: Box, pad = 0): boolean {
  const x1 = box.x - pad,
    y1 = box.y - pad,
    x2 = box.x + box.w + pad,
    y2 = box.y + box.h + pad;
  const lx = Math.min(a.x, b.x),
    hx = Math.max(a.x, b.x),
    ly = Math.min(a.y, b.y),
    hy = Math.max(a.y, b.y);
  return hx > x1 && lx < x2 && hy > y1 && ly < y2;
}

function hits(points: P[], obstacles: Box[]): boolean {
  for (let i = 0; i < points.length - 1; i++)
    for (const o of obstacles) if (segHitsBox(points[i], points[i + 1], o)) return true;
  return false;
}

function simplify(pts: P[]): P[] {
  const out: P[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && last.x === p.x && last.y === p.y) continue;
    out.push(p);
  }
  for (let i = out.length - 2; i > 0; i--) {
    const a = out[i - 1],
      b = out[i],
      c = out[i + 1];
    if ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) out.splice(i, 1);
  }
  return out;
}

interface Plan {
  id: string;
  src: DNode;
  tgt: DNode;
  A: Box;
  B: Box;
  srcSide: Side;
  tgtSide: Side;
  kind: 'fwd' | 'back' | 'side' | 'self' | 'L';
  t1: number;
  t2: number;
}

/**
 * Route every edge with right angles only. Works in a "top-to-bottom" frame;
 * LR diagrams are routed by swapping axes and swapping back.
 */
export function routeAll(
  d: Diagram,
  boxes: Map<string, Box>,
  direction: Direction,
): Map<string, Route> {
  const LR = direction === 'LR';
  const fb = (b: Box) => (LR ? swapB(b) : b);
  const nodeBy = new Map(d.nodes.map((n) => [n.id, n]));
  const ancestors = (id: string): Set<string> => {
    const s = new Set<string>();
    let cur = nodeBy.get(id)?.parent;
    while (cur && !s.has(cur)) {
      s.add(cur);
      cur = nodeBy.get(cur)?.parent;
    }
    return s;
  };

  const plans: Plan[] = [];
  for (const e of d.edges) {
    const src = nodeBy.get(e.source);
    const tgt = nodeBy.get(e.target);
    const a0 = boxes.get(e.source);
    const b0 = boxes.get(e.target);
    if (!src || !tgt || !a0 || !b0) continue;
    const A = fb(a0),
      B = fb(b0);
    let kind: Plan['kind'];
    let srcSide: Side, tgtSide: Side;
    if (e.source === e.target) {
      kind = 'self';
      srcSide = 'right';
      tgtSide = 'right';
    } else if (B.y >= A.y + A.h + 8) {
      kind = 'fwd';
      srcSide = 'bottom';
      tgtSide = 'top';
    } else if (A.y >= B.y + B.h + 8) {
      kind = 'back';
      srcSide = 'right';
      tgtSide = 'right';
    } else if (A.x + A.w <= B.x) {
      kind = 'side';
      srcSide = 'right';
      tgtSide = 'left';
    } else if (B.x + B.w <= A.x) {
      kind = 'side';
      srcSide = 'left';
      tgtSide = 'right';
    } else {
      kind = 'fwd';
      srcSide = 'bottom';
      tgtSide = 'top';
    }
    plans.push({ id: e.id, src, tgt, A, B, srcSide, tgtSide, kind, t1: 0.5, t2: 0.5 });
  }

  // ---- diamonds: leave/enter through different corners instead of crowding one
  const use = new Map<string, number>();
  const bump = (id: string, side: Side) =>
    use.set(`${id}|${side}`, (use.get(`${id}|${side}`) ?? 0) + 1);
  const used = (id: string, side: Side) => use.get(`${id}|${side}`) ?? 0;
  for (const dn of d.nodes) {
    if (dn.shape !== 'decision') continue;
    const outs = plans.filter((q) => q.src.id === dn.id && (q.kind === 'fwd' || q.kind === 'side'));
    if (outs.length < 2) continue;
    const A = outs[0].A;
    const cx = A.x + A.w / 2;
    const tc = (q: Plan) => q.B.x + q.B.w / 2;
    outs.sort((a, b) => Math.abs(tc(a) - cx) - Math.abs(tc(b) - cx));
    const [main, ...rest] = outs;
    main.srcSide = 'bottom';
    main.tgtSide = 'top';
    main.kind = 'fwd';
    const left = rest.filter((q) => tc(q) < cx);
    const right = rest.filter((q) => tc(q) >= cx);
    for (const [list, side] of [
      [left, 'left'],
      [right, 'right'],
    ] as const) {
      for (const q of list) {
        q.srcSide = side;
        q.tgtSide = 'top';
        q.kind = 'L';
      }
    }
  }
  for (const q of plans) {
    if (q.kind === 'fwd' || q.kind === 'side' || q.kind === 'L') {
      bump(q.src.id, q.srcSide);
      bump(q.tgt.id, q.tgtSide);
    }
  }
  for (const q of plans) {
    if (q.kind !== 'back') continue;
    // prefer a free corner on the side the arrow comes from (no need to cross other arrows)
    const pick = (id: string, opts: Side[], from: Box, node: Box) => {
      const fx = from.x + from.w / 2,
        nx = node.x + node.w / 2;
      const cost = (o: Side) =>
        used(id, o) + (o === 'top' ? 1 : (o === 'right') === fx > nx ? 0 : 1.5);
      return opts.reduce((best, o) => (cost(o) < cost(best) ? o : best), opts[0]);
    };
    if (q.tgt.shape === 'decision') q.tgtSide = pick(q.tgt.id, ['right', 'top', 'left'], q.A, q.B);
    if (q.src.shape === 'decision') q.srcSide = pick(q.src.id, ['right', 'left'], q.B, q.A);
    bump(q.src.id, q.srcSide);
    bump(q.tgt.id, q.tgtSide);
  }

  // ---- port allocation: spread edges on a side, ordered by where they go
  const slots = new Map<string, { plan: Plan; end: 'src' | 'tgt'; key: number }[]>();
  const add = (nodeId: string, side: Side, plan: Plan, end: 'src' | 'tgt', other: Box) => {
    const k = `${nodeId}|${side}`;
    if (!slots.has(k)) slots.set(k, []);
    const key = side === 'top' || side === 'bottom' ? other.x + other.w / 2 : other.y + other.h / 2;
    // back/self edges on the right side go to the end so they stay outermost
    slots
      .get(k)!
      .push({ plan, end, key: plan.kind === 'back' || plan.kind === 'self' ? 1e9 + key : key });
  };
  for (const p of plans) {
    add(p.src.id, p.srcSide, p, 'src', p.B);
    add(p.tgt.id, p.tgtSide, p, 'tgt', p.A);
  }
  for (const [k, list] of slots) {
    const nodeId = k.split('|')[0];
    const box = fb(boxes.get(nodeId)!);
    const side = k.split('|')[1] as Side;
    const len = side === 'top' || side === 'bottom' ? box.w : box.h;
    const n = list.length;
    // keep ports ≥12px apart (8px on tiny sides); squeeze toward center if needed
    const minGap = len < 48 ? 8 : 12;
    list.sort((a, b) => a.key - b.key);
    list.forEach((s, i) => {
      let t = (i + 1) / (n + 1);
      if (n > 1 && len * (1 / (n + 1)) < minGap) t = 0.5 + (i - (n - 1) / 2) * (minGap / len);
      if (s.end === 'src') s.plan.t1 = t;
      else s.plan.t2 = t;
    });
  }

  // ---- lanes for horizontal channel / outer loops
  const lane = new Map<string, number>();
  const groups = new Map<string, Plan[]>();
  for (const p of plans) {
    const k =
      p.kind === 'fwd'
        ? `f|${p.src.id}`
        : p.kind === 'back' || p.kind === 'self'
          ? `b|${p.src.id}|${p.tgt.id}`
          : '';
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(p);
  }
  for (const list of groups.values()) {
    list.sort(
      (a, b) =>
        Math.abs(a.B.x + a.B.w / 2 - (a.A.x + a.A.w / 2)) -
        Math.abs(b.B.x + b.B.w / 2 - (b.A.x + b.A.w / 2)),
    );
    list.forEach((p, i) => lane.set(p.id, i));
  }

  const obstacleFor = (p: Plan): Box[] => {
    const skip = new Set([p.src.id, p.tgt.id, ...ancestors(p.src.id), ...ancestors(p.tgt.id)]);
    const res: Box[] = [];
    for (const n of d.nodes) {
      if (skip.has(n.id) || n.shape === 'group') continue;
      const b = boxes.get(n.id);
      if (b) res.push(fb(b));
    }
    return res;
  };

  const routes = new Map<string, Route>();
  /** segments of routes placed so far (frame coords) — later edges avoid running on top of them */
  const placed: { a: P; b: P }[] = [];
  const conflicts = (pts: P[]): boolean => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i],
        b = pts[i + 1];
      const vert = a.x === b.x;
      for (const o of placed) {
        if (vert !== (o.a.x === o.b.x)) continue;
        const dist = vert ? Math.abs(a.x - o.a.x) : Math.abs(a.y - o.a.y);
        if (dist >= 11.5) continue;
        const lo = vert
          ? Math.max(Math.min(a.y, b.y), Math.min(o.a.y, o.b.y))
          : Math.max(Math.min(a.x, b.x), Math.min(o.a.x, o.b.x));
        const hi = vert
          ? Math.min(Math.max(a.y, b.y), Math.max(o.a.y, o.b.y))
          : Math.min(Math.max(a.x, b.x), Math.max(o.a.x, o.b.x));
        if (hi - lo > 4) return true;
      }
    }
    return false;
  };
  const ok = (pts: P[], obs: Box[]) => !hits(pts, obs) && !conflicts(pts);

  for (const p of plans) {
    const sB = fb(boxes.get(p.src.id)!);
    const tB = fb(boxes.get(p.tgt.id)!);
    let p1 = portPoint(p.src, sB, p.srcSide, p.t1);
    let p2 = portPoint(p.tgt, tB, p.tgtSide, p.t2);
    // nearly aligned ports → make one straight line instead of a tiny jog
    if (p.kind === 'fwd' && p1.x !== p2.x && Math.abs(p1.x - p2.x) <= 12) {
      const x = grid((p1.x + p2.x) / 2);
      if (x >= sB.x + 8 && x <= sB.x + sB.w - 8 && x >= tB.x + 8 && x <= tB.x + tB.w - 8) {
        p1 = portPoint(p.src, sB, p.srcSide, (x - sB.x) / sB.w);
        p2 = portPoint(p.tgt, tB, p.tgtSide, (x - tB.x) / tB.w);
      }
    } else if (p.kind === 'side' && p1.y !== p2.y && Math.abs(p1.y - p2.y) <= 12) {
      const y = grid((p1.y + p2.y) / 2);
      if (y >= sB.y + 8 && y <= sB.y + sB.h - 8 && y >= tB.y + 8 && y <= tB.y + tB.h - 8) {
        p1 = portPoint(p.src, sB, p.srcSide, (y - sB.y) / sB.h);
        p2 = portPoint(p.tgt, tB, p.tgtSide, (y - tB.y) / tB.h);
      }
    }
    const obstacles = obstacleFor(p);
    let pts: P[] | undefined;
    const ln = lane.get(p.id) ?? 0;
    const candidates: P[][] = [];
    if (p.kind === 'fwd') {
      const lo = p1.y + 8,
        hi = p2.y - 8;
      const base = grid((p1.y + p2.y) / 2 - ln * 12);
      const mids = [base];
      for (let s = 8; s <= 96; s += 8) mids.push(base - s, base + s);
      for (const m of mids)
        if (m >= lo && m <= hi)
          candidates.push(simplify([p1, { x: p1.x, y: m }, { x: p2.x, y: m }, p2]));
      if (!candidates.length)
        candidates.push(
          simplify([
            p1,
            { x: p1.x, y: Math.min(Math.max(base, lo), Math.max(lo, hi)) },
            { x: p2.x, y: Math.min(Math.max(base, lo), Math.max(lo, hi)) },
            p2,
          ]),
        );
    } else if (p.kind === 'side') {
      const midX = grid((p1.x + p2.x) / 2);
      candidates.push(simplify([p1, { x: midX, y: p1.y }, { x: midX, y: p2.y }, p2]));
      for (let s = 8; s <= 96; s += 8)
        for (const c of [midX - s, midX + s])
          candidates.push(simplify([p1, { x: c, y: p1.y }, { x: c, y: p2.y }, p2]));
    } else if (p.kind === 'L') {
      const ok1 = p.srcSide === 'right' ? p2.x > p1.x + 8 : p2.x < p1.x - 8;
      if (ok1 && p2.y > p1.y + 8) candidates.push([p1, { x: p2.x, y: p1.y }, p2]);
    } else if (p.kind === 'back' && p.srcSide === 'right' && p.tgtSide === 'right') {
      let x = grid(Math.max(sB.x + sB.w, tB.x + tB.w) + 24 + ln * 12);
      for (let s = 0; s < 6; s++, x += 12)
        candidates.push(simplify([p1, { x, y: p1.y }, { x, y: p2.y }, p2]));
    } else if (p.kind === 'self') {
      const cx = grid(sB.x + sB.w + 24 + ln * 12);
      candidates.push([
        p1,
        { x: cx, y: p1.y },
        { x: cx, y: p1.y - 24 },
        { x: sB.x + sB.w - 24, y: p1.y - 24 },
        { x: sB.x + sB.w - 24, y: sB.y },
      ]);
    }
    pts = candidates.find((c) => ok(c, obstacles)) ?? candidates.find((c) => !hits(c, obstacles));
    if (!pts && p.kind !== 'self') {
      // nothing simple works: search the grid for any orthogonal path that avoids every box
      pts = searchPath(p, sB, tB, p1, p2, obstacles, placed);
    }
    pts ??=
      candidates[0] ??
      simplify([p1, { x: p1.x, y: (p1.y + p2.y) / 2 }, { x: p2.x, y: (p1.y + p2.y) / 2 }, p2]);
    for (let i = 0; i < pts.length - 1; i++) placed.push({ a: pts[i], b: pts[i + 1] });

    // label spot: next to the target when that segment is long enough, else the longest one
    const n = pts.length - 1;
    const skipFirst = p.src.shape === 'decision' && n > 1;
    let bi = -1,
      best = 0;
    for (let i = skipFirst ? 1 : 0; i < n; i++) {
      const l = Math.abs(pts[i + 1].x - pts[i].x) + Math.abs(pts[i + 1].y - pts[i].y);
      if (l > best) {
        best = l;
        bi = i;
      }
    }
    const lastLen = Math.abs(pts[n].x - pts[n - 1].x) + Math.abs(pts[n].y - pts[n - 1].y);
    if (n > 1 && lastLen >= 28) bi = n - 1;
    const a = pts[bi],
      b = pts[bi + 1];
    const tt = p.src.shape === 'decision' && n === 1 ? 0.65 : bi === n - 1 && n > 1 ? 0.45 : 0.5;
    let label: Route['label'] = {
      x: a.x + (b.x - a.x) * tt,
      y: a.y + (b.y - a.y) * tt,
      orientation: a.x === b.x ? 'v' : 'h',
    };
    if (LR) {
      pts = pts.map(swapP);
      label = { x: label.y, y: label.x, orientation: label.orientation === 'v' ? 'h' : 'v' };
    }
    routes.set(p.id, {
      points: pts,
      srcSide: LR ? swapSide(p.srcSide) : p.srcSide,
      tgtSide: LR ? swapSide(p.tgtSide) : p.tgtSide,
      label,
    });
  }
  placeLabels(d, boxes, routes);
  return routes;
}

const STEP = 4;
const DIRS: P[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];
const OUT: Record<Side, number> = { top: 0, right: 1, bottom: 2, left: 3 };

/**
 * Fallback router: A* over a 4px grid (bend penalty, soft penalty for running along
 * already-placed arrows). May leave/enter by any side. Returns undefined if no path.
 */
function searchPath(
  p: Plan,
  sB: Box,
  tB: Box,
  p1: P,
  p2: P,
  obstacles: Box[],
  placed: { a: P; b: P }[],
): P[] | undefined {
  const all = [...obstacles, sB, tB];
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const b of all) {
    x1 = Math.min(x1, b.x);
    y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.w);
    y2 = Math.max(y2, b.y + b.h);
  }
  const M = 56;
  x1 = Math.floor((x1 - M) / STEP) * STEP;
  y1 = Math.floor((y1 - M) / STEP) * STEP;
  const W = Math.ceil((x2 + M - x1) / STEP) + 1;
  const H = Math.ceil((y2 + M - y1) / STEP) + 1;
  if (W * H > 400000) return undefined;
  const blocked = new Uint8Array(W * H);
  const used = new Uint8Array(W * H);
  const cellX = (cx: number) => x1 + cx * STEP;
  const cellY = (cy: number) => y1 + cy * STEP;
  const fill = (b: Box, pad: number, arr: Uint8Array) => {
    const ax = Math.max(0, Math.floor((b.x - pad - x1) / STEP) + 1);
    const bx = Math.min(W - 1, Math.ceil((b.x + b.w + pad - x1) / STEP) - 1);
    const ay = Math.max(0, Math.floor((b.y - pad - y1) / STEP) + 1);
    const by = Math.min(H - 1, Math.ceil((b.y + b.h + pad - y1) / STEP) - 1);
    for (let yy = ay; yy <= by; yy++) for (let xx = ax; xx <= bx; xx++) arr[yy * W + xx] = 1;
  };
  for (const o of obstacles) fill(o, 8, blocked);
  fill(sB, 4, blocked);
  fill(tB, 4, blocked);
  for (const s of placed) {
    // mark the segment and a 2-cell (8px) band around it so new arrows keep >= 12px away
    const vert = s.a.x === s.b.x;
    const ax = Math.round((Math.min(s.a.x, s.b.x) - x1) / STEP) - (vert ? 2 : 0),
      bx = Math.round((Math.max(s.a.x, s.b.x) - x1) / STEP) + (vert ? 2 : 0);
    const ay = Math.round((Math.min(s.a.y, s.b.y) - y1) / STEP) - (vert ? 0 : 2),
      by = Math.round((Math.max(s.a.y, s.b.y) - y1) / STEP) + (vert ? 0 : 2);
    for (let yy = Math.max(0, ay); yy <= Math.min(H - 1, by); yy++)
      for (let xx = Math.max(0, ax); xx <= Math.min(W - 1, bx); xx++) used[yy * W + xx] = 1;
  }
  const gx = (v: number) => Math.round((v - x1) / STEP);
  const gy = (v: number) => Math.round((v - y1) / STEP);
  // all four sides of both nodes are possible ends; the planned side is cheapest
  const ends = (n: Plan['src'], b: Box, plannedSide: Side, planned: P, isStart: boolean) => {
    const out: { port: P; cell: { x: number; y: number }; dir: number; pen: number }[] = [];
    for (const side of ['top', 'right', 'bottom', 'left'] as Side[]) {
      const hor = side === 'top' || side === 'bottom';
      let port: P;
      if (side === plannedSide) port = planned;
      else port = portPoint(n, b, side, 0.5);
      // snap the along-side coordinate to the grid
      if (hor)
        port = portPoint(n, b, side, Math.min(0.9, Math.max(0.1, (grid(port.x) - b.x) / b.w)));
      else port = portPoint(n, b, side, Math.min(0.9, Math.max(0.1, (grid(port.y) - b.y) / b.h)));
      // step out from the bounding box (a diamond's boundary point can sit inside it)
      const cx = gx(side === 'left' ? b.x - 12 : side === 'right' ? b.x + b.w + 12 : port.x);
      const cy = gy(side === 'top' ? b.y - 12 : side === 'bottom' ? b.y + b.h + 12 : port.y);
      out.push({
        port,
        cell: { x: cx, y: cy },
        dir: OUT[side],
        // the target side is strict; the start side may change when the planned one is boxed in
        pen: side === plannedSide ? 0 : isStart ? 12 : 600,
      });
    }
    return out;
  };
  const starts = ends(p.src, sB, p.srcSide, p1, true);
  const goals = ends(p.tgt, tB, p.tgtSide, p2, false);
  const goalAt = new Map<number, (typeof goals)[number]>();
  for (const g of goals)
    if (g.cell.x >= 0 && g.cell.y >= 0 && g.cell.x < W && g.cell.y < H)
      goalAt.set(g.cell.y * W + g.cell.x, g);
  // state = cell*4 + travelDir
  const N = W * H * 4;
  const dist = new Float32Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const heap: [number, number][] = [];
  const push = (f: number, st: number) => {
    heap.push([f, st]);
    let i = heap.length - 1;
    while (i > 0) {
      const q = (i - 1) >> 1;
      if (heap[q][0] <= heap[i][0]) break;
      [heap[q], heap[i]] = [heap[i], heap[q]];
      i = q;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const startOf = new Map<number, (typeof starts)[number]>();
  for (const s of starts) {
    if (
      s.cell.x < 0 ||
      s.cell.y < 0 ||
      s.cell.x >= W ||
      s.cell.y >= H ||
      blocked[s.cell.y * W + s.cell.x]
    )
      continue;
    const st = (s.cell.y * W + s.cell.x) * 4 + s.dir;
    dist[st] = s.pen;
    startOf.set(st, s);
    push(s.pen, st);
  }
  let found = -1;
  const finish = new Map<number, number>(); // pseudo-state -> real state it finishes from
  while (heap.length) {
    const [, st] = pop();
    if (st >= N) {
      found = finish.get(st)!; // cheapest total including the side penalty
      break;
    }
    const cellIdx = st >> 2;
    const dir = st & 3;
    const cx = cellIdx % W,
      cy = (cellIdx / W) | 0;
    const g = goalAt.get(cellIdx);
    // arriving while moving outward would be a U-turn
    if (g && dir !== g.dir) {
      const ps = N + finish.size;
      finish.set(ps, st);
      push(dist[st] + g.pen, ps);
    }
    for (let nd = 0; nd < 4; nd++) {
      if (nd === (dir + 2) % 4) continue;
      const nx = cx + DIRS[nd].x,
        ny = cy + DIRS[nd].y;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ci = ny * W + nx;
      if (blocked[ci]) continue;
      const cost = dist[st] + 1 + (nd !== dir ? 6 : 0) + (used[ci] ? 12 : 0);
      const ns = ci * 4 + nd;
      if (cost < dist[ns]) {
        dist[ns] = cost;
        prev[ns] = st;
        push(cost + Math.abs(nx - gx(p2.x)) * 0.5 + Math.abs(ny - gy(p2.y)) * 0.5, ns);
      }
    }
  }
  if (found < 0) return undefined;
  // rebuild cell path
  const cells: P[] = [];
  let cur = found;
  let first = cur;
  while (cur >= 0) {
    first = cur;
    cells.push({ x: cellX((cur >> 2) % W), y: cellY(((cur >> 2) / W) | 0) });
    cur = prev[cur];
  }
  cells.reverse();
  const s0 = startOf.get(first)!;
  const g0 = goalAt.get(found >> 2)!;
  return simplify([s0.port, ...cells, g0.port]);
}

export const LABEL_H = 12;
/** Label box width; deliberately a little generous so placement leaves margin. */
export const estimateLabelW = (text: string): number => text.length * 6.6 + 10;

/** Centre of an edge label's background box. side 1 = right of / above the line, -1 = left of / below. */
export function labelCenter(l: NonNullable<Route['label']>, lw: number, lh = LABEL_H): P {
  const side = l.side ?? 1;
  return l.orientation === 'v'
    ? { x: l.x + side * (8 + lw / 2), y: l.y }
    : { x: l.x, y: l.y - side * (8 + lh / 2) };
}

/**
 * Pick a spot for every edge label that does not sit on a node, another label or another arrow.
 * Tries the default spot first, then other positions along every segment on either side.
 */
function placeLabels(d: Diagram, boxes: Map<string, Box>, routes: Map<string, Route>): void {
  const rects: Box[] = [];
  const nodes = d.nodes.filter((n) => n.shape !== 'group');
  const overlap = (a: Box, b: Box) =>
    Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 &&
    Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0;
  const hitsNode = (r: Box, n: DNode, b: Box): boolean => {
    if (!overlap(r, b)) return false;
    if (n.shape !== 'decision') return true;
    const cx = b.x + b.w / 2,
      cy = b.y + b.h / 2;
    const px = Math.min(Math.max(cx, r.x), r.x + r.w);
    const py = Math.min(Math.max(cy, r.y), r.y + r.h);
    return Math.abs(px - cx) / (b.w / 2) + Math.abs(py - cy) / (b.h / 2) < 1;
  };
  for (const e of d.edges) {
    const r = routes.get(e.id);
    if (!e.label || !r?.label) continue;
    const lw = estimateLabelW(e.label);
    const cost = (l: NonNullable<Route['label']>): number => {
      const c = labelCenter(l, lw);
      const rect = { x: c.x - lw / 2, y: c.y - LABEL_H / 2, w: lw, h: LABEL_H };
      let k = 0;
      for (const n of nodes) {
        const b = boxes.get(n.id);
        if (b && hitsNode(rect, n, b)) k += 1000;
      }
      for (const o of rects) if (overlap(rect, o)) k += 500;
      for (const [id, other] of routes) {
        if (id === e.id) continue;
        for (let i = 0; i < other.points.length - 1; i++) {
          const a = other.points[i],
            b = other.points[i + 1];
          if (
            Math.max(a.x, b.x) > rect.x - 1 &&
            Math.min(a.x, b.x) < rect.x + rect.w + 1 &&
            Math.max(a.y, b.y) > rect.y - 1 &&
            Math.min(a.y, b.y) < rect.y + rect.h + 1
          )
            k += 30;
        }
      }
      return k;
    };
    let best = r.label;
    let bestCost = cost(best);
    if (bestCost > 0) {
      search: for (const t of [0.5, 0.35, 0.65, 0.25, 0.75]) {
        for (let i = 0; i < r.points.length - 1; i++) {
          const a = r.points[i],
            b = r.points[i + 1];
          const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
          if (len < 20) continue;
          for (const side of [1, -1] as const) {
            const cand: NonNullable<Route['label']> = {
              x: a.x + (b.x - a.x) * t,
              y: a.y + (b.y - a.y) * t,
              orientation: a.x === b.x ? 'v' : 'h',
              side,
            };
            const k = cost(cand) + (t === 0.5 ? 0 : 1);
            if (k < bestCost) {
              best = cand;
              bestCost = k;
              if (k === 0) break search;
            }
          }
        }
      }
    }
    r.label = best;
    const c = labelCenter(best, lw);
    rects.push({ x: c.x - lw / 2, y: c.y - LABEL_H / 2, w: lw, h: LABEL_H });
  }
}
