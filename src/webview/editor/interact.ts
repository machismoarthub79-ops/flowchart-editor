import type { Box } from '../../model/types';
import { SVGNS } from '../render/shapes';
import { S, commit, hooks, saveView } from '../state';
import {
  addEdge,
  addNode,
  deleteSelection,
  descendants,
  duplicateSelection,
  nudge,
  setNodeProps,
} from './actions';
import { editPalette } from './palette';

const snap4 = (v: number) => Math.round(v / 4) * 4;

type Mode =
  | { kind: 'none' }
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | {
      kind: 'drag';
      sx: number;
      sy: number;
      start: Map<string, Box>;
      moved: boolean;
      primary: string;
    }
  | {
      kind: 'marquee';
      sx: number;
      sy: number;
      x: number;
      y: number;
      add: boolean;
      base: Set<string>;
    }
  | { kind: 'connect'; from: string; x: number; y: number }
  | { kind: 'reconnect'; edge: string; end: 'source' | 'target'; x: number; y: number };

let mode: Mode = { kind: 'none' };
let lastClick = { id: '', t: 0 };
let spaceDown = false;
let svg!: SVGSVGElement;
let stage!: HTMLElement;

export function toWorld(cx: number, cy: number): { x: number; y: number } {
  const r = svg.getBoundingClientRect();
  return { x: (cx - r.left - S.view.x) / S.view.k, y: (cy - r.top - S.view.y) / S.view.k };
}

function nodeAt(x: number, y: number, exclude?: string): string | undefined {
  let best: { id: string; area: number } | undefined;
  for (const n of S.diagram?.nodes ?? []) {
    if (n.id === exclude) continue;
    const b = S.boxes.get(n.id);
    if (!b || x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) continue;
    const area = b.w * b.h;
    if (!best || area < best.area) best = { id: n.id, area };
  }
  return best?.id;
}

export function fit(): void {
  const r = svg.getBoundingClientRect();
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const b of S.boxes.values()) {
    x1 = Math.min(x1, b.x);
    y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.w);
    y2 = Math.max(y2, b.y + b.h);
  }
  for (const rt of S.routes.values())
    for (const p of rt.points) {
      x1 = Math.min(x1, p.x);
      y1 = Math.min(y1, p.y);
      x2 = Math.max(x2, p.x);
      y2 = Math.max(y2, p.y);
    }
  if (!isFinite(x1) || r.width === 0) return;
  const pad = 40;
  const k = Math.min((r.width - 2 * pad) / (x2 - x1), (r.height - 2 * pad) / (y2 - y1), 1.5);
  S.view = {
    k,
    x: (r.width - (x2 - x1) * k) / 2 - x1 * k,
    y: (r.height - (y2 - y1) * k) / 2 - y1 * k,
  };
  saveView();
  hooks.redraw();
}

export function zoomBy(factor: number, cx?: number, cy?: number): void {
  const r = svg.getBoundingClientRect();
  const px = (cx ?? r.left + r.width / 2) - r.left;
  const py = (cy ?? r.top + r.height / 2) - r.top;
  const k = Math.min(4, Math.max(0.1, S.view.k * factor));
  S.view = {
    k,
    x: px - ((px - S.view.x) / S.view.k) * k,
    y: py - ((py - S.view.y) / S.view.k) * k,
  };
  saveView();
  hooks.redraw();
}

/** Inline label editor positioned over a node or an edge label. */
export function startEdit(id: string): void {
  const d = S.diagram;
  if (!d) return;
  const node = d.nodes.find((n) => n.id === id);
  const edge = d.edges.find((e) => e.id === id);
  let cx: number, cy: number, w: number, value: string;
  if (node) {
    const b = S.boxes.get(id);
    if (!b) return;
    const isGroup = node.shape === 'group';
    cx = isGroup ? b.x + Math.min(b.w, 160) / 2 : b.x + b.w / 2;
    cy = isGroup ? b.y + 14 : b.y + b.h / 2;
    w = isGroup ? Math.min(b.w, 160) : Math.max(120, b.w);
    value = node.label;
  } else if (edge) {
    const r = S.routes.get(id);
    if (!r?.label) return;
    cx = r.label.x + (r.label.orientation === 'v' ? 40 : 0);
    cy = r.label.y + (r.label.orientation === 'v' ? 0 : -14);
    w = 110;
    value = edge.label ?? '';
  } else return;
  const sr = svg.getBoundingClientRect();
  const stageR = stage.getBoundingClientRect();
  const input = document.createElement('input');
  input.className = 'dg-inline';
  input.value = value;
  input.setAttribute('aria-label', 'Edit label');
  input.style.left = `${sr.left - stageR.left + S.view.x + cx * S.view.k - (w * S.view.k) / 2}px`;
  input.style.top = `${sr.top - stageR.top + S.view.y + cy * S.view.k - 13}px`;
  input.style.width = `${w * S.view.k}px`;
  if (edge) input.maxLength = 14;
  stage.appendChild(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (ok: boolean) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    input.remove();
    if (ok && v !== value) {
      if (node)
        commit((dd) => {
          const n = dd.nodes.find((x) => x.id === id);
          if (n) n.label = v;
        });
      else
        commit((dd) => {
          const e = dd.edges.find((x) => x.id === id);
          if (e) {
            if (v) e.label = v.toUpperCase().slice(0, 14);
            else delete e.label;
          }
        });
    }
    svg.focus();
  };
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter') finish(true);
    else if (ev.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

function reparentAfterDrag(ids: string[]): void {
  const d = S.diagram;
  if (!d) return;
  const moved = d.nodes.filter((n) => ids.includes(n.id) && n.shape !== 'group');
  if (!moved.length) return;
  commit((dd) => {
    for (const mn of moved) {
      const n = dd.nodes.find((x) => x.id === mn.id)!;
      const b = S.boxes.get(n.id)!;
      const cx = b.x + b.w / 2,
        cy = b.y + b.h / 2;
      let best: { id: string; area: number } | undefined;
      for (const g of dd.nodes) {
        if (g.shape !== 'group' || g.id === n.id) continue;
        const gb = S.boxes.get(g.id);
        if (!gb) continue;
        // use the group box as it was before this drag (children may have stretched it): approximate by center test
        if (cx >= gb.x && cx <= gb.x + gb.w && cy >= gb.y && cy <= gb.y + gb.h) {
          const area = gb.w * gb.h;
          if (!best || area < best.area) best = { id: g.id, area };
        }
      }
      if (best) n.parent = best.id;
      else if (n.parent) n.parent = null;
    }
  });
}

export function setupInteractions(svgEl: SVGSVGElement, stageEl: HTMLElement): void {
  svg = svgEl;
  stage = stageEl;
  const palette = editPalette;
  void palette;

  svg.addEventListener('pointerdown', (ev) => {
    if (ev.target instanceof HTMLInputElement) return;
    svg.focus({ preventScroll: true });
    const t = ev.target as Element;
    const w = toWorld(ev.clientX, ev.clientY);
    if (ev.button === 1 || spaceDown) {
      mode = { kind: 'pan', sx: ev.clientX, sy: ev.clientY, vx: S.view.x, vy: S.view.y };
      svg.setPointerCapture(ev.pointerId);
      ev.preventDefault();
      return;
    }
    if (ev.button !== 0) return;
    const chip = t.closest('[data-chip]');
    if (chip) {
      const id = chip.getAttribute('data-chip')!;
      setNodeProps([id], { confidence: 1 });
      return;
    }
    const handle = t.closest('[data-handle]') as SVGElement | null;
    if (handle) {
      const kind = handle.getAttribute('data-handle');
      if (kind === 'connect')
        mode = { kind: 'connect', from: handle.getAttribute('data-node')!, x: w.x, y: w.y };
      else
        mode = {
          kind: 'reconnect',
          edge: handle.getAttribute('data-edge')!,
          end: kind as 'source' | 'target',
          x: w.x,
          y: w.y,
        };
      svg.setPointerCapture(ev.pointerId);
      return;
    }
    const nodeEl = t.closest('[data-id]');
    const edgeEl = t.closest('[data-edge]');
    // double-click is detected by hand: a re-render between the two clicks swallows the native event
    const hitId = nodeEl?.getAttribute('data-id') ?? edgeEl?.getAttribute('data-edge') ?? '';
    const now = performance.now();
    if (hitId && hitId === lastClick.id && now - lastClick.t < 400) {
      lastClick = { id: '', t: 0 };
      startEdit(hitId);
      ev.preventDefault();
      return;
    }
    lastClick = { id: hitId, t: now };
    if (nodeEl) {
      const id = nodeEl.getAttribute('data-id')!;
      if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
        if (S.selection.has(id)) S.selection.delete(id);
        else S.selection.add(id);
      } else if (!S.selection.has(id)) S.selection = new Set([id]);
      const start = new Map<string, Box>();
      for (const sid of S.selection) {
        const n = S.diagram?.nodes.find((x) => x.id === sid);
        if (!n) continue;
        const add = (i: string) => {
          const b = S.boxes.get(i);
          if (b) start.set(i, { ...b });
        };
        add(sid);
        if (n.shape === 'group') for (const c of descendants(S.diagram!, sid)) add(c);
      }
      mode = { kind: 'drag', sx: ev.clientX, sy: ev.clientY, start, moved: false, primary: id };
      svg.setPointerCapture(ev.pointerId);
      hooks.redraw();
      return;
    }
    if (edgeEl) {
      const id = edgeEl.getAttribute('data-edge')!;
      if (ev.shiftKey) S.selection.has(id) ? S.selection.delete(id) : S.selection.add(id);
      else S.selection = new Set([id]);
      hooks.redraw();
      return;
    }
    const base = ev.shiftKey ? new Set(S.selection) : new Set<string>();
    if (!ev.shiftKey) S.selection.clear();
    mode = { kind: 'marquee', sx: w.x, sy: w.y, x: w.x, y: w.y, add: ev.shiftKey, base };
    svg.setPointerCapture(ev.pointerId);
    hooks.redraw();
  });

  svg.addEventListener('pointermove', (ev) => {
    if (mode.kind === 'none') return;
    const w = toWorld(ev.clientX, ev.clientY);
    if (mode.kind === 'pan') {
      S.view = { ...S.view, x: mode.vx + ev.clientX - mode.sx, y: mode.vy + ev.clientY - mode.sy };
      hooks.redraw();
    } else if (mode.kind === 'drag') {
      const dx0 = (ev.clientX - mode.sx) / S.view.k;
      const dy0 = (ev.clientY - mode.sy) / S.view.k;
      if (!mode.moved && Math.hypot(dx0, dy0) * S.view.k < 3) return;
      mode.moved = true;
      let dx = dx0,
        dy = dy0;
      const p = mode.start.get(mode.primary);
      if (p && S.settings.gridSnap) {
        dx = snap4(p.x + dx0) - p.x;
        dy = snap4(p.y + dy0) - p.y;
      }
      for (const [id, b] of mode.start) S.boxes.set(id, { ...b, x: b.x + dx, y: b.y + dy });
      hooks.redraw(true);
    } else if (mode.kind === 'marquee') {
      mode.x = w.x;
      mode.y = w.y;
      const x1 = Math.min(mode.sx, w.x),
        x2 = Math.max(mode.sx, w.x),
        y1 = Math.min(mode.sy, w.y),
        y2 = Math.max(mode.sy, w.y);
      const sel = new Set(mode.base);
      for (const n of S.diagram?.nodes ?? []) {
        const b = S.boxes.get(n.id);
        if (b && n.shape !== 'group' && b.x < x2 && b.x + b.w > x1 && b.y < y2 && b.y + b.h > y1)
          sel.add(n.id);
      }
      S.selection = sel;
      hooks.redraw();
    } else {
      mode.x = w.x;
      mode.y = w.y;
      hooks.redraw();
    }
  });

  const end = (ev: PointerEvent) => {
    const m = mode;
    mode = { kind: 'none' };
    if (m.kind === 'none') return;
    if (svg.hasPointerCapture(ev.pointerId)) svg.releasePointerCapture(ev.pointerId);
    const w = toWorld(ev.clientX, ev.clientY);
    if (m.kind === 'drag') {
      if (!m.moved || !S.diagram) {
        hooks.redraw();
        return;
      }
      const ids = [...m.start.keys()];
      const boxes = new Map(ids.map((id) => [id, S.boxes.get(id)!]));
      commit((d) => {
        for (const n of d.nodes) {
          const b = boxes.get(n.id);
          if (!b) continue;
          if (n.shape === 'group' && d.nodes.some((c) => c.parent === n.id)) continue;
          n.x = snap4(b.x);
          n.y = snap4(b.y);
          n.pinned = true;
        }
      });
      reparentAfterDrag(ids.filter((i) => i === m.primary || S.selection.has(i)));
    } else if (m.kind === 'connect') {
      const target = nodeAt(w.x, w.y, m.from);
      if (target) addEdge(m.from, target);
      else hooks.redraw();
    } else if (m.kind === 'reconnect') {
      const e = S.diagram?.edges.find((x) => x.id === m.edge);
      const other = e ? (m.end === 'source' ? e.target : e.source) : undefined;
      const target = nodeAt(w.x, w.y);
      if (e && target && target !== other)
        commit((d) => {
          const ee = d.edges.find((x) => x.id === m.edge);
          if (ee) ee[m.end] = target;
        });
      else hooks.redraw();
    } else hooks.redraw();
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);

  svg.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      const f = Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0015));
      zoomBy(f, ev.clientX, ev.clientY);
    },
    { passive: false },
  );

  svg.addEventListener('focusin', (ev) => {
    const g = (ev.target as Element).closest?.('[data-id]');
    if (g && ev.target === g) {
      const id = g.getAttribute('data-id')!;
      if (!S.selection.has(id)) {
        S.selection = new Set([id]);
        hooks.redraw();
        // redraw rebuilds the DOM; keep keyboard focus on the same node
        queueMicrotask(() =>
          (svg.querySelector(`[data-id="${CSS.escape(id)}"]`) as SVGElement | null)?.focus(),
        );
      }
    }
  });

  window.addEventListener('keyup', (ev) => {
    if (ev.code === 'Space') {
      spaceDown = false;
      svg.classList.remove('panning');
    }
  });
  svg.addEventListener('keydown', (ev) => {
    const mod = ev.ctrlKey || ev.metaKey;
    if (ev.code === 'Space') {
      spaceDown = true;
      svg.classList.add('panning');
      ev.preventDefault();
      return;
    }
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      deleteSelection();
      ev.preventDefault();
    } else if (mod && ev.key.toLowerCase() === 'd') {
      duplicateSelection();
      ev.preventDefault();
    } else if (mod && ev.key.toLowerCase() === 'a') {
      S.selection = new Set(S.diagram?.nodes.filter((n) => n.shape !== 'group').map((n) => n.id));
      hooks.redraw();
      ev.preventDefault();
    } else if (ev.key === 'F2') {
      const id = [...S.selection][0];
      if (id) startEdit(id);
      ev.preventDefault();
    } else if (ev.key === 'A' && ev.shiftKey && !mod) {
      addNode('step');
      ev.preventDefault();
    } else if (ev.key === 'Escape') {
      S.selection.clear();
      hooks.redraw();
    } else if (ev.key === '+' || ev.key === '=') zoomBy(1.2);
    else if (ev.key === '-') zoomBy(1 / 1.2);
    else if (ev.key.startsWith('Arrow') && S.selection.size) {
      const step = ev.shiftKey ? 16 : 4;
      nudge(
        ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0,
        ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0,
      );
      ev.preventDefault();
    } else if (ev.key === 'Enter') {
      const g = (ev.target as Element).closest?.('[data-id]');
      if (g) {
        S.selection = new Set([g.getAttribute('data-id')!]);
        hooks.redraw();
      }
    }
  });
}

/** Overlay: selection handles, marquee, rubber band. Returns an SVG group. */
export function drawOverlay(parent: SVGGElement, accent: string): void {
  const m = mode;
  const mk = (tag: string, a: Record<string, string | number>) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v));
    parent.appendChild(e);
    return e as SVGElement;
  };
  if (m.kind === 'marquee') {
    const r = mk('rect', {
      x: Math.min(m.sx, m.x),
      y: Math.min(m.sy, m.y),
      width: Math.abs(m.x - m.sx),
      height: Math.abs(m.y - m.sy),
      fill: 'none',
      'stroke-dasharray': '4,3',
      'pointer-events': 'none',
    });
    r.style.stroke = accent;
  }
  if (m.kind === 'connect' || m.kind === 'reconnect') {
    let a: { x: number; y: number } | undefined;
    if (m.kind === 'connect') {
      const b = S.boxes.get(m.from);
      if (b) a = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    } else {
      const e = S.diagram?.edges.find((x) => x.id === m.edge);
      const r = S.routes.get(m.edge);
      if (e && r) a = m.end === 'target' ? r.points[0] : r.points[r.points.length - 1];
    }
    if (a) {
      const l = mk('line', {
        x1: a.x,
        y1: a.y,
        x2: m.x,
        y2: m.y,
        'stroke-dasharray': '4,3',
        'pointer-events': 'none',
      });
      l.style.stroke = accent;
    }
  }
  if (m.kind === 'drag' && m.moved) return;
  // handles on a single selected node / edge
  if (S.selection.size !== 1) return;
  const id = [...S.selection][0];
  const node = S.diagram?.nodes.find((n) => n.id === id);
  if (node && node.shape !== 'merge') {
    const b = S.boxes.get(id);
    if (!b) return;
    const pts: [number, number][] = [
      [b.x + b.w / 2, b.y - 8],
      [b.x + b.w / 2, b.y + b.h + 8],
      [b.x - 8, b.y + b.h / 2],
      [b.x + b.w + 8, b.y + b.h / 2],
    ];
    for (const [x, y] of pts) {
      const h = mk('circle', {
        cx: x,
        cy: y,
        r: 5,
        'data-handle': 'connect',
        'data-node': id,
        class: 'dg-handle',
      });
      h.style.stroke = accent;
    }
  }
  const edge = S.diagram?.edges.find((e) => e.id === id);
  const r = edge ? S.routes.get(id) : undefined;
  if (edge && r) {
    const a = r.points[0],
      z = r.points[r.points.length - 1];
    for (const [p, kind] of [
      [a, 'source'],
      [z, 'target'],
    ] as const) {
      const h = mk('circle', {
        cx: p.x,
        cy: p.y,
        r: 5,
        'data-handle': kind,
        'data-edge': id,
        class: 'dg-handle',
      });
      h.style.stroke = accent;
    }
  }
}
