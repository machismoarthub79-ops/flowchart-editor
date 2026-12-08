/** Colour tokens. Editor palette uses VS Code CSS variables; export palette is literal. */
export interface Palette {
  paper: string;
  paper2: string;
  ink: string;
  muted: string;
  soft: string;
  rule: string;
  accent: string;
  link: string;
  white: string;
  warn: string;
  fontSans: string;
  fontMono: string;
  fontSerif: string;
  /** colour at given alpha (0-1) */
  a(color: string, alpha: number): string;
  literal: boolean;
}

const FONT_SANS =
  "Inter, 'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace";
const FONT_SERIF = "'Source Serif 4', Georgia, 'Times New Roman', serif";

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const f =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h;
  return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16)];
}

const LIGHT = {
  paper: '#f5f5f5',
  paper2: '#ececec',
  ink: '#2d3142',
  muted: '#4f5d75',
  soft: '#5a6580',
  rule: '#bfc0c0',
  accent: '#bf4520',
  link: '#2e5aa8',
  white: '#ffffff',
  warn: '#b07800',
};
const DARK = {
  paper: '#2d3142',
  paper2: '#393e53',
  ink: '#f5f5f5',
  muted: '#bfc0c0',
  soft: '#949eb2',
  rule: '#6a6e7b',
  accent: '#f08a59',
  link: '#739fdf',
  white: '#3a3f55',
  warn: '#e0b050',
};

export function exportPalette(mode: 'light' | 'dark'): Palette {
  const c = mode === 'dark' ? DARK : LIGHT;
  return {
    ...c,
    fontSans: FONT_SANS,
    fontMono: FONT_MONO,
    fontSerif: FONT_SERIF,
    literal: true,
    a(color, alpha) {
      if (!color.startsWith('#')) return color;
      const [r, g, b] = hexToRgb(color);
      return `rgba(${r},${g},${b},${alpha})`;
    },
  };
}

export function editorPalette(): Palette {
  const v = (name: string, fb: string) => `var(${name}, ${fb})`;
  return {
    paper: v('--vscode-editor-background', '#1e1e1e'),
    paper2:
      'color-mix(in srgb, var(--vscode-editor-foreground, #ccc) 6%, var(--vscode-editor-background, #1e1e1e))',
    ink: v('--vscode-editor-foreground', '#cccccc'),
    muted: v('--vscode-descriptionForeground', '#9d9d9d'),
    soft: v('--vscode-descriptionForeground', '#9d9d9d'),
    rule: v('--vscode-panel-border', '#555'),
    accent: v('--vscode-focusBorder', '#007fd4'),
    link: v('--vscode-textLink-foreground', '#3794ff'),
    white:
      'color-mix(in srgb, var(--vscode-editor-foreground, #ccc) 4%, var(--vscode-editor-background, #1e1e1e))',
    warn: v('--vscode-editorWarning-foreground', '#cca700'),
    fontSans: 'var(--vscode-font-family, ' + FONT_SANS + ')',
    fontMono: 'var(--vscode-editor-font-family, ' + FONT_MONO + ')',
    fontSerif: FONT_SERIF,
    literal: false,
    a: (color, alpha) => `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`,
  };
}
