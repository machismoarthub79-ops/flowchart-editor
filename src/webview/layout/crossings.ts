import type { Hops } from '../render/path';
import { HOP } from '../render/path';
import type { P, Route } from './route';

export interface Crossing {
  /** edge whose (horizontal) line jumps */
  hopper: string;
  /** edge that is jumped over (vertical line) */
  over: string;
  x: number;
  y: number;
  /** segment index on the hopper */
  seg: number;
  /** false when there is no room to draw a hop (too close to a corner or another hop) */
  drawn: boolean;
}

const MARGIN = 14; // keep hops clear of rounded corners (r=8) and arrowheads

/**
 * Find every place where two arrows cross at right angles. The horizontal line is the one
 * that jumps over the vertical one. Touching ends and T-junctions are not crossings.
 */
export function findCrossings(routes: Map<string, Route>): Crossing[] {
  type Seg = { e: string; i: number; a: P; b: P };
  const hs: Seg[] = [];
  const vs: Seg[] = [];
  for (const [e, r] of routes) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i],
        b = r.points[i + 1];
      if (a.y === b.y && a.x !== b.x) hs.push({ e, i, a, b });
      else if (a.x === b.x && a.y !== b.y) vs.push({ e, i, a, b });
    }
  }
  const out: Crossing[] = [];
  for (const h of hs) {
    const hx1 = Math.min(h.a.x, h.b.x),
      hx2 = Math.max(h.a.x, h.b.x);
    for (const v of vs) {
      if (v.e === h.e) continue;
      const vy1 = Math.min(v.a.y, v.b.y),
        vy2 = Math.max(v.a.y, v.b.y);
      const x = v.a.x,
        y = h.a.y;
      if (y <= vy1 + 1 || y >= vy2 - 1) continue; // ends on / touches the horizontal line
      if (x <= hx1 || x >= hx2) continue; // vertical is beyond the horizontal run
      const room = x - hx1 >= MARGIN && hx2 - x >= MARGIN;
      out.push({ hopper: h.e, over: v.e, x, y, seg: h.i, drawn: room });
    }
  }
  // two hops on one segment must not touch
  const bySeg = new Map<string, Crossing[]>();
  for (const c of out) {
    const k = `${c.hopper}#${c.seg}`;
    if (!bySeg.has(k)) bySeg.set(k, []);
    bySeg.get(k)!.push(c);
  }
  for (const list of bySeg.values()) {
    list.sort((a, b) => a.x - b.x);
    let last = -Infinity;
    for (const c of list) {
      if (!c.drawn) continue;
      if (c.x - last < 2 * HOP + 4) c.drawn = false;
      else last = c.x;
    }
  }
  return out;
}

/** Hop positions per edge, ready for roundedPath(). */
export function hopsByEdge(crossings: Crossing[]): Map<string, Hops> {
  const m = new Map<string, Hops>();
  for (const c of crossings) {
    if (!c.drawn) continue;
    if (!m.has(c.hopper)) m.set(c.hopper, new Map());
    const h = m.get(c.hopper)!;
    if (!h.has(c.seg)) h.set(c.seg, []);
    h.get(c.seg)!.push(c.x);
  }
  return m;
}
