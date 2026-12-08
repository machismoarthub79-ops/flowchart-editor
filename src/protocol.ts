import type { Diagram } from './model/types';

export interface Settings {
  layoutDirection: 'TB' | 'LR';
  gridSnap: boolean;
  exportScale: 1 | 2 | 3;
  exportBackground: 'paper' | 'transparent';
  pdfPageSize: 'A4' | 'Letter' | 'fit';
  theme: 'auto' | 'light' | 'dark';
  showConfidenceMarks: boolean;
}

export interface CheckItem {
  id: string; // check id, e.g. 'overlap'
  message: string;
  /** node or edge ids the finding is about (used to locate it in the JSON text) */
  refs: string[];
  severity: 'warning' | 'info';
}

export type ExportKind = 'png' | 'svg' | 'pdf';

/** Host → webview */
export type HostMessage =
  | { type: 'init'; version: number; text: string; settings: Settings; error?: string }
  | { type: 'update'; version: number; text: string; error?: string }
  | { type: 'settings'; settings: Settings }
  | { type: 'command'; command: 'relayout' | 'fit' | 'export'; kind?: ExportKind };

/** Webview → host */
export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'edit'; baseVersion: number; text: string; label?: string }
  | { type: 'selection'; ids: string[] }
  | { type: 'checks'; items: CheckItem[] }
  | { type: 'exportResult'; kind: ExportKind; base64: string; defaultName: string }
  | { type: 'exportError'; kind: ExportKind; message: string }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string };

export type { Diagram };
