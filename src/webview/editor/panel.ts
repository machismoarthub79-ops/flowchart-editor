import { analyze } from '../../model/analyze';
import { ROLES, SHAPES } from '../../model/types';
import type { Role, Shape } from '../../model/types';
import { findCrossings } from '../layout/crossings';
import { S, commit } from '../state';
import { applyFix, reverseSelectedEdges, setEdgeProps, setNodeProps } from './actions';
import { hooks } from '../state';

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {},
  ...kids: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  const { class: cls, ...rest } = props as Record<string, unknown>;
  if (cls) e.className = cls as string;
  Object.assign(e, rest);
  for (const k of kids) e.append(k);
  return e;
}

function field(label: string, control: HTMLElement): HTMLElement {
  const wrap = h('label', { class: 'f' }, h('span', { textContent: label }), control);
  return wrap;
}

function textInput(
  value: string,
  max: number | undefined,
  onChange: (v: string) => void,
): HTMLInputElement {
  const i = h('input', { type: 'text', value });
  if (max) i.maxLength = max;
  i.addEventListener('change', () => onChange(i.value));
  i.addEventListener('keydown', (e) => e.stopPropagation());
  return i;
}

function select<T extends string>(
  value: T,
  options: readonly T[],
  onChange: (v: T) => void,
): HTMLSelectElement {
  const s = h('select');
  for (const o of options)
    s.append(h('option', { value: o, textContent: o, selected: o === value }));
  s.addEventListener('change', () => onChange(s.value as T));
  return s;
}

function check(label: string, value: boolean, onChange: (v: boolean) => void): HTMLElement {
  const c = h('input', { type: 'checkbox', checked: value });
  c.addEventListener('change', () => onChange(c.checked));
  return h('label', { class: 'f row' }, c, h('span', { textContent: label }));
}

function button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', { textContent: label, type: 'button', class: cls });
  b.addEventListener('click', onClick);
  return b;
}

function section(title: string, ...kids: Node[]): HTMLElement {
  return h('section', {}, h('h3', { textContent: title }), ...kids);
}

export function renderPanel(root: HTMLElement): void {
  root.replaceChildren();
  const d = S.diagram;
  if (!d) return;

  // ---- properties
  const nodes = d.nodes.filter((n) => S.selection.has(n.id));
  const edges = d.edges.filter((e) => S.selection.has(e.id));
  if (nodes.length || edges.length) {
    const body: Node[] = [];
    if (nodes.length) {
      const ids = nodes.map((n) => n.id);
      const one = nodes.length === 1 ? nodes[0] : undefined;
      if (one) {
        body.push(
          field(
            'Label',
            textInput(one.label, 200, (v) => setNodeProps(ids, { label: v.trim() })),
          ),
        );
        body.push(
          field(
            'Sublabel',
            textInput(one.sublabel ?? '', 200, (v) =>
              commit((dd) => {
                const n = dd.nodes.find((x) => x.id === one.id);
                if (n) {
                  if (v.trim()) n.sublabel = v.trim();
                  else delete n.sublabel;
                }
              }),
            ),
          ),
        );
      }
      body.push(
        field(
          'Shape',
          select<Shape>(one?.shape ?? 'step', SHAPES, (v) => setNodeProps(ids, { shape: v })),
        ),
      );
      body.push(
        field(
          'Role',
          select<Role>(one?.role ?? 'default', ROLES, (v) => setNodeProps(ids, { role: v })),
        ),
      );
      if (nodes.some((n) => n.pinned))
        body.push(
          button('Unpin (let layout place it)', () =>
            commit((dd) => {
              for (const n of dd.nodes)
                if (ids.includes(n.id)) {
                  delete n.pinned;
                  delete n.x;
                  delete n.y;
                }
            }),
          ),
        );
      if (nodes.some((n) => n.confidence !== undefined && n.confidence < 1))
        body.push(button('Confirm (confidence → 1)', () => setNodeProps(ids, { confidence: 1 })));
    }
    if (edges.length) {
      const ids = edges.map((e) => e.id);
      const one = edges.length === 1 ? edges[0] : undefined;
      if (one)
        body.push(
          field(
            'Label (≤14, UPPERCASE)',
            textInput(one.label ?? '', 14, (v) =>
              commit((dd) => {
                const e = dd.edges.find((x) => x.id === one.id);
                if (e) {
                  const t = v.trim().toUpperCase().slice(0, 14);
                  if (t) e.label = t;
                  else delete e.label;
                }
              }),
            ),
          ),
        );
      body.push(
        field(
          'Line',
          select<'solid' | 'dashed'>(one?.style ?? 'solid', ['solid', 'dashed'], (v) =>
            setEdgeProps(ids, { style: v === 'solid' ? undefined : v }),
          ),
        ),
      );
      body.push(
        field(
          'Arrowheads',
          select<'forward' | 'both' | 'none'>(
            one?.direction ?? 'forward',
            ['forward', 'both', 'none'],
            (v) => setEdgeProps(ids, { direction: v === 'forward' ? undefined : v }),
          ),
        ),
      );
      body.push(
        check('Highlight (max 2)', !!one?.highlight, (v) =>
          setEdgeProps(ids, { highlight: v || undefined }),
        ),
      );
      body.push(button('Reverse arrow', reverseSelectedEdges));
      if (edges.some((e) => e.confidence !== undefined && e.confidence < 1))
        body.push(button('Confirm (confidence → 1)', () => setEdgeProps(ids, { confidence: 1 })));
    }
    root.append(section(`Selection (${nodes.length + edges.length})`, ...body));
  }

  // ---- checks
  const list = h('ul', { class: 'checks' });
  for (const f of S.findings) {
    const li = h('li', { class: f.severity });
    const msg = h('button', { class: 'link', textContent: f.message, type: 'button' });
    msg.addEventListener('click', () => {
      S.selection = new Set(f.refs);
      hooks.redraw();
    });
    li.append(msg);
    if (f.fix) {
      const fix = f.fix;
      li.append(button('Fix', () => applyFix(fix), 'fix'));
    }
    list.append(li);
  }
  root.append(
    section(
      `Checks (${S.findings.length})`,
      S.findings.length ? list : h('p', { class: 'muted', textContent: 'No problems found.' }),
    ),
  );

  // ---- analysis
  const a = analyze(d);
  const label = (id: string) => d.nodes.find((n) => n.id === id)?.label || id;
  const rows: [string, string][] = [
    ['Nodes / edges', `${d.nodes.filter((n) => n.shape !== 'group').length} / ${d.edges.length}`],
    ['Suggested type', a.suggestedType],
    ['Start points', a.starts.map(label).join(', ') || '—'],
    ['End points', a.ends.map(label).join(', ') || '—'],
    ['Orphans', a.orphans.map(label).join(', ') || '—'],
    ['Loops', a.hasLoop ? 'yes' : 'no'],
    ['Crossings', String(findCrossings(S.routes).length)],
    ['Busiest', a.busiest.map((b) => `${b.label} (${b.degree})`).join(', ') || '—'],
    ['Highlight suggestion', a.suggestedHighlight ? label(a.suggestedHighlight) : '—'],
  ];
  const dl = h('dl');
  for (const [k, v] of rows) dl.append(h('dt', { textContent: k }), h('dd', { textContent: v }));
  root.append(section('Analysis', dl));

  if (d.notes?.length) {
    const ul = h('ul', { class: 'notes' });
    for (const n of d.notes)
      ul.append(h('li', {}, h('b', { textContent: n.action + ': ' }), n.detail));
    root.append(section('Notes', ul));
  }
}
