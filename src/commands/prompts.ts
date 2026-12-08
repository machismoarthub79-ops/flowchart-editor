import * as vscode from 'vscode';

export async function readPrompt(
  ctx: vscode.ExtensionContext,
  kind: 'short' | 'full',
): Promise<string> {
  const uri = vscode.Uri.joinPath(ctx.extensionUri, 'prompts', `ai-prompt-${kind}.md`);
  const bytes = await vscode.workspace.fs.readFile(uri);
  let text = Buffer.from(bytes).toString('utf8');
  if (kind === 'full') {
    const schemaBytes = await vscode.workspace.fs.readFile(
      vscode.Uri.joinPath(ctx.extensionUri, 'schema', 'diagram.schema.json'),
    );
    text += '\n```json\n' + Buffer.from(schemaBytes).toString('utf8').trim() + '\n```\n';
  }
  return text;
}

export function registerPromptCommands(ctx: vscode.ExtensionContext): void {
  const copy = (kind: 'short' | 'full') => async () => {
    await vscode.env.clipboard.writeText(await readPrompt(ctx, kind));
    vscode.window.showInformationMessage(
      `AI prompt (${kind}) copied. Paste it into Copilot Chat with your photo attached.`,
    );
  };
  ctx.subscriptions.push(
    vscode.commands.registerCommand('diagramFromPhoto.copyPromptShort', copy('short')),
    vscode.commands.registerCommand('diagramFromPhoto.copyPromptFull', copy('full')),
    vscode.commands.registerCommand('diagramFromPhoto.createPromptFile', async () => {
      const folder = vscode.workspace.workspaceFolders?.[0];
      if (!folder) {
        vscode.window.showWarningMessage('Open a folder first.');
        return;
      }
      const target = vscode.Uri.joinPath(
        folder.uri,
        '.github',
        'prompts',
        'photo-to-diagram.prompt.md',
      );
      try {
        await vscode.workspace.fs.stat(target);
        const pick = await vscode.window.showWarningMessage(
          'photo-to-diagram.prompt.md already exists. Overwrite?',
          { modal: true },
          'Overwrite',
        );
        if (pick !== 'Overwrite') return;
      } catch {
        const ok = await vscode.window.showInformationMessage(
          `Create ${vscode.workspace.asRelativePath(target)}?`,
          { modal: true },
          'Create',
        );
        if (ok !== 'Create') return;
      }
      const body = [
        '---',
        'mode: agent',
        'description: Convert an attached diagram photo into a *.diagram.json file',
        '---',
        '',
        await readPrompt(ctx, 'full'),
      ].join('\n');
      await vscode.workspace.fs.writeFile(target, Buffer.from(body, 'utf8'));
      await vscode.window.showTextDocument(target);
    }),
  );
}
