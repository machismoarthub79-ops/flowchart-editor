import type { Diagram, Shape } from '../model/types';
import { serialize } from '../model/serialize';
import type { ExportKind, HostMessage } from '../protocol';
import { runChecks } from './checks/geometry';
import { addNode, groupSelection, ungroupSelection, unpinAll } from './editor/actions';
import { drawOverlay, fit, setupInteractions, startEdit, zoomBy } from './editor/interact';
import { renderPanel } from './editor/panel';
import { exportPdf } from './export/pdf';
import { exportPng } from './export/png';
import { buildExportSvg, stringToBase64, svgToString } from './export/svg';
import { compose, layout } from './layout/layout';
import { routeAll } from './layout/route';
import { SVGNS } from './render/shapes';
import { renderDiagram } from './render/svg';
import { editorPalette } from './render/theme';
import { S, commit, hooks, load, onHostText, post, saveView } from './state';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const svg = document.getElementById('canvas') as unknown as SVGSVGElement;
const stage = $('stage');
const banner = $('banner');
const toolbar = $('toolbar');
const panel = $('panel');
const palette = editorPalette();

// ---------- empty state + toast
const empty = document.createElement('div');
empty.id = 'empty';
empty.hidden = true;
stage.append(empty);
const toastEl = document.createElement('div');
toastEl.id = 'toast';
toastEl.hidden = true;
toastEl.setAttribute('role', 'status');
stage.append(toastEl);
let toastTimer: number | undefined;
hooks.toast = (m) => {
  toastEl.textContent = m;
  toastEl.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastEl.hidden = true), 3500);
};

// ---------- toolbar
function btn(label: string, title: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  b.title = title;
  b.type = 'button';
  if (cls) b.className = cls;
  b.addEventListener('click', onClick);
  return b;
}
const sep = () => Object.assign(document.createElement('span'), { className: 'sep' });
const SHAPE_BTNS: [string, Shape, string][] = [
  ['Terminal', 'terminal', 'Oval start/end'],
  ['Step', 'step', 'Rectangle'],
  ['Decision', 'decision', 'Diamond'],
  ['Store', 'store', 'Cylinder'],
  ['I/O', 'io', 'Parallelogram'],
  ['Note', 'note', 'Sticky note'],
  ['Group', 'group', 'Box around boxes'],
];
const fileInput = Object.assign(document.createElement('input'), {
  type: 'file',
  accept: 'image/*',
  hidden: true,
});
fileInput.addEventListener('change', () => {
  const f = fileInput.files?.[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    S.refPhoto = String(r.result);
    draw();
  };
  r.readAsDataURL(f);
});
const opacity = Object.assign(document.createElement('input'), {
  type: 'range',
  min: '5',
  max: '80',
  value: '35',
  title: 'Reference photo opacity',
  hidden: true,
});
opacity.addEventListener('input', () => {
  S.refOpacity = Number(opacity.value) / 100;
  draw();
});
toolbar.append(
  ...SHAPE_BTNS.map(([l, s, t]) =>
    btn(`+ ${l}`, `Add ${t} (Shift+A adds a step)`, () => addNode(s)),
  ),
  sep(),
  btn('Group sel.', 'Group selected nodes', groupSelection),
  btn('Ungroup', 'Ungroup selected group', ungroupSelection),
  sep(),
  btn('Fit', 'Fit to screen (Ctrl/Cmd+0)', fit),
  btn('−', 'Zoom out', () => zoomBy(1 / 1.2)),
  btn('+', 'Zoom in', () => zoomBy(1.2)),
  btn('Re-layout', 'Re-run automatic layout (keeps pinned nodes)', relayout),
  btn('Unpin all', 'Let layout place every node', unpinAll),
  sep(),
  btn('PNG', 'Export PNG', () => void doExport('png')),
  btn('SVG', 'Export SVG', () => void doExport('svg')),
  btn('PDF', 'Export PDF', () => void doExport('pdf')),
  sep(),
  btn('Reference photo…', 'Overlay a photo faded behind the diagram (never saved)', () =>
    fileInput.click(),
  ),
  opacity,
  fileInput,
);

// ---------- banner
function showBanner(): void {
  banner.replaceChildren();
  banner.classList.toggle('error', !!S.error);
  if (S.error) {
    banner.hidden = false;
    banner.append(
      Object.assign(document.createElement('span'), { textContent: `JSON problem — ${S.error}` }),
    );
    if (S.diagram)
      banner.append(
        Object.assign(document.createElement('span'), {
          className: 'muted',
          textContent: ' (showing last valid version)',
        }),
      );
    return;
  }
  if (S.fixes.length) {
    banner.hidden = false;
    banner.append(
      Object.assign(document.createElement('span'), {
        textContent: `${S.fixes.length} automatic fix(es) available.`,
      }),
    );
    const apply = btn(
      'Apply & save',
      'Write the cleaned diagram back to the file',
      () => commit(() => {}),
      'primary',
    );
    const pre = document.createElement('pre');
    pre.hidden = true;
    pre.textContent = S.fixes.map((f) => `• ${f}`).join('\n');
    const det = btn('Details', 'Show what would change', () => {
      pre.hidden = !pre.hidden;
    });
    banner.append(apply, det, pre);
    return;
  }
  banner.hidden = true;
}

// ---------- rendering
let seq = 0;
let checkTimer: number | undefined;

function layoutKey(d: Diagram, dir: string): string {
  return JSON.stringify([
    dir,
    d.nodes.map((n) => [n.id, n.label, n.sublabel, n.shape, n.parent, n.w, n.h]),
    d.edges.map((e) => [e.source, e.target]),
  ]);
}

async function refresh(): Promise<void> {
  const token = ++seq;
  showBanner();
  const d = S.diagram;
  if (!d) {
    svg.replaceChildren();
    panel.replaceChildren();
    empty.hidden = false;
    empty.replaceChildren(
      Object.assign(document.createElement('div'), {
        textContent: S.error
          ? 'Fix the JSON in the text editor (Open As Text) to see the diagram.'
          : 'This diagram is empty.',
      }),
      Object.assign(document.createElement('div'), {
        textContent: 'Paste AI output into this file, or run “Diagram: Import From Clipboard”.',
      }),
    );
    return;
  }
  empty.hidden = true;
  S.direction = d.meta?.direction ?? S.settings.layoutDirection;
  const key = layoutKey(d, S.direction);
  if (key !== S.layoutKey) {
    try {
      S.auto = (await layout(d, S.direction)).boxes;
    } catch (e) {
      post({ type: 'log', level: 'error', message: `layout failed: ${(e as Error).message}` });
      return;
    }
    if (token !== seq) return; // a newer refresh superseded this one
    S.layoutKey = key;
  }
  S.boxes = compose(d, S.auto);
  S.routes = routeAll(d, S.boxes, S.direction);
  draw();
  if (S.fitOnNext) {
    S.fitOnNext = false;
    if (!vscodeStateHasView) fit();
  }
  scheduleChecks();
}
const vscodeStateHasView = S.view.k !== 1 || S.view.x !== 0 || S.view.y !== 0;

function draw(reroute = false): void {
  const d = S.diagram;
  if (!d) return;
  if (reroute) S.routes = routeAll(d, composeLive(d), S.direction);
  const focusId = (document.activeElement as Element | null)
    ?.closest?.('[data-id]')
    ?.getAttribute('data-id');
  renderDiagram(
    svg,
    { d, boxes: S.boxes, routes: S.routes },
    {
      palette,
      exportMode: false,
      selection: S.selection,
      showConfidence: S.settings.showConfidenceMarks,
      background: 'paper',
    },
  );
  // wrap everything except title/desc in a viewport group
  const vp = document.createElementNS(SVGNS, 'g');
  vp.setAttribute('id', 'vp');
  vp.setAttribute('transform', `translate(${S.view.x},${S.view.y}) scale(${S.view.k})`);
  for (const child of [...svg.children])
    if (child.tagName !== 'title' && child.tagName !== 'desc') vp.append(child);
  if (S.refPhoto) {
    const img = document.createElementNS(SVGNS, 'image');
    img.setAttribute('href', S.refPhoto);
    img.setAttribute('x', '0');
    img.setAttribute('y', '0');
    img.setAttribute('opacity', String(S.refOpacity));
    img.setAttribute('pointer-events', 'none');
    vp.prepend(img);
  }
  const overlay = document.createElementNS(SVGNS, 'g');
  overlay.setAttribute('data-layer', 'handles');
  vp.append(overlay);
  svg.append(vp);
  drawOverlay(overlay, palette.accent);
  opacity.hidden = !S.refPhoto;
  if (focusId)
    (svg.querySelector(`[data-id="${CSS.escape(focusId)}"]`) as SVGElement | null)?.focus({
      preventScroll: true,
    });
  if (!reroute) renderPanel(panel);
  if (S.pendingEdit && S.boxes.has(S.pendingEdit)) {
    const id = S.pendingEdit;
    S.pendingEdit = undefined;
    requestAnimationFrame(() => startEdit(id));
  }
}

/** While dragging, boxes are edited in place; keep groups wrapped around their children. */
function composeLive(d: Diagram) {
  const m = new Map(S.boxes);
  const groups = d.nodes.filter((n) => n.shape === 'group');
  for (const g of groups) {
    const kids = d.nodes
      .filter((n) => n.parent === g.id)
      .map((n) => m.get(n.id))
      .filter(Boolean);
    if (!kids.length) continue;
    const x1 = Math.min(...kids.map((b) => b!.x)),
      y1 = Math.min(...kids.map((b) => b!.y));
    const x2 = Math.max(...kids.map((b) => b!.x + b!.w)),
      y2 = Math.max(...kids.map((b) => b!.y + b!.h));
    m.set(g.id, { x: x1 - 16, y: y1 - 32, w: x2 - x1 + 32, h: y2 - y1 + 48 });
  }
  S.boxes = m;
  return m;
}

function scheduleChecks(): void {
  window.clearTimeout(checkTimer);
  checkTimer = window.setTimeout(() => {
    if (!S.diagram) return;
    S.findings = runChecks(S.diagram, S.boxes, S.routes);
    post({ type: 'checks', items: S.findings.map(({ fix: _f, ...rest }) => rest) });
    renderPanel(panel);
  }, 200);
}

function relayout(): void {
  S.layoutKey = '';
  void refresh().then(() => hooks.toast('Layout refreshed (pinned nodes kept)'));
}

hooks.refresh = () => void refresh();
hooks.redraw = (reroute) => draw(reroute);

// ---------- export
async function doExport(kind: ExportKind): Promise<void> {
  const d = S.diagram;
  if (!d) return hooks.toast('Nothing to export');
  const view = { d, boxes: S.boxes, routes: S.routes };
  const base =
    (d.meta?.title || 'diagram')
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || 'diagram';
  try {
    let base64: string;
    if (kind === 'svg') base64 = stringToBase64(svgToString(buildExportSvg(view, S.settings).svg));
    else if (kind === 'png') base64 = await exportPng(view, S.settings);
    else base64 = await exportPdf(view, S.settings);
    post({ type: 'exportResult', kind, base64, defaultName: `${base}.${kind}` });
  } catch (e) {
    post({ type: 'exportError', kind, message: (e as Error).message });
  }
}

// ---------- host messages
window.addEventListener('message', (ev: MessageEvent<HostMessage>) => {
  const m = ev.data;
  switch (m.type) {
    case 'init':
      S.settings = m.settings;
      S.fitOnNext = true;
      S.version = m.version;
      load(m.text, m.error);
      S.text = m.text;
      break;
    case 'update':
      onHostText(m.version, m.text, m.error);
      break;
    case 'settings':
      S.settings = m.settings;
      S.layoutKey = '';
      void refresh();
      break;
    case 'command':
      if (m.command === 'relayout') relayout();
      else if (m.command === 'fit') fit();
      else if (m.command === 'export' && m.kind) void doExport(m.kind);
      break;
  }
});

setupInteractions(svg, stage);
new ResizeObserver(() => saveView()).observe(stage);
void serialize;
post({ type: 'ready' });

// test hook: the e2e harness sets __DG_DEBUG to inspect state
if ((window as unknown as { __DG_DEBUG?: boolean }).__DG_DEBUG)
  (window as unknown as { __dg: typeof S }).__dg = S;
