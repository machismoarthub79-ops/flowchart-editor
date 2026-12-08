import { describe, expect, it } from 'vitest';
import { routeAll } from '../../src/webview/layout/route';
import type { Box, Diagram } from '../../src/model/types';

const box = (x: number, y: number, w = 160, h = 48): Box => ({ x, y, w, h });

describe('routeAll', () => {
  const d: Diagram = {
    version: 1,
    nodes: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, label: id })),
    edges: [
      { id: '1', source: 'a', target: 'b' },
      { id: '2', source: 'a', target: 'c' },
      { id: '3', source: 'b', target: 'd' },
      { id: '4', source: 'c', target: 'd' },
      { id: '5', source: 'd', target: 'a' }, // back edge
      { id: '6', source: 'b', target: 'c' }, // same rank
    ],
  };
  const boxes = new Map<string, Box>([
    ['a', box(120, 0)],
    ['b', box(0, 120)],
    ['c', box(240, 120)],
    ['d', box(120, 240)],
    ['e', box(400, 100)],
  ]);
  for (const dir of ['TB', 'LR'] as const) {
    it(`never produces slanted segments (${dir})`, () => {
      const b =
        dir === 'LR'
          ? new Map([...boxes].map(([k, v]) => [k, { x: v.y * 2, y: v.x, w: v.w, h: v.h }]))
          : boxes;
      const routes = routeAll(d, b, dir);
      expect(routes.size).toBe(d.edges.length);
      for (const r of routes.values()) {
        expect(r.points.length).toBeGreaterThanOrEqual(2);
        for (let i = 0; i < r.points.length - 1; i++) {
          const p = r.points[i],
            q = r.points[i + 1];
          expect(p.x === q.x || p.y === q.y).toBe(true);
        }
      }
    });
  }
  it('spreads ports on a shared side at least 12px apart', () => {
    const routes = routeAll(d, boxes, 'TB');
    const a1 = routes.get('1')!.points[0],
      a2 = routes.get('2')!.points[0];
    expect(Math.abs(a1.x - a2.x)).toBeGreaterThanOrEqual(12);
  });
  it('routes around a box in the way', () => {
    const dd: Diagram = {
      version: 1,
      nodes: ['a', 'b', 'm'].map((id) => ({ id, label: id })),
      edges: [{ id: '1', source: 'a', target: 'b' }],
    };
    const bx = new Map<string, Box>([
      ['a', box(0, 0)],
      ['b', box(0, 300)],
      ['m', box(0, 120)],
    ]);
    const r = routeAll(dd, bx, 'TB').get('1')!;
    const m = bx.get('m')!;
    for (let i = 0; i < r.points.length - 1; i++) {
      const p = r.points[i],
        q = r.points[i + 1];
      const inside =
        Math.max(p.x, q.x) > m.x &&
        Math.min(p.x, q.x) < m.x + m.w &&
        Math.max(p.y, q.y) > m.y &&
        Math.min(p.y, q.y) < m.y + m.h;
      expect(inside).toBe(false);
    }
  });
});
