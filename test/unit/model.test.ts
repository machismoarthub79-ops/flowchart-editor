import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/model/analyze';
import { fromLegacy, isLegacy } from '../../src/model/legacy';
import { normalize } from '../../src/model/normalize';
import { repair } from '../../src/model/repair';
import { serialize } from '../../src/model/serialize';
import { validate } from '../../src/model/validate';
import type { Diagram } from '../../src/model/types';

describe('repair', () => {
  it('strips fences and prose', () => {
    const r = repair(
      'Sure! Here you go:\n```json\n{"version":1,"nodes":[],"edges":[]}\n```\nHope it helps.',
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.fixes).toContain('Removed code fence');
  });
  it('removes trailing commas, comments, smart quotes', () => {
    const r = repair(
      '{ // c\n “version”: 1, "nodes": [ {"id":"a","label":"x",}, ], "edges": [] /* x */ }',
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect((r.value as { nodes: unknown[] }).nodes).toHaveLength(1);
  });
  it('keeps commas and // inside strings', () => {
    const r = repair('{"a":"http://x.y, }"}');
    expect(r.ok && (r.value as { a: string }).a).toBe('http://x.y, }');
  });
  it('reports line/column on failure', () => {
    const r = repair('{\n "a": 1\n "b": 2\n}');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.line).toBeGreaterThan(0);
      expect(r.error.hint.length).toBeGreaterThan(5);
    }
  });
  it('flags empty text', () => {
    const r = repair('   ');
    expect(r.ok).toBe(false);
  });
});

describe('normalize', () => {
  const messy = {
    version: 1,
    nodes: [
      { label: 'Start', shape: 'oval-ish' },
      { id: 'a', label: 'Check', shape: 'decision', role: 'weird', extra: 1 },
      { id: 'a', label: 'Dup id' },
      { id: 'c', label: 'Check', shape: 'decision' },
    ],
    edges: [
      { source: 'a', target: 'nope' },
      { id: 'e', source: 'a', target: 'c', label: ' this label is way too long ' },
      { id: 'e', source: 'a', target: 'c', label: 'x' },
    ],
  };
  it('always yields a schema-valid diagram and records fixes', () => {
    const { diagram, changes } = normalize(messy);
    expect(validate(diagram)).toEqual([]);
    expect(changes.length).toBeGreaterThan(3);
    expect(diagram.nodes.find((n) => n.label === 'Start')?.shape).toBe('step');
    expect(diagram.nodes.find((n) => n.id === 'a')?.role).toBe('default');
    expect(
      diagram.edges.every(
        (e) => (e.label ?? '').length <= 14 && e.label === (e.label ?? '').toUpperCase(),
      ),
    ).toBe(true);
    expect(new Set(diagram.nodes.map((n) => n.id)).size).toBe(diagram.nodes.length);
    expect(new Set(diagram.edges.map((e) => e.id)).size).toBe(diagram.edges.length);
  });
  it('merges duplicate-label nodes and redirects edges', () => {
    const { diagram } = normalize({
      version: 1,
      nodes: [
        { id: 'a', label: 'Same' },
        { id: 'b', label: 'Same' },
        { id: 'c', label: 'Other' },
      ],
      edges: [{ id: 'e1', source: 'b', target: 'c' }],
    });
    expect(diagram.nodes).toHaveLength(2);
    expect(diagram.edges[0].source).toBe('a');
  });
  it('detaches invalid parents and group cycles', () => {
    const { diagram } = normalize({
      version: 1,
      nodes: [
        { id: 'g1', label: 'G1', shape: 'group', parent: 'g2' },
        { id: 'g2', label: 'G2', shape: 'group', parent: 'g1' },
        { id: 'x', label: 'X', parent: 'missing' },
      ],
      edges: [],
    });
    expect(diagram.nodes.find((n) => n.id === 'x')?.parent).toBeNull();
    expect(validate(diagram)).toEqual([]);
    const g1 = diagram.nodes.find((n) => n.id === 'g1')!;
    const g2 = diagram.nodes.find((n) => n.id === 'g2')!;
    expect(!(g1.parent === 'g2' && g2.parent === 'g1')).toBe(true);
  });
  it('is idempotent on clean input', () => {
    const clean: Diagram = {
      version: 1,
      meta: { title: 'T' },
      nodes: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      edges: [{ id: 'e1', source: 'a', target: 'b' }],
    };
    const once = normalize(clean);
    expect(once.changes).toEqual([]);
    expect(normalize(once.diagram).diagram).toEqual(once.diagram);
  });
  it('clamps confidence', () => {
    const { diagram } = normalize({
      version: 1,
      nodes: [{ id: 'a', label: 'A', confidence: 7 }],
      edges: [],
    });
    expect(diagram.nodes[0].confidence).toBe(1);
  });
});

describe('legacy', () => {
  it('detects and maps boxes/connections', () => {
    const old = {
      title: 'Old',
      boxes: [
        { key: 'a', text: 'Begin', type: 'start' },
        { key: 'b', text: 'Is it?', type: 'diamond' },
      ],
      connections: [{ from: 'a', to: 'b', text: 'go', dashed: true }],
    };
    expect(isLegacy(old)).toBe(true);
    const d = fromLegacy(old)!;
    expect(d.nodes[0]).toMatchObject({ id: 'a', label: 'Begin', shape: 'terminal' });
    expect(d.nodes[1].shape).toBe('decision');
    expect(d.edges[0]).toMatchObject({ source: 'a', target: 'b', style: 'dashed' });
    expect(validate(normalize(old).diagram)).toEqual([]);
  });
  it('v1 is not legacy', () => {
    expect(isLegacy({ version: 1, nodes: [], edges: [] })).toBe(false);
  });
});

describe('serialize', () => {
  it('writes coordinates only for pinned nodes and is stable', () => {
    const d: Diagram = {
      version: 1,
      nodes: [
        { id: 'a', label: 'A', x: 4, y: 8, w: 100, h: 40 },
        { id: 'b', label: 'B', x: 12, y: 16, pinned: true },
      ],
      edges: [],
    };
    const s = serialize(d);
    const j = JSON.parse(s);
    expect(j.nodes[0].x).toBeUndefined();
    expect(j.nodes[1].x).toBe(12);
    expect(serialize(JSON.parse(s))).toBe(s);
    expect(s.endsWith('\n')).toBe(true);
  });
});

describe('validate', () => {
  it('rejects unknown fields and dangling edges', () => {
    expect(
      validate({ version: 1, nodes: [{ id: 'a', label: 'A', bogus: 1 }], edges: [] }).length,
    ).toBeGreaterThan(0);
    expect(
      validate({
        version: 1,
        nodes: [{ id: 'a', label: 'A' }],
        edges: [{ id: 'e', source: 'a', target: 'z' }],
      }).some((i) => /does not exist/.test(i.message)),
    ).toBe(true);
  });
  it('rejects script-ish content only by schema shape, never executes it', () => {
    const { diagram } = normalize({
      version: 1,
      nodes: [{ id: 'a', label: '<img src=x onerror=alert(1)>' }],
      edges: [],
    });
    expect(diagram.nodes[0].label).toContain('<img'); // kept as plain text; rendering uses textContent
  });
});

describe('analyze', () => {
  const d: Diagram = {
    version: 1,
    nodes: [
      { id: 's', label: 'Start', shape: 'terminal' },
      { id: 'd', label: 'Ok?', shape: 'decision' },
      { id: 'a', label: 'A' },
      { id: 'o', label: 'Lonely' },
    ],
    edges: [
      { id: '1', source: 's', target: 'd' },
      { id: '2', source: 'd', target: 'a', label: 'YES' },
      { id: '3', source: 'd', target: 's' },
    ],
  };
  it('finds starts/ends/orphans/loops and flow warnings', () => {
    const a = analyze(d);
    expect(a.orphans).toEqual(['o']);
    expect(a.hasLoop).toBe(true);
    expect(a.ends).toEqual(['a']);
    expect(a.suggestedType).toBe('flowchart');
    expect(a.warnings.some((w) => /unlabeled exit/.test(w))).toBe(true);
  });
  it('warns when large', () => {
    const nodes = Array.from({ length: 10 }, (_, i) => ({ id: `n${i}`, label: `N${i}` }));
    expect(
      analyze({ version: 1, nodes, edges: [] }).warnings.some((w) => /splitting/.test(w)),
    ).toBe(true);
  });
});
