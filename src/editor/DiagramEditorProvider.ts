import * as vscode from 'vscode';
import { repair } from '../model/repair';
import { validate } from '../model/validate';
import type { CheckItem, ExportKind, HostMessage, Settings, WebviewMessage } from '../protocol';

export const VIEW_TYPE = 'diagramFromPhoto.editor';

function getSettings(): Settings {
  const c = vscode.workspace.getConfiguration('diagramFromPhoto');
  return {
    layoutDirection: c.get('layoutDirection', 'TB'),
    gridSnap: c.get('gridSnap', true),
    exportScale: c.get('exportScale', 2) as Settings['exportScale'],
    exportBackground: c.get('exportBackground', 'paper'),
    pdfPageSize: c.get('pdfPageSize', 'fit'),
    theme: c.get('theme', 'auto'),
    showConfidenceMarks: c.get('showConfidenceMarks', true),
  };
}

function nonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/** Parse the document and describe problems (used for the init message + diagnostics). */
export function inspectText(text: string): {
  error?: string;
  issues: { path: string; message: string }[];
} {
  if (!text.trim()) return { issues: [] };
  const r = repair(text);
  if (!r.ok)
    return {
      error: `Line ${r.error.line}, col ${r.error.column}: ${r.error.message}. ${r.error.hint}`,
      issues: [],
    };
  return { issues: validate(r.value) };
}

export class DiagramEditorProvider implements vscode.CustomTextEditorProvider {
  private panels = new Map<string, vscode.WebviewPanel>();
  private active: vscode.WebviewPanel | undefined;
  private diagnostics = vscode.languages.createDiagnosticCollection('diagramFromPhoto');

  constructor(private readonly ctx: vscode.ExtensionContext) {}

  static register(ctx: vscode.ExtensionContext): DiagramEditorProvider {
    const provider = new DiagramEditorProvider(ctx);
    ctx.subscriptions.push(
      vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, {
        webviewOptions: { retainContextWhenHidden: false },
        supportsMultipleEditorsPerDocument: false,
      }),
      provider.diagnostics,
    );
    return provider;
  }

  /** Send a command to the active diagram editor. */
  postCommand(command: 'relayout' | 'fit' | 'export', kind?: ExportKind): void {
    if (!this.active) {
      vscode.window.showInformationMessage(
        'Open a .diagram.json file in the Diagram Editor first.',
      );
      return;
    }
    void this.active.webview.postMessage({ type: 'command', command, kind } satisfies HostMessage);
  }

  async resolveCustomTextEditor(
    document: vscode.TextDocument,
    panel: vscode.WebviewPanel,
  ): Promise<void> {
    const webview = panel.webview;
    const distUri = vscode.Uri.joinPath(this.ctx.extensionUri, 'dist');
    const mediaUri = vscode.Uri.joinPath(this.ctx.extensionUri, 'media');
    webview.options = { enableScripts: true, localResourceRoots: [distUri, mediaUri] };
    webview.html = this.html(webview, distUri, mediaUri);

    this.panels.set(document.uri.toString(), panel);
    this.active = panel;
    let selfText: string | undefined;
    let ready = false;

    const post = (m: HostMessage) => webview.postMessage(m);
    const sendDoc = (type: 'init' | 'update') => {
      const text = document.getText();
      const info = inspectText(text);
      this.publishSchemaDiagnostics(document, info);
      void post(
        type === 'init'
          ? { type, version: document.version, text, settings: getSettings(), error: info.error }
          : { type, version: document.version, text, error: info.error },
      );
    };

    const subs: vscode.Disposable[] = [
      webview.onDidReceiveMessage(async (msg: WebviewMessage) => {
        switch (msg.type) {
          case 'ready':
            ready = true;
            sendDoc('init');
            break;
          case 'edit': {
            if (msg.baseVersion !== document.version) {
              // webview is behind; resend authoritative text
              sendDoc('update');
              break;
            }
            if (msg.text === document.getText()) {
              sendDoc('update'); // ack so the webview can send its next edit
              break;
            }
            selfText = msg.text;
            const edit = new vscode.WorkspaceEdit();
            edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), msg.text);
            await vscode.workspace.applyEdit(edit);
            break;
          }
          case 'checks':
            this.publishChecks(document, msg.items);
            break;
          case 'exportResult':
            await this.saveExport(msg.kind, msg.base64, msg.defaultName, document.uri);
            break;
          case 'exportError':
            vscode.window.showErrorMessage(
              `Export ${msg.kind.toUpperCase()} failed: ${msg.message}`,
            );
            break;
          case 'log':
            console[msg.level === 'info' ? 'log' : msg.level]('[diagram webview]', msg.message);
            break;
        }
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.toString() !== document.uri.toString() || !ready) return;
        if (selfText !== undefined && document.getText() === selfText) {
          // our own edit: webview already has this text; just advance its version
          selfText = undefined;
          const info = inspectText(document.getText());
          this.publishSchemaDiagnostics(document, info);
          void post({
            type: 'update',
            version: document.version,
            text: document.getText(),
            error: info.error,
          });
          return;
        }
        sendDoc('update');
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('diagramFromPhoto'))
          void post({ type: 'settings', settings: getSettings() });
      }),
      panel.onDidChangeViewState(() => {
        if (panel.active) this.active = panel;
      }),
    ];
    panel.onDidDispose(() => {
      subs.forEach((s) => s.dispose());
      this.panels.delete(document.uri.toString());
      if (this.active === panel) this.active = undefined;
      this.diagnostics.delete(document.uri);
    });
  }

  private publishSchemaDiagnostics(
    document: vscode.TextDocument,
    info: ReturnType<typeof inspectText>,
  ): void {
    const diags: vscode.Diagnostic[] = [];
    if (info.error) {
      diags.push(
        new vscode.Diagnostic(
          new vscode.Range(0, 0, 0, 1),
          info.error,
          vscode.DiagnosticSeverity.Error,
        ),
      );
    }
    for (const i of info.issues)
      diags.push(
        new vscode.Diagnostic(
          new vscode.Range(0, 0, 0, 1),
          `${i.path}: ${i.message}`,
          vscode.DiagnosticSeverity.Error,
        ),
      );
    this.schemaDiags.set(document.uri.toString(), diags);
    this.flush(document);
  }

  private schemaDiags = new Map<string, vscode.Diagnostic[]>();
  private checkDiags = new Map<string, vscode.Diagnostic[]>();

  private publishChecks(document: vscode.TextDocument, items: CheckItem[]): void {
    const text = document.getText();
    const diags = items.map((it) => {
      let range = new vscode.Range(0, 0, 0, 1);
      for (const ref of it.refs) {
        const idx = text.indexOf(`"id": ${JSON.stringify(ref)}`);
        if (idx >= 0) {
          const pos = document.positionAt(idx);
          range = new vscode.Range(pos, document.positionAt(idx + ref.length + 8));
          break;
        }
      }
      const d = new vscode.Diagnostic(
        range,
        it.message,
        it.severity === 'warning'
          ? vscode.DiagnosticSeverity.Warning
          : vscode.DiagnosticSeverity.Information,
      );
      d.source = 'diagram';
      d.code = it.id;
      return d;
    });
    this.checkDiags.set(document.uri.toString(), diags);
    this.flush(document);
  }

  private flush(document: vscode.TextDocument): void {
    const k = document.uri.toString();
    this.diagnostics.set(document.uri, [
      ...(this.schemaDiags.get(k) ?? []),
      ...(this.checkDiags.get(k) ?? []),
    ]);
  }

  private async saveExport(
    kind: ExportKind,
    base64: string,
    defaultName: string,
    docUri: vscode.Uri,
  ): Promise<void> {
    const dir = vscode.Uri.joinPath(docUri, '..');
    const target = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.joinPath(dir, defaultName),
      filters: { [kind.toUpperCase()]: [kind] },
      saveLabel: `Export ${kind.toUpperCase()}`,
    });
    if (!target) return;
    await vscode.workspace.fs.writeFile(target, Buffer.from(base64, 'base64'));
    const pick = await vscode.window.showInformationMessage(
      `Exported ${vscode.workspace.asRelativePath(target)}`,
      'Reveal in Explorer',
    );
    if (pick) await vscode.commands.executeCommand('revealFileInOS', target);
  }

  private html(webview: vscode.Webview, distUri: vscode.Uri, mediaUri: vscode.Uri): string {
    const n = nonce();
    const script = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'webview.js'));
    const css = webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, 'webview.css'));
    const csp = [
      `default-src 'none'`,
      `script-src 'nonce-${n}'`,
      `style-src 'nonce-${n}' ${webview.cspSource}`,
      `font-src ${webview.cspSource}`,
      `img-src ${webview.cspSource} data: blob:`,
      `worker-src blob:`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${css}" nonce="${n}">
<title>Diagram</title></head>
<body>
<div id="app">
  <div id="toolbar" role="toolbar" aria-label="Diagram tools"></div>
  <div id="stage"><svg id="canvas" tabindex="0"></svg><div id="banner" hidden></div></div>
  <aside id="panel" aria-label="Properties and analysis"></aside>
</div>
<script nonce="${n}" src="${script}"></script>
</body></html>`;
  }
}
