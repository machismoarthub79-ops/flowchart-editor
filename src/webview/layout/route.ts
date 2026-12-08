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
  label?: { x: number; y: number; orientation: 'h' | 'v' };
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
  kind: 'fwd' | 'back' | 'side' | 'self';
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
    let pts: P[];
    const ln = lane.get(p.id) ?? 0;
    if (p.kind === 'fwd') {
      const try1 = (midY: number): P[] =>
        simplify([p1, { x: p1.x, y: midY }, { x: p2.x, y: midY }, p2]);
      const lo = p1.y + 8,
        hi = p2.y - 8;
      const base = grid((p1.y + p2.y) / 2 - ln * 12);
      const cands = [base];
      for (let s = 8; s <= 96; s += 8) cands.push(base - s, base + s);
      pts = try1(Math.min(Math.max(base, lo), Math.max(lo, hi)));
      for (const c of cands) {
        if (c < lo || c > hi) continue;
        const t = try1(c);
        if (!hits(t, obstacles)) {
          pts = t;
          break;
        }
      }
      if (hits(pts, obstacles)) {
        // detour around the first blocking box
        const blocker = obstacles.find((o) => hits(pts, [o]));
        if (blocker) {
          const goLeft = Math.abs(p1.x - blocker.x) < Math.abs(p1.x - (blocker.x + blocker.w));
          const cx = goLeft ? blocker.x - 16 : blocker.x + blocker.w + 16;
          const alt = simplify([
            p1,
            { x: p1.x, y: p1.y + 12 },
            { x: cx, y: p1.y + 12 },
            { x: cx, y: p2.y - 12 },
            { x: p2.x, y: p2.y - 12 },
            p2,
          ]);
          if (!hits(alt, obstacles)) pts = alt;
        }
      }
    } else if (p.kind === 'side') {
      const midX = grid((p1.x + p2.x) / 2);
      pts = simplify([p1, { x: midX, y: p1.y }, { x: midX, y: p2.y }, p2]);
      if (hits(pts, obstacles)) {
        for (let s = 8; s <= 96 && hits(pts, obstacles); s += 8) {
          for (const c of [midX - s, midX + s]) {
            const t = simplify([p1, { x: c, y: p1.y }, { x: c, y: p2.y }, p2]);
            if (!hits(t, obstacles)) pts = t;
          }
        }
      }
    } else {
      // back / self: loop out to the right and around
      const cx = grid(Math.max(sB.x + sB.w, tB.x + tB.w) + 24 + ln * 12);
      if (p.kind === 'self') {
        pts = [
          p1,
          { x: cx, y: p1.y },
          { x: cx, y: p1.y - 24 },
          { x: sB.x + sB.w - 24, y: p1.y - 24 },
          { x: sB.x + sB.w - 24, y: sB.y },
        ];
      } else {
        let x = cx;
        pts = simplify([p1, { x, y: p1.y }, { x, y: p2.y }, p2]);
        for (let s = 0; s < 12; s++) {
          const blocker = obstacles.find((o) => hits(pts, [o]));
          if (!blocker) break;
          x = grid(Math.max(x + 8, blocker.x + blocker.w + 16)); // clear the blocking box
          pts = simplify([p1, { x, y: p1.y }, { x, y: p2.y }, p2]);
        }
      }
    }
    // label spot = longest segment
    // (a decision's first segment hugs the slanted diamond edge, so prefer a later one)
    let best = 0,
      bi = 0;
    const skipFirst = p.src.shape === 'decision' && pts.length > 2;
    for (let i = skipFirst ? 1 : 0; i < pts.length - 1; i++) {
      const l = Math.abs(pts[i + 1].x - pts[i].x) + Math.abs(pts[i + 1].y - pts[i].y);
      if (l > best) {
        best = l;
        bi = i;
      }
    }
    const a = pts[bi],
      b = pts[bi + 1];
    const tt = p.src.shape === 'decision' && pts.length === 2 ? 0.65 : 0.5;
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
  return routes;
}
