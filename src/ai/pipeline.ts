import { importFromText } from '../model/import';
import type { ImportResult } from '../model/import';
import type { AiClient, ImageInput } from './types';

export interface PhotoResult {
  json: string;
  changes: string[];
  lowConfidence: number;
  /** model replies, kept so a failure can be inspected */
  attempts: number;
}

export class PipelineError extends Error {
  constructor(
    message: string,
    readonly lastReply: string,
  ) {
    super(message);
  }
}

/**
 * Photo → AI → diagram JSON. If the reply cannot be turned into a diagram, the model is
 * shown its own reply plus the error once and asked to correct it.
 */
export async function photoToDiagram(
  client: AiClient,
  image: ImageInput,
  prompt: string,
  signal?: AbortSignal,
): Promise<PhotoResult> {
  let reply = await client.generate({ image, prompt, signal });
  let res: ImportResult = importFromText(reply);
  if (res.ok)
    return { json: res.json, changes: res.changes, lowConfidence: res.lowConfidence, attempts: 1 };
  const firstError = res.message;
  reply = await client.generate({
    image,
    prompt,
    signal,
    retry: { previousReply: reply, error: firstError },
  });
  res = importFromText(reply);
  if (res.ok)
    return { json: res.json, changes: res.changes, lowConfidence: res.lowConfidence, attempts: 2 };
  throw new PipelineError(
    `The model's reply could not be turned into a diagram: ${res.message}`,
    reply,
  );
}
