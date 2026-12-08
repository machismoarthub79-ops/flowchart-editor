import type { Box, Diagram, Direction } from '../model/types';
import { normalize } from '../model/normalize';
import { repair } from '../model/repair';
import { serialize } from '../model/serialize';
import type { Settings, WebviewMessage } from '../protocol';
import type { Finding } from './checks/geometry';
import type { Route } from './layout/route';

declare function acquireVsCodeApi(): {
  postMessage(m: WebviewMessage): void;
  getState(): unknown;
  setState(s: unknown): void;
};
export const vscode = acquireVsCodeApi();
export const post = (m: WebviewMessage): void => vscode.postMessage(m);

export interface ViewXform {
  x: number;
  y: number;
  k: number;
}

export const S = {
  version: 0,
  text: '',
  diagram: null as Diagram | null,
  error: undefined as string | undefined,
  fixes: [] as string[],
  settings: {
    layoutDirection: 'TB',
    gridSnap: true,
    exportScale: 2,
    exportBackground: 'paper',
    pdfPageSize: 'fit',
    theme: 'auto',
    showConfidenceMarks: true,
  } as Settings,
  layoutKey: '',
  auto: new Map<string, Box>(),
  boxes: new Map<string, Box>(),
  routes: new Map<string, Route>(),
  direction: 'TB' as Direction,
  selection: new Set<string>(),
  view: ((vscode.getState() as { view?: ViewXform } | undefined)?.view ?? {
    x: 0,
    y: 0,
    k: 1,
  }) as ViewXform,
  findings: [] as Finding[],
  refPhoto: undefined as string | undefined,
  refOpacity: 0.35,
  pendingEdit: undefined as string | undefined,
  fitOnNext: true,
};

/** Hooks filled in by main.ts so modules do not import each other cyclically. */
export const hooks = {
  refresh: (): void => {},
  /** Re-render from current boxes. `reroute` recomputes arrow routes first (during drags). */
  redraw: (_reroute?: boolean): void => {},
  toast: (_m: string): void => {},
};

let inflight = false;
let queued: string | null = null;
let lastSent = '';

function send(text: string): void {
  if (inflight) {
    queued = text;
    return;
  }
  inflight = true;
  lastSent = text;
  post({ type: 'edit', baseVersion: S.version, text });
}

/** Apply a mutation to a copy of the diagram, write it to the document, re-render. */
export function commit(mutate: (d: Diagram) => void): void {
  if (!S.diagram) return;
  const d = structuredClone(S.diagram);
  mutate(d);
  const text = serialize(d);
  S.diagram = d;
  S.text = text;
  S.error = undefined;
  S.fixes = [];
  send(text);
  hooks.refresh();
}

/** Parse + normalise document text into S.diagram (keeps the last good diagram on error). */
export function load(text: string, error?: string): void {
  S.text = text;
  S.error = error;
  S.fixes = [];
  if (!text.trim()) {
    S.diagram = null;
    hooks.refresh();
    return;
  }
  const r = repair(text);
  if (!r.ok) {
    S.error = `Line ${r.error.line}, col ${r.error.column}: ${r.error.message}. ${r.error.hint}`;
    hooks.refresh();
    return;
  }
  const n = normalize(r.value);
  S.diagram = n.diagram;
  S.fixes = [...r.fixes, ...n.changes.map((c) => c.detail)];
  const ids = new Set(n.diagram.nodes.map((x) => x.id).concat(n.diagram.edges.map((e) => e.id)));
  for (const id of [...S.selection]) if (!ids.has(id)) S.selection.delete(id);
  hooks.refresh();
}

/** Host sent the document text. Returns true if it was an echo of our own edit. */
export function onHostText(version: number, text: string, error?: string): void {
  S.version = version;
  if (inflight && text === lastSent) {
    inflight = false;
    if (queued !== null) {
      const q = queued;
      queued = null;
      send(q);
    }
    return; // our own edit — already rendered optimistically
  }
  inflight = false;
  queued = null;
  if (text === S.text && !error) return;
  load(text, error);
}

export function nextId(prefix: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  let i = 1;
  while (set.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

export function saveView(): void {
  vscode.setState({ view: S.view });
}
