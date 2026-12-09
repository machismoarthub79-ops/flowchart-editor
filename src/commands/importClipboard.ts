import * as vscode from 'vscode';
import { importFromText } from '../model/import';

export function registerImport(ctx: vscode.ExtensionContext): void {
  ctx.subscriptions.push(
    vscode.commands.registerCommand('diagramFromPhoto.importClipboard', async () => {
      const text = await vscode.env.clipboard.readText();
      const res = importFromText(text);
      if (!res.ok) {
        vscode.window.showErrorMessage(`Import failed — ${res.message}`);
        return;
      }
      const doc = await vscode.workspace.openTextDocument({ language: 'json', content: res.json });
      const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
      const target = await vscode.window.showSaveDialog({
        defaultUri: folder ? vscode.Uri.joinPath(folder, 'untitled.diagram.json') : undefined,
        saveLabel: 'Save diagram',
      });
      if (!target) {
        // keep as untitled text; user can save later
        await vscode.window.showTextDocument(doc);
        return;
      }
      await vscode.workspace.fs.writeFile(target, Buffer.from(res.json, 'utf8'));
      await vscode.commands.executeCommand('vscode.openWith', target, 'diagramFromPhoto.editor');
      if (res.changes.length) {
        const pick = await vscode.window.showInformationMessage(
          `Imported with ${res.changes.length} fix(es).`,
          'Show Details',
        );
        if (pick === 'Show Details') {
          const out = vscode.window.createOutputChannel('Diagram From Photo');
          out.appendLine(res.changes.map((c) => `• ${c}`).join('\n'));
          out.show(true);
        }
      }
    }),
    vscode.commands.registerCommand('diagramFromPhoto.new', async () => {
      const starter = {
        version: 1,
        meta: { title: 'New diagram', type: 'flowchart', direction: 'TB' },
        nodes: [
          { id: 'n1', label: 'Start', shape: 'terminal' },
          { id: 'n2', label: 'Do something', shape: 'step' },
          { id: 'n3', label: 'Done', shape: 'terminal' },
        ],
        edges: [
          { id: 'e1', source: 'n1', target: 'n2' },
          { id: 'e2', source: 'n2', target: 'n3' },
        ],
      };
      const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
      const target = await vscode.window.showSaveDialog({
        defaultUri: folder ? vscode.Uri.joinPath(folder, 'new.diagram.json') : undefined,
        saveLabel: 'Create diagram',
      });
      if (!target) return;
      await vscode.workspace.fs.writeFile(
        target,
        Buffer.from(JSON.stringify(starter, null, 2) + '\n', 'utf8'),
      );
      await vscode.commands.executeCommand('vscode.openWith', target, 'diagramFromPhoto.editor');
    }),
    vscode.commands.registerCommand('diagramFromPhoto.openAsText', async (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      const u =
        target instanceof vscode.Uri ? target : (target as { uri?: vscode.Uri } | undefined)?.uri;
      if (u) await vscode.commands.executeCommand('vscode.openWith', u, 'default');
    }),
  );
}
