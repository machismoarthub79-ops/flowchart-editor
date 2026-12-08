import type { P } from '../layout/route';

const R = 8;
/** Radius of a line hop (the little bridge where one arrow crosses another). */
export const HOP = 5;

/** hops[segmentIndex] = x positions (on that horizontal segment) where the line jumps over another arrow */
export type Hops = Map<number, number[]>;

/**
 * Polyline → SVG path with rounded right-angle corners and optional hops.
 * Ends `trimStart` / `trimEnd` px early so arrowheads don't poke through the stroke.
 * Hops are drawn only on horizontal segments (horizontal lines jump over vertical ones).
 */
export function roundedPath(pts: P[], trimStart = 0, trimEnd = 0, hops?: Hops): string {
  const p = pts.map((q) => ({ ...q }));
  const shorten = (a: P, b: P, by: number) => {
    const dx = Math.sign(a.x - b.x),
      dy = Math.sign(a.y - b.y);
    const len = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    const k = Math.min(by, Math.max(0, len - 1));
    b.x += dx * k;
    b.y += dy * k;
  };
  if (p.length >= 2) {
    if (trimEnd) shorten(p[p.length - 2], p[p.length - 1], trimEnd);
    if (trimStart) shorten(p[1], p[0], trimStart);
  }
  let d = `M${p[0].x},${p[0].y}`;
  /** straight run from `from` to `to` along segment `seg`, with hops */
  const run = (seg: number, from: P, to: P) => {
    const xs = hops?.get(seg);
    if (xs && from.y === to.y) {
      const dir = Math.sign(to.x - from.x);
      const sorted = [...xs].sort((a, b) => (a - b) * dir);
      for (const x of sorted) {
        if (Math.abs(x - from.x) < HOP + 1 || Math.abs(x - to.x) < HOP + 1) continue; // no room
        if ((x - from.x) * dir <= 0 || (to.x - x) * dir <= 0) continue;
        // sweep 1 = clockwise on screen: bulges up when travelling right, so flip for leftwards
        d += ` L${x - dir * HOP},${from.y} A${HOP},${HOP} 0 0 ${dir > 0 ? 1 : 0} ${x + dir * HOP},${from.y}`;
      }
    }
    d += ` L${to.x},${to.y}`;
  };
  let cur = p[0];
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1],
      b = p[i],
      c = p[i + 1];
    const l1 = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    const l2 = Math.abs(c.x - b.x) + Math.abs(c.y - b.y);
    const r = Math.min(l1 < 16 || l2 < 16 ? 6 : R, l1 / 2, l2 / 2);
    const s1 = { x: b.x - Math.sign(b.x - a.x) * r, y: b.y - Math.sign(b.y - a.y) * r };
    const s2 = { x: b.x + Math.sign(c.x - b.x) * r, y: b.y + Math.sign(c.y - b.y) * r };
    run(i - 1, cur, s1);
    d += ` Q${b.x},${b.y} ${s2.x},${s2.y}`;
    cur = s2;
  }
  run(p.length - 2, cur, p[p.length - 1]);
  return d;
}
