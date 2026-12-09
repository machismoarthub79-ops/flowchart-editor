import * as vscode from 'vscode';
import { createAnthropicClient } from '../ai/anthropic';
import { createCopilotClient, visionModels } from '../ai/copilot';
import { PipelineError, photoToDiagram } from '../ai/pipeline';
import { AiError, mimeFromPath } from '../ai/types';
import type { AiClient } from '../ai/types';
import { readPrompt } from './prompts';

const KEY = 'diagramFromPhoto.anthropicKey';
const out = (): vscode.OutputChannel =>
  (out.ch ??= vscode.window.createOutputChannel('Diagram From Photo'));
out.ch = undefined as vscode.OutputChannel | undefined;

async function pickImage(arg?: vscode.Uri): Promise<vscode.Uri | undefined> {
  if (arg) return arg;
  const sel = await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters: { Images: ['png', 'jpg', 'jpeg', 'webp', 'gif'] },
    openLabel: 'Create diagram from this image',
  });
  return sel?.[0];
}

async function chooseClient(
  ctx: vscode.ExtensionContext,
  token: vscode.CancellationToken,
): Promise<AiClient | undefined> {
  const cfg = vscode.workspace.getConfiguration('diagramFromPhoto');
  let provider = cfg.get<string>('aiProvider', 'ask');
  const copilot = await visionModels(cfg.get<string>('copilotModelFamily') || undefined).catch(
    () => [],
  );
  const hasKey = !!(await ctx.secrets.get(KEY));
  if (provider === 'ask') {
    const items: (vscode.QuickPickItem & { id: string })[] = [];
    if (copilot.length)
      items.push({ id: 'copilot', label: 'GitHub Copilot', description: copilot[0].name });
    items.push({
      id: 'anthropic',
      label: 'Claude (Anthropic API)',
      description: hasKey ? 'API key saved' : 'needs an API key',
    });
    const pick = await vscode.window.showQuickPick(items, {
      placeHolder: 'Which AI should read the image?',
    });
    if (!pick) return undefined;
    provider = pick.id;
  }
  if (provider === 'copilot') {
    if (!copilot.length) {
      vscode.window.showErrorMessage(
        'No Copilot model with image support found. Sign in to GitHub Copilot, or use Claude (Anthropic API).',
      );
      return undefined;
    }
    return createCopilotClient(copilot[0], token);
  }
  let key = await ctx.secrets.get(KEY);
  if (!key) {
    key = await vscode.window.showInputBox({
      prompt: 'Anthropic API key (stored in VS Code secret storage)',
      password: true,
      ignoreFocusOut: true,
    });
    if (!key) return undefined;
    await ctx.secrets.store(KEY, key.trim());
  }
  return createAnthropicClient({
    apiKey: key.trim(),
    model: cfg.get<string>('anthropicModel', 'claude-sonnet-5-5'),
  });
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

async function freeTarget(img: vscode.Uri): Promise<vscode.Uri> {
  const base = img.path.replace(/\.[^./]+$/, '');
  let target = img.with({ path: `${base}.diagram.json` });
  for (let i = 2; await exists(target); i++)
    target = img.with({ path: `${base}-${i}.diagram.json` });
  return target;
}

export function registerCreateFromImage(ctx: vscode.ExtensionContext): void {
  ctx.subscriptions.push(
    vscode.commands.registerCommand(
      'diagramFromPhoto.createFromImage',
      async (arg?: vscode.Uri) => {
        const img = await pickImage(arg instanceof vscode.Uri ? arg : undefined);
        if (!img) return;
        const mime = mimeFromPath(img.path);
        if (!mime) {
          vscode.window.showErrorMessage('Use a PNG, JPG, WebP or GIF image.');
          return;
        }
        const bytes = await vscode.workspace.fs.readFile(img);
        if (bytes.byteLength > 5 * 1024 * 1024) {
          vscode.window.showErrorMessage('Image is over 5 MB. Shrink it and try again.');
          return;
        }
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: 'Diagram From Photo',
            cancellable: true,
          },
          async (progress, token) => {
            const client = await chooseClient(ctx, token);
            if (!client) return;
            const ok = await vscode.window.showWarningMessage(
              `Send "${img.path.split('/').pop()}" to ${client.name}? The image leaves your machine.`,
              { modal: true },
              'Send',
            );
            if (ok !== 'Send') return;
            const ac = new AbortController();
            token.onCancellationRequested(() => ac.abort());
            progress.report({ message: `Reading image with ${client.name}…` });
            try {
              const prompt = await readPrompt(ctx, 'short');
              const res = await photoToDiagram(client, { bytes, mime }, prompt, ac.signal);
              const target = await freeTarget(img);
              await vscode.workspace.fs.writeFile(target, Buffer.from(res.json, 'utf8'));
              await vscode.commands.executeCommand(
                'vscode.openWith',
                target,
                'diagramFromPhoto.editor',
              );
              const note = res.lowConfidence
                ? ` ${res.lowConfidence} item(s) marked low confidence: check them.`
                : '';
              vscode.window.showInformationMessage(`Diagram created.${note}`);
              if (res.changes.length) out().appendLine(res.changes.map((c) => `• ${c}`).join('\n'));
            } catch (e) {
              if ((e as Error).name === 'AbortError') return;
              if (e instanceof AiError && e.kind === 'auth' && e.message.includes('API key'))
                await ctx.secrets.delete(KEY);
              if (e instanceof PipelineError) {
                out().appendLine(`Model reply:\n${e.lastReply}`);
                out().show(true);
              }
              vscode.window.showErrorMessage(`Create from image failed: ${(e as Error).message}`);
            }
          },
        );
      },
    ),
    vscode.commands.registerCommand('diagramFromPhoto.setAnthropicKey', async () => {
      const key = await vscode.window.showInputBox({
        prompt: 'Anthropic API key',
        password: true,
        ignoreFocusOut: true,
      });
      if (key) await ctx.secrets.store(KEY, key.trim());
    }),
    vscode.commands.registerCommand('diagramFromPhoto.clearAnthropicKey', async () => {
      await ctx.secrets.delete(KEY);
      vscode.window.showInformationMessage('Anthropic API key removed.');
    }),
  );
}
