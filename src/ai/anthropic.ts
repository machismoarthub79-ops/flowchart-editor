import { AiError } from './types';
import type { AiClient, GenerateRequest } from './types';
import { RETRY_TEXT } from './types';

export const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

export interface AnthropicOptions {
  apiKey: string;
  model: string;
  fetchFn?: typeof fetch;
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

export function createAnthropicClient(o: AnthropicOptions): AiClient {
  const doFetch = o.fetchFn ?? fetch;
  return {
    name: `Anthropic (${o.model})`,
    async generate(req: GenerateRequest): Promise<string> {
      const first = {
        role: 'user',
        content: [
          {
            type: 'image',
            source: { type: 'base64', media_type: req.image.mime, data: toBase64(req.image.bytes) },
          },
          { type: 'text', text: req.prompt },
        ],
      };
      const messages: unknown[] = [first];
      if (req.retry) {
        messages.push({ role: 'assistant', content: req.retry.previousReply || '(empty)' });
        messages.push({ role: 'user', content: RETRY_TEXT(req.retry.error) });
      }
      let res: Response;
      try {
        res = await doFetch(ANTHROPIC_URL, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': o.apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({ model: o.model, max_tokens: 8192, messages }),
          signal: req.signal,
        });
      } catch (e) {
        if ((e as Error).name === 'AbortError') throw e;
        throw new AiError(`Could not reach the Anthropic API: ${(e as Error).message}`, 'network');
      }
      if (!res.ok) {
        let detail = '';
        try {
          detail = ((await res.json()) as { error?: { message?: string } }).error?.message ?? '';
        } catch {
          /* ignore */
        }
        if (res.status === 401 || res.status === 403)
          throw new AiError(`Anthropic rejected the API key (${res.status}). ${detail}`, 'auth');
        if (res.status === 429)
          throw new AiError(`Anthropic rate limit reached. ${detail}`, 'rate');
        if (res.status === 400)
          throw new AiError(
            `Anthropic could not use this image or model: ${detail}`,
            'unsupported',
          );
        throw new AiError(`Anthropic API error ${res.status}. ${detail}`);
      }
      const body = (await res.json()) as { content?: { type: string; text?: string }[] };
      const text = (body.content ?? [])
        .filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join('');
      if (!text.trim()) throw new AiError('Anthropic returned an empty reply.');
      return text;
    },
  };
}
