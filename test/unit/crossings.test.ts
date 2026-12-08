import { describe, expect, it } from 'vitest';
import { findCrossings, hopsByEdge } from '../../src/webview/layout/crossings';
import { roundedPath } from '../../src/webview/render/path';
import type { Route } from '../../src/webview/layout/route';

const route = (...pts: [number, number][]): Route => ({
  points: pts.map(([x, y]) => ({ x, y })),
  srcSide: 'bottom',
  tgtSide: 'top',
});

describe('crossings', () => {
  it('finds a plus-shaped crossing; the horizontal line hops', () => {
    const routes = new Map([
      ['h', route([0, 50], [100, 50])],
      ['v', route([50, 0], [50, 100])],
    ]);
    const c = findCrossings(routes);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ hopper: 'h', over: 'v', x: 50, y: 50, drawn: true });
  });
  it('ignores T-junctions and touching ends', () => {
    const routes = new Map([
      ['h', route([0, 50], [100, 50])],
      ['v', route([50, 50], [50, 100])], // starts on the line
      ['w', route([70, 0], [70, 50])], // ends on the line
    ]);
    expect(findCrossings(routes)).toHaveLength(0);
  });
  it('ignores arrows that do not meet', () => {
    const routes = new Map([
      ['h', route([0, 50], [40, 50])],
      ['v', route([50, 0], [50, 100])],
    ]);
    expect(findCrossings(routes)).toHaveLength(0);
  });
  it('flags crossings too near a corner as not drawn', () => {
    const routes = new Map([
      ['h', route([0, 50], [100, 50])],
      ['v', route([6, 0], [6, 100])],
    ]);
    const c = findCrossings(routes);
    expect(c).toHaveLength(1);
    expect(c[0].drawn).toBe(false);
    expect(hopsByEdge(c).size).toBe(0);
  });
  it('does not draw two overlapping hops on one segment', () => {
    const routes = new Map([
      ['h', route([0, 50], [200, 50])],
      ['v1', route([100, 0], [100, 100])],
      ['v2', route([104, 0], [104, 100])],
    ]);
    const c = findCrossings(routes);
    expect(c).toHaveLength(2);
    expect(c.filter((x) => x.drawn)).toHaveLength(1);
  });
  it('never hops an edge over itself', () => {
    const routes = new Map([['u', route([0, 0], [100, 0], [100, 100], [50, 100], [50, -50])]]);
    expect(findCrossings(routes)).toHaveLength(0);
  });
});

describe('roundedPath hops', () => {
  it('adds an arc on the horizontal segment, bulging up either direction', () => {
    const right = roundedPath(
      [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      0,
      0,
      new Map([[0, [50]]]),
    );
    expect(right).toContain('A5,5 0 0 1 55,50');
    const left = roundedPath(
      [
        { x: 100, y: 50 },
        { x: 0, y: 50 },
      ],
      0,
      0,
      new Map([[0, [50]]]),
    );
    expect(left).toContain('A5,5 0 0 0 45,50');
  });
  it('is unchanged without hops', () => {
    expect(
      roundedPath([
        { x: 0, y: 0 },
        { x: 0, y: 40 },
      ]),
    ).toBe('M0,0 L0,40');
  });
});
