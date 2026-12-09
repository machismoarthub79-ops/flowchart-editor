import * as vscode from 'vscode';
import { registerCreateFromImage } from './commands/createFromImage';
import { registerImport } from './commands/importClipboard';
import { registerPromptCommands } from './commands/prompts';
import { DiagramEditorProvider } from './editor/DiagramEditorProvider';

export function activate(ctx: vscode.ExtensionContext): void {
  const provider = DiagramEditorProvider.register(ctx);
  registerPromptCommands(ctx);
  registerImport(ctx);
  registerCreateFromImage(ctx);
  const cmd = (id: string, fn: () => void) =>
    ctx.subscriptions.push(vscode.commands.registerCommand(`diagramFromPhoto.${id}`, fn));
  cmd('relayout', () => provider.postCommand('relayout'));
  cmd('fit', () => provider.postCommand('fit'));
  cmd('exportPng', () => provider.postCommand('export', 'png'));
  cmd('exportSvg', () => provider.postCommand('export', 'svg'));
  cmd('exportPdf', () => provider.postCommand('export', 'pdf'));
}

export function deactivate(): void {}
