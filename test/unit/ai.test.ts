import { describe, expect, it, vi } from 'vitest';
import { createAnthropicClient } from '../../src/ai/anthropic';
import { photoToDiagram, PipelineError } from '../../src/ai/pipeline';
import { mimeFromPath } from '../../src/ai/types';
import type { AiClient } from '../../src/ai/types';

const good =
  '```json\n{"version":1,"nodes":[{"id":"a","label":"START","shape":"terminal"},{"id":"b","label":"END","shape":"terminal"}],"edges":[{"from":"a","to":"b"}]}\n```';
const img = { bytes: new Uint8Array([1, 2, 3]), mime: 'image/png' };

describe('photoToDiagram', () => {
  it('returns on first good reply', async () => {
    const gen = vi.fn().mockResolvedValue(good);
    const r = await photoToDiagram({ name: 'x', generate: gen } as AiClient, img, 'p');
    expect(r.attempts).toBe(1);
    expect(JSON.parse(r.json).nodes).toHaveLength(2);
  });
  it('retries once with error feedback', async () => {
    const gen = vi.fn().mockResolvedValueOnce('sorry no').mockResolvedValueOnce(good);
    const r = await photoToDiagram({ name: 'x', generate: gen } as AiClient, img, 'p');
    expect(r.attempts).toBe(2);
    expect(gen.mock.calls[1][0].retry.previousReply).toBe('sorry no');
  });
  it('throws PipelineError after two bad replies', async () => {
    const gen = vi.fn().mockResolvedValue('nope');
    await expect(
      photoToDiagram({ name: 'x', generate: gen } as AiClient, img, 'p'),
    ).rejects.toBeInstanceOf(PipelineError);
    expect(gen).toHaveBeenCalledTimes(2);
  });
});

describe('anthropic client', () => {
  it('posts image + key and returns text', async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: 'hi' }] }),
    });
    const c = createAnthropicClient({
      apiKey: 'k',
      model: 'm',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(await c.generate({ image: img, prompt: 'p' })).toBe('hi');
    const [, init] = fetchFn.mock.calls[0];
    expect(init.headers['x-api-key']).toBe('k');
    const body = JSON.parse(init.body);
    expect(body.messages[0].content[0].source.media_type).toBe('image/png');
  });
  it('maps 401 to auth error', async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: { message: 'bad' } }),
    });
    const c = createAnthropicClient({
      apiKey: 'k',
      model: 'm',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await expect(c.generate({ image: img, prompt: 'p' })).rejects.toMatchObject({ kind: 'auth' });
  });
});

describe('mime', () => {
  it('detects', () => {
    expect(mimeFromPath('/a/B.JPG')).toBe('image/jpeg');
    expect(mimeFromPath('/a/b.bmp')).toBeUndefined();
  });
});
