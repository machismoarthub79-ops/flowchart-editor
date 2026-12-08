import type { Box, DEdge, DNode, Diagram } from '../../model/types';
import { analyze } from '../../model/analyze';
import { LABEL_FONT, measure, sizeFor } from '../layout/layout';
import type { P, Route } from '../layout/route';
import { drawShape, el, paint, roleStyle } from './shapes';
import type { Palette } from './theme';

export interface View {
  d: Diagram;
  boxes: Map<string, Box>;
  routes: Map<string, Route>;
}

export interface RenderOpts {
  palette: Palette;
  /** export mode: no handles, no selection, no confidence marks, literal attrs */
  exportMode: boolean;
  selection: Set<string>;
  showConfidence: boolean;
  background: 'paper' | 'transparent';
}

export interface Rendered {
  nodeEls: Map<string, SVGGElement>;
  edgeEls: Map<string, SVGGElement>;
  bounds: Box;
}

const R = 8;

/** Polyline → path with rounded right-angle corners. Ends `trimEnd`/`trimStart` px early for arrowheads. */
export function roundedPath(pts: P[], trimStart = 0, trimEnd = 0): string {
  const p = pts.map((q) => ({ ...q }));
  const shorten = (a: P, b: P, by: number) => {
    // move b toward a by `by` px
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
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1],
      b = p[i],
      c = p[i + 1];
    const l1 = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    const l2 = Math.abs(c.x - b.x) + Math.abs(c.y - b.y);
    const r = Math.min(l1 < 16 || l2 < 16 ? 6 : R, l1 / 2, l2 / 2);
    const s1 = { x: b.x - Math.sign(b.x - a.x) * r, y: b.y - Math.sign(b.y - a.y) * r };
    const s2 = { x: b.x + Math.sign(c.x - b.x) * r, y: b.y + Math.sign(c.y - b.y) * r };
    d += ` L${s1.x},${s1.y} Q${b.x},${b.y} ${s2.x},${s2.y}`;
  }
  const last = p[p.length - 1];
  d += ` L${last.x},${last.y}`;
  return d;
}

function arrowHead(tip: P, from: P): string {
  const dx = Math.sign(tip.x - from.x),
    dy = Math.sign(tip.y - from.y);
  // 8 long, 6 wide
  const bx = tip.x - dx * 8,
    by = tip.y - dy * 8;
  const px = -dy * 3,
    py = dx * 3;
  return `${tip.x},${tip.y} ${bx + px},${by + py} ${bx - px},${by - py}`;
}

export const EDGE_LABEL_FONT = '8.5px ui-monospace, Menlo, Consolas, monospace';

function text(
  parent: Element,
  str: string,
  attrs: Record<string, string | number>,
  p: Palette,
  props: Record<string, string>,
): SVGTextElement {
  const t = el('text', attrs, parent);
  t.textContent = str; // textContent: never innerHTML
  paint(t, p, props);
  return t;
}

export function describe(d: Diagram): { title: string; desc: string } {
  const a = analyze(d);
  const real = d.nodes.filter((n) => n.shape !== 'group');
  const name = d.meta?.title || 'Diagram';
  const start = a.starts[0] ? d.nodes.find((n) => n.id === a.starts[0])?.label : undefined;
  const desc = `${(d.meta?.type ?? 'flowchart').replace(/^./, (c) => c.toUpperCase())} with ${real.length} nodes and ${d.edges.length} connections${start ? `, starting at "${start}"` : ''}.`;
  return { title: name, desc };
}

export function renderDiagram(svg: SVGSVGElement, v: View, o: RenderOpts): Rendered {
  const { palette: p } = o;
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const { title, desc } = describe(v.d);
  svg.setAttribute('role', o.exportMode ? 'img' : 'application');
  svg.setAttribute('aria-labelledby', 'dg-title dg-desc');
  const tEl = el('title', { id: 'dg-title' }, svg);
  tEl.textContent = title;
  const dEl = el('desc', { id: 'dg-desc' }, svg);
  dEl.textContent = desc;

  // ---- bounds
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  const grow = (x: number, y: number) => {
    x1 = Math.min(x1, x);
    y1 = Math.min(y1, y);
    x2 = Math.max(x2, x);
    y2 = Math.max(y2, y);
  };
  for (const b of v.boxes.values()) {
    grow(b.x, b.y);
    grow(b.x + b.w, b.y + b.h);
  }
  for (const r of v.routes.values()) for (const q of r.points) grow(q.x, q.y);
  if (!isFinite(x1)) {
    x1 = 0;
    y1 = 0;
    x2 = 200;
    y2 = 100;
  }
  const titleH = v.d.meta?.title && o.exportMode ? 40 : 0;
  const M = 32;
  const bounds: Box = {
    x: x1 - M,
    y: y1 - M - titleH,
    w: x2 - x1 + 2 * M,
    h: y2 - y1 + 2 * M + titleH,
  };

  const bg0 =
    o.exportMode && o.background === 'paper'
      ? el('rect', { x: 0, y: 0, width: 0, height: 0, fill: p.paper }, svg)
      : null;

  const gGroups = el('g', { 'data-layer': 'groups' }, svg);
  const gEdges = el('g', { 'data-layer': 'edges' }, svg);
  const gLabels = el('g', { 'data-layer': 'labels' }, svg);
  const gNodes = el('g', { 'data-layer': 'nodes' }, svg);
  const gOver = el('g', { 'data-layer': 'overlay' }, svg);

  const titleEl = titleH
    ? text(svg, v.d.meta!.title!, { x: 0, y: 0, 'font-size': 24 }, p, {
        fill: p.ink,
        'font-family': p.fontSerif,
      })
    : null;

  const nodeEls = new Map<string, SVGGElement>();
  const edgeEls = new Map<string, SVGGElement>();
  const nodeById = new Map(v.d.nodes.map((n) => [n.id, n]));

  // ---- nodes (groups first, behind)
  const drawNode = (n: DNode, parent: Element) => {
    const b = v.boxes.get(n.id);
    if (!b) return;
    const g = el(
      'g',
      { transform: `translate(${b.x},${b.y})`, 'data-id': n.id },
      parent,
    ) as SVGGElement;
    drawShape(g, n, b.w, b.h, p);
    const { lines } = sizeFor({ ...n, w: undefined, h: undefined });
    if (n.shape === 'group') {
      if (n.label)
        text(g, n.label, { x: 12, y: 18, 'font-size': 11 }, p, {
          fill: p.muted,
          'font-family': p.fontSans,
          'font-weight': '600',
        });
    } else if (n.shape !== 'merge') {
      const lh = 15;
      const totalH = lines.length * lh + (n.sublabel ? 13 : 0);
      let y = (b.h - totalH) / 2 + 11 + (n.shape === 'store' ? 4 : 0); // clear the cylinder lid
      for (const line of lines) {
        text(g, line, { x: b.w / 2, y, 'text-anchor': 'middle', 'font-size': 12 }, p, {
          fill: p.ink,
          'font-family': p.fontSans,
          'font-weight': '600',
        });
        y += lh;
      }
      if (n.sublabel)
        text(g, n.sublabel, { x: b.w / 2, y: y + 1, 'text-anchor': 'middle', 'font-size': 9 }, p, {
          fill: p.soft,
          'font-family': p.fontMono,
        });
    }
    if (!o.exportMode) {
      g.setAttribute('class', 'dg-node');
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'button');
      g.setAttribute(
        'aria-label',
        `${n.shape ?? 'step'}: ${n.label || n.id}${n.confidence !== undefined && n.confidence < 0.7 ? ' (low confidence)' : ''}`,
      );
      if (n.confidence !== undefined && n.confidence < 0.7 && o.showConfidence) {
        const o1 = el(
          'rect',
          {
            x: -3,
            y: -3,
            width: b.w + 6,
            height: b.h + 6,
            rx: 8,
            fill: 'none',
            'stroke-dasharray': '2,3',
            'stroke-width': 1.5,
            'pointer-events': 'none',
          },
          g,
        );
        paint(o1, p, { stroke: p.warn });
        const chip = el(
          'g',
          { class: 'dg-chip', 'data-chip': n.id, transform: `translate(${b.w - 40},${-9})` },
          g,
        );
        const cr = el('rect', { width: 40, height: 14, rx: 7 }, chip);
        paint(cr, p, { fill: p.warn });
        text(chip, 'Check', { x: 20, y: 10, 'text-anchor': 'middle', 'font-size': 8.5 }, p, {
          fill: p.paper,
          'font-family': p.fontSans,
          'font-weight': '700',
        });
      }
    }
    if (!o.exportMode && o.selection.has(n.id)) {
      const sel = el(
        'rect',
        {
          x: -3,
          y: -3,
          width: b.w + 6,
          height: b.h + 6,
          rx: 8,
          fill: 'none',
          'stroke-width': 2,
          'pointer-events': 'none',
        },
        g,
      );
      paint(sel, p, { stroke: p.accent });
    }
    nodeEls.set(n.id, g);
  };
  for (const n of v.d.nodes) if (n.shape === 'group') drawNode(n, gGroups);
  for (const n of v.d.nodes) if (n.shape !== 'group') drawNode(n, gNodes);

  // ---- edges
  let highlights = 0;
  for (const e of v.d.edges) {
    const r = v.routes.get(e.id);
    if (!r || r.points.length < 2) continue;
    const g = el(
      'g',
      { 'data-edge': e.id, class: o.exportMode ? '' : 'dg-edge' },
      gEdges,
    ) as SVGGElement;
    const hl = !!e.highlight && highlights++ < 2;
    const external =
      nodeById.get(e.source)?.role === 'external' || nodeById.get(e.target)?.role === 'external';
    const color = hl ? p.accent : external ? p.link : p.muted;
    const dir = e.direction ?? 'forward';
    const pts = r.points;
    const trimEnd = dir !== 'none' ? 8 : 0;
    const trimStart = dir === 'both' ? 8 : 0;
    const selected = !o.exportMode && o.selection.has(e.id);
    // wide invisible hit target
    if (!o.exportMode) {
      const hit = el(
        'path',
        {
          d: roundedPath(pts),
          fill: 'none',
          'stroke-width': 12,
          'pointer-events': 'stroke',
          class: 'dg-hit',
        },
        g,
      );
      paint(hit, p, { stroke: 'transparent' });
    }
    const path = el(
      'path',
      {
        d: roundedPath(pts, trimStart, trimEnd),
        fill: 'none',
        'stroke-width': selected ? 2 : 1,
        'pointer-events': 'none',
      },
      g,
    );
    paint(path, p, { stroke: selected ? p.accent : color });
    if (e.style === 'dashed') path.setAttribute('stroke-dasharray', '5,4');
    if (dir !== 'none') {
      const h = el(
        'polygon',
        { points: arrowHead(pts[pts.length - 1], pts[pts.length - 2]), 'pointer-events': 'none' },
        g,
      );
      paint(h, p, { fill: selected ? p.accent : color });
    }
    if (dir === 'both') {
      const h = el('polygon', { points: arrowHead(pts[0], pts[1]), 'pointer-events': 'none' }, g);
      paint(h, p, { fill: selected ? p.accent : color });
    }
    if (!o.exportMode && e.confidence !== undefined && e.confidence < 0.7 && o.showConfidence) {
      const cp = el(
        'path',
        {
          d: roundedPath(pts),
          fill: 'none',
          'stroke-width': 4,
          'stroke-dasharray': '1,5',
          'pointer-events': 'none',
        },
        g,
      );
      paint(cp, p, { stroke: p.warn });
    }
    edgeEls.set(e.id, g);

    if (e.label && r.label) {
      const lw = measure(e.label, EDGE_LABEL_FONT) + e.label.length * 1.0 + 8;
      const lh = 12;
      const cx = r.label.orientation === 'v' ? r.label.x + 8 + lw / 2 : r.label.x;
      const cy = r.label.orientation === 'v' ? r.label.y : r.label.y - 8 - lh / 2;
      const lg = el('g', { 'data-label-for': e.id }, gLabels);
      const bg = el('rect', { x: cx - lw / 2, y: cy - lh / 2, width: lw, height: lh, rx: 2 }, lg);
      paint(bg, p, { fill: p.paper });
      text(
        lg,
        e.label,
        { x: cx, y: cy + 3, 'text-anchor': 'middle', 'font-size': 8.5, 'letter-spacing': '0.12em' },
        p,
        { fill: p.muted, 'font-family': p.fontMono },
      );
      grow(cx - lw / 2, cy - lh / 2);
      grow(cx + lw / 2, cy + lh / 2);
    }
  }
  void roleStyle;
  void LABEL_FONT;
  void gOver;
  if (isFinite(x1)) {
    bounds.x = Math.min(bounds.x, x1 - M);
    bounds.y = Math.min(bounds.y, y1 - M - titleH);
    bounds.w = Math.max(bounds.w, x2 - x1 + 2 * M);
    bounds.h = Math.max(bounds.h, y2 - y1 + 2 * M + titleH);
  }
  if (bg0) {
    bg0.setAttribute('x', String(bounds.x));
    bg0.setAttribute('y', String(bounds.y));
    bg0.setAttribute('width', String(bounds.w));
    bg0.setAttribute('height', String(bounds.h));
  }
  if (titleEl) {
    titleEl.setAttribute('x', String(bounds.x + M));
    titleEl.setAttribute('y', String(bounds.y + M + 8));
  }
  return { nodeEls, edgeEls, bounds };
}

export type { DEdge };
