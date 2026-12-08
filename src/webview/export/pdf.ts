import { jsPDF } from 'jspdf';
import { svg2pdf } from 'svg2pdf.js';
import type { Settings } from '../../protocol';
import type { View } from '../render/svg';
import { renderPngBytes } from './png';
import { buildExportSvg, toBase64 } from './svg';

const PAGE: Record<'A4' | 'Letter', [number, number]> = {
  A4: [841.89, 595.28],
  Letter: [792, 612],
};

/** Vector PDF (selectable text). Falls back to a raster PDF from a 3x PNG if svg2pdf fails. */
export async function exportPdf(view: View, settings: Settings): Promise<string> {
  const { svg, width, height } = buildExportSvg(view, settings, true);
  let pw = width,
    ph = height,
    scale = 1,
    ox = 0,
    oy = 0;
  if (settings.pdfPageSize !== 'fit') {
    [pw, ph] = PAGE[settings.pdfPageSize];
    const margin = 24;
    scale = Math.min((pw - 2 * margin) / width, (ph - 2 * margin) / height, 1);
    ox = (pw - width * scale) / 2;
    oy = (ph - height * scale) / 2;
  }
  const doc = new jsPDF({
    unit: 'pt',
    format: [pw, ph],
    orientation: pw >= ph ? 'landscape' : 'portrait',
  });
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-99999px;top:0;visibility:hidden';
  host.appendChild(svg);
  document.body.appendChild(host);
  try {
    await svg2pdf(svg, doc, { x: ox, y: oy, width: width * scale, height: height * scale });
    return toBase64(new Uint8Array(doc.output('arraybuffer')));
  } catch {
    const png = await renderPngBytes(view, { ...settings, exportBackground: 'paper' }, 3);
    const raster = new jsPDF({
      unit: 'pt',
      format: [pw, ph],
      orientation: pw >= ph ? 'landscape' : 'portrait',
    });
    raster.addImage(png, 'PNG', ox, oy, width * scale, height * scale);
    return toBase64(new Uint8Array(raster.output('arraybuffer')));
  } finally {
    host.remove();
  }
}
