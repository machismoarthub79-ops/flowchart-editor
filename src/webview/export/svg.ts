import type { Settings } from '../../protocol';
import { renderDiagram } from '../render/svg';
import type { View } from '../render/svg';
import { SVGNS } from '../render/shapes';
import { exportPalette } from '../render/theme';
import type { Palette } from '../render/theme';

export interface ExportSvg {
  svg: SVGSVGElement;
  width: number;
  height: number;
}

export function paletteFor(settings: Settings, pdf = false): Palette {
  const p = exportPalette(settings.theme === 'dark' ? 'dark' : 'light');
  if (pdf) {
    // jsPDF only knows the standard 14 fonts
    p.fontSans = 'Helvetica';
    p.fontMono = 'Courier';
    p.fontSerif = 'Times';
  }
  return p;
}

/** Build a standalone, theme-independent SVG of the diagram only (no editor UI). */
export function buildExportSvg(view: View, settings: Settings, pdf = false): ExportSvg {
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('xmlns', SVGNS);
  const r = renderDiagram(svg, view, {
    palette: paletteFor(settings, pdf),
    exportMode: true,
    selection: new Set(),
    showConfidence: false,
    background: settings.exportBackground,
  });
  const { x, y, w, h } = r.bounds;
  svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
  svg.setAttribute('width', String(Math.ceil(w)));
  svg.setAttribute('height', String(Math.ceil(h)));
  return { svg, width: Math.ceil(w), height: Math.ceil(h) };
}

export function svgToString(svg: SVGSVGElement): string {
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svg);
}

export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH)
    bin += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(bin);
}

export function stringToBase64(s: string): string {
  return toBase64(new TextEncoder().encode(s));
}
