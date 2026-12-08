import type { Settings } from '../../protocol';
import { buildExportSvg, svgToString, toBase64 } from './svg';
import type { View } from '../render/svg';

const MAX_DIM = 16000;

export async function renderPngBytes(
  view: View,
  settings: Settings,
  scale = settings.exportScale,
): Promise<Uint8Array> {
  const { svg, width, height } = buildExportSvg(view, settings);
  let k: number = scale;
  while ((width * k > MAX_DIM || height * k > MAX_DIM) && k > 1) k -= 1;
  const url = URL.createObjectURL(
    new Blob([svgToString(svg)], { type: 'image/svg+xml;charset=utf-8' }),
  );
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('Could not rasterise the SVG'));
      img.src = url;
    });
    if (document.fonts?.ready) await document.fonts.ready;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * k);
    canvas.height = Math.round(height * k);
    const c = canvas.getContext('2d');
    if (!c) throw new Error('Canvas not available');
    c.scale(k, k);
    c.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('PNG encoding failed');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportPng(view: View, settings: Settings): Promise<string> {
  return toBase64(await renderPngBytes(view, settings));
}
