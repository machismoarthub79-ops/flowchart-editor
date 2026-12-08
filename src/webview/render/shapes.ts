import type { DNode, Role } from '../../model/types';
import type { Palette } from './theme';

export const SVGNS = 'http://www.w3.org/2000/svg';

export function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  parent?: Element,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
}

/** Set paint props. Literal palettes use attributes (export-safe); the editor uses CSSOM so var() works. */
export function paint(e: SVGElement, p: Palette, props: Record<string, string>): void {
  for (const [k, v] of Object.entries(props)) {
    if (p.literal) e.setAttribute(k, v);
    else e.style.setProperty(k, v);
  }
}

interface RoleStyle {
  fill: string;
  stroke: string;
  dash?: string;
}

export function roleStyle(role: Role | undefined, p: Palette): RoleStyle {
  switch (role) {
    case 'focal':
      return { fill: p.a(p.accent, 0.08), stroke: p.accent };
    case 'store':
      return { fill: p.a(p.ink, 0.05), stroke: p.muted };
    case 'external':
      return { fill: p.a(p.ink, 0.03), stroke: p.a(p.ink, 0.3) };
    case 'input':
      return { fill: p.a(p.muted, 0.1), stroke: p.soft };
    case 'optional':
      return { fill: p.a(p.ink, 0.02), stroke: p.a(p.ink, 0.2), dash: '4,3' };
    case 'risk':
      return { fill: p.a(p.accent, 0.05), stroke: p.a(p.accent, 0.5), dash: '4,4' };
    default:
      return { fill: p.white, stroke: p.ink };
  }
}

/** Draw the outline for a node into `g` (0,0 = top-left of the node). */
export function drawShape(g: SVGGElement, n: DNode, w: number, h: number, p: Palette): SVGElement {
  const rs = roleStyle(n.role, p);
  const base = { fill: rs.fill, stroke: rs.stroke, 'stroke-width': '1' } as Record<string, string>;
  if (rs.dash) base['stroke-dasharray'] = rs.dash;
  let shape: SVGElement;
  switch (n.shape ?? 'step') {
    case 'terminal':
      shape = el(
        'rect',
        { x: 0, y: 0, width: w, height: h, rx: Math.min(20, h / 2), ry: Math.min(20, h / 2) },
        g,
      );
      break;
    case 'decision':
      shape = el('polygon', { points: `${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}` }, g);
      break;
    case 'merge':
      shape = el('circle', { cx: w / 2, cy: h / 2, r: 4 }, g);
      base.fill = p.ink;
      break;
    case 'store': {
      // cylinder
      const ry = Math.min(8, h / 4);
      shape = el(
        'path',
        {
          d: `M0,${ry} A${w / 2},${ry} 0 0 1 ${w},${ry} V${h - ry} A${w / 2},${ry} 0 0 1 0,${h - ry} Z`,
        },
        g,
      );
      base.fill = rs.fill === p.white ? p.a(p.ink, 0.05) : rs.fill;
      const top = el('path', { d: `M0,${ry} A${w / 2},${ry} 0 0 0 ${w},${ry}`, fill: 'none' }, g);
      paint(top, p, { stroke: rs.stroke, 'stroke-width': '1' });
      break;
    }
    case 'io': {
      const k = Math.min(14, w / 6);
      shape = el('polygon', { points: `${k},0 ${w},0 ${w - k},${h} 0,${h}` }, g);
      break;
    }
    case 'note': {
      const f = 10;
      shape = el('path', { d: `M0,0 H${w - f} L${w},${f} V${h} H0 Z` }, g);
      const fold = el('path', { d: `M${w - f},0 V${f} H${w}`, fill: 'none' }, g);
      paint(fold, p, { stroke: rs.stroke, 'stroke-width': '1' });
      break;
    }
    case 'group':
      shape = el('rect', { x: 0, y: 0, width: w, height: h, rx: 8, ry: 8 }, g);
      base.fill = p.paper2;
      base.stroke = p.rule;
      break;
    default:
      shape = el('rect', { x: 0, y: 0, width: w, height: h, rx: 6, ry: 6 }, g);
  }
  paint(shape, p, base);
  return shape;
}

/** Point on the boundary of a node's outline for a port at fraction t along a side. */
export function portPoint(
  n: DNode,
  b: { x: number; y: number; w: number; h: number },
  side: 'top' | 'bottom' | 'left' | 'right',
  t: number,
): { x: number; y: number } {
  const shape = n.shape ?? 'step';
  if (side === 'top' || side === 'bottom') {
    const x = b.x + b.w * t;
    let y = side === 'top' ? b.y : b.y + b.h;
    if (shape === 'decision') {
      const d = Math.abs(x - (b.x + b.w / 2)) / (b.w / 2);
      y = side === 'top' ? b.y + (b.h / 2) * d : b.y + b.h - (b.h / 2) * d;
    } else if (shape === 'merge') {
      return { x: b.x + b.w / 2, y: side === 'top' ? b.y + b.h / 2 - 4 : b.y + b.h / 2 + 4 };
    }
    return { x, y };
  }
  const y = b.y + b.h * t;
  let x = side === 'left' ? b.x : b.x + b.w;
  if (shape === 'decision') {
    const d = Math.abs(y - (b.y + b.h / 2)) / (b.h / 2);
    x = side === 'left' ? b.x + (b.w / 2) * d : b.x + b.w - (b.w / 2) * d;
  } else if (shape === 'merge') {
    return { x: side === 'left' ? b.x + b.w / 2 - 4 : b.x + b.w / 2 + 4, y: b.y + b.h / 2 };
  }
  return { x, y };
}
