import { LLMProviderError } from '../../llm/types';

export interface ProviderSseFrame {
  event: string;
  data: string;
}

function framesFromBuffer(buffer: string, flush: boolean) {
  const parts = buffer.split(/\r?\n\r?\n/);
  const remaining = flush ? '' : (parts.pop() ?? '');
  if (flush && parts.at(-1) === '') parts.pop();
  return { frames: parts.filter(Boolean), remaining };
}

export async function* readProviderSse(response: Response): AsyncGenerator<ProviderSseFrame> {
  const reader = response.body?.getReader();
  if (!reader) throw new TypeError('Provider response has no body');
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const parsed = framesFromBuffer(buffer, done);
      buffer = parsed.remaining;
      for (const frame of parsed.frames) {
        let event = '';
        const data: string[] = [];
        for (const line of frame.split(/\r?\n/)) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
        }
        if (data.length > 0) yield { event, data: data.join('\n') };
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

const streamStatus: Array<[RegExp, number]> = [
  [/insufficient_quota|credit_balance|billing/, 402],
  [/rate_limit/, 429],
  [/context_length|request_too_large/, 413],
  [/authentication/, 401],
  [/permission/, 403],
  [/not_found/, 404],
  [/overloaded|server_error|api_error|unavailable/, 503],
];

/**
 * A reply can start with success and fail inside the stream. Keep the provider's own short code,
 * and the status it would have had, so a person reads the real cause. The provider's text stays
 * out, because it may repeat the request.
 */
export function streamFailure(providerId: string, data: string): LLMProviderError {
  let codes = '';
  try {
    const event = JSON.parse(data);
    const error = event.error ?? event.response?.error ?? event;
    codes = [error.code, error.type]
      .filter((code) => typeof code === 'string' && /^[a-z_]{1,60}$/.test(code) && code !== 'error')
      .join(', ');
  } catch {
    // Without a readable code, only the failure itself is known.
  }
  const status = streamStatus.find(([code]) => code.test(codes))?.[1];
  return new LLMProviderError(
    providerId,
    status,
    `Provider stream failed${codes && ` (${codes})`}`
  );
}
