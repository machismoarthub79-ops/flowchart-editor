import * as vscode from 'vscode';
import { AiError, RETRY_TEXT } from './types';
import type { AiClient, GenerateRequest } from './types';

/** Models offered by GitHub Copilot that accept images. */
export async function visionModels(preferFamily?: string): Promise<vscode.LanguageModelChat[]> {
  const all = await vscode.lm.selectChatModels({ vendor: 'copilot' });
  const vision = all.filter(
    (m) => (m as unknown as { capabilities?: { imageInput?: boolean } }).capabilities?.imageInput,
  );
  if (preferFamily) {
    const hit = vision.filter((m) => m.family === preferFamily || m.id === preferFamily);
    if (hit.length) return hit;
  }
  return vision;
}

export function createCopilotClient(
  model: vscode.LanguageModelChat,
  token: vscode.CancellationToken,
): AiClient {
  const Role = vscode.LanguageModelChatMessageRole;
  return {
    name: `GitHub Copilot (${model.name})`,
    async generate(req: GenerateRequest): Promise<string> {
      const messages = [
        new vscode.LanguageModelChatMessage(Role.User, [
          new vscode.LanguageModelTextPart(req.prompt),
          vscode.LanguageModelDataPart.image(req.image.bytes, req.image.mime),
        ]),
      ];
      if (req.retry) {
        messages.push(
          new vscode.LanguageModelChatMessage(Role.Assistant, req.retry.previousReply || '(empty)'),
        );
        messages.push(new vscode.LanguageModelChatMessage(Role.User, RETRY_TEXT(req.retry.error)));
      }
      try {
        const res = await model.sendRequest(
          messages,
          { justification: 'Convert a diagram photo into editable diagram JSON' },
          token,
        );
        let out = '';
        for await (const chunk of res.text) out += chunk;
        if (!out.trim()) throw new AiError('Copilot returned an empty reply.');
        return out;
      } catch (e) {
        if (e instanceof AiError) throw e;
        if (e instanceof vscode.LanguageModelError) {
          if (e.code === vscode.LanguageModelError.NoPermissions.name)
            throw new AiError(
              'Copilot access was not granted. Run the command again and allow it.',
              'auth',
            );
          if (e.code === vscode.LanguageModelError.Blocked.name)
            throw new AiError('Copilot blocked this request (content filter).', 'other');
          if (e.code === vscode.LanguageModelError.NotFound.name)
            throw new AiError('The selected Copilot model is not available.', 'unsupported');
          throw new AiError(`Copilot error: ${e.message}`);
        }
        throw e;
      }
    },
  };
}
