import type { Diagram } from './types';

export interface Analysis {
  inDeg: Record<string, number>;
  outDeg: Record<string, number>;
  busiest: { id: string; label: string; degree: number }[];
  starts: string[];
  ends: string[];
  orphans: string[];
  hasLoop: boolean;
  suggestedType: 'flowchart' | 'state' | 'tree' | 'architecture';
  suggestedHighlight: string | null;
  warnings: string[];
}

export function analyze(d: Diagram): Analysis {
  const inDeg: Record<string, number> = {};
  const outDeg: Record<string, number> = {};
  const adj = new Map<string, string[]>();
  const label = new Map(d.nodes.map((n) => [n.id, n.label || n.id]));
  for (const n of d.nodes) {
    inDeg[n.id] = 0;
    outDeg[n.id] = 0;
    adj.set(n.id, []);
  }
  for (const e of d.edges) {
    const fwd = e.direction !== 'none';
    outDeg[e.source]++;
    inDeg[e.target]++;
    if (e.direction === 'both') {
      outDeg[e.target]++;
      inDeg[e.source]++;
    }
    if (fwd) adj.get(e.source)?.push(e.target);
    if (e.direction === 'both') adj.get(e.target)?.push(e.source);
  }
  const real = d.nodes.filter((n) => n.shape !== 'group');
  const deg = (id: string) => inDeg[id] + outDeg[id];
  const busiest = [...real]
    .sort((a, b) => deg(b.id) - deg(a.id))
    .slice(0, 5)
    .filter((n) => deg(n.id) > 0)
    .map((n) => ({ id: n.id, label: n.label, degree: deg(n.id) }));
  const starts = real.filter((n) => inDeg[n.id] === 0 && outDeg[n.id] > 0).map((n) => n.id);
  const ends = real.filter((n) => outDeg[n.id] === 0 && inDeg[n.id] > 0).map((n) => n.id);
  const orphans = real.filter((n) => deg(n.id) === 0).map((n) => n.id);

  // loop detection (iterative DFS, colours)
  const colour = new Map<string, 0 | 1 | 2>();
  let hasLoop = false;
  for (const n of d.nodes) {
    if (colour.get(n.id)) continue;
    const stack: [string, number][] = [[n.id, 0]];
    colour.set(n.id, 1);
    while (stack.length && !hasLoop) {
      const top = stack[stack.length - 1];
      const nxt = adj.get(top[0])![top[1]++];
      if (nxt === undefined) {
        colour.set(top[0], 2);
        stack.pop();
      } else if (colour.get(nxt) === 1) hasLoop = true;
      else if (!colour.get(nxt)) {
        colour.set(nxt, 1);
        stack.push([nxt, 0]);
      }
    }
  }

  const decisions = real.filter((n) => n.shape === 'decision').length;
  const terminals = real.filter((n) => n.shape === 'terminal').length;
  let suggestedType: Analysis['suggestedType'] = 'architecture';
  if (decisions > 0) suggestedType = 'flowchart';
  else if (terminals > 0 && hasLoop) suggestedType = 'state';
  else if (starts.length === 1 && !hasLoop && d.edges.length === real.length - 1)
    suggestedType = 'tree';

  const suggestedHighlight = starts[0] ?? busiest[0]?.id ?? null;

  const warnings: string[] = [];
  if (real.length > 9 || d.edges.length > 12)
    warnings.push(
      `Large diagram (${real.length} nodes, ${d.edges.length} edges) — consider splitting.`,
    );
  for (const n of real) {
    if (n.shape !== 'decision') continue;
    const exits = d.edges.filter((e) => e.source === n.id);
    if (exits.some((e) => !e.label))
      warnings.push(`Decision "${label.get(n.id)}" has an unlabeled exit.`);
    if (exits.length >= 4)
      warnings.push(`Decision "${label.get(n.id)}" has ${exits.length} exits.`);
  }
  return {
    inDeg,
    outDeg,
    busiest,
    starts,
    ends,
    orphans,
    hasLoop,
    suggestedType,
    suggestedHighlight,
    warnings,
  };
}
