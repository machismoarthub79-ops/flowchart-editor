export interface ImageInput {
  bytes: Uint8Array;
  mime: string;
}

export interface GenerateRequest {
  image: ImageInput;
  prompt: string;
  /** set on the retry: what the model said last time and why it could not be used */
  retry?: { previousReply: string; error: string };
  signal?: AbortSignal;
}

/** One AI backend (Copilot via VS Code, or the Anthropic API). Returns the raw text reply. */
export interface AiClient {
  readonly name: string;
  generate(req: GenerateRequest): Promise<string>;
}

export class AiError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'rate' | 'unsupported' | 'network' | 'other' = 'other',
  ) {
    super(message);
  }
}

export const SUPPORTED_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export function mimeFromPath(path: string): string | undefined {
  const m = /\.[a-z0-9]+$/i.exec(path);
  return m ? SUPPORTED_MIME[m[0].toLowerCase()] : undefined;
}

export const RETRY_TEXT = (error: string): string =>
  `That reply could not be used: ${error}\nReturn ONLY the corrected JSON in one code block, no prose.`;
