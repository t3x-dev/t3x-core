import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { promptImageBlock, promptTextLength } from '../../llm/content';
import { ClaudeProvider } from '../../providers/llm/claude';
import { GeminiProvider } from '../../providers/llm/gemini';
import { OpenAIProvider } from '../../providers/llm/openai';

const savedProxy: Record<string, string | undefined> = {};
const proxyKeys = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'];
const mockFetch = vi.fn();

beforeAll(() => {
  for (const key of proxyKeys) {
    savedProxy[key] = process.env[key];
    delete process.env[key];
  }
  vi.stubGlobal('fetch', mockFetch);
});

afterAll(() => {
  vi.unstubAllGlobals();
  for (const key of proxyKeys) {
    if (savedProxy[key] !== undefined) process.env[key] = savedProxy[key];
  }
});

beforeEach(() => {
  mockFetch.mockReset();
});

function response(chunks: string[]) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
    { status: 200 }
  );
}

async function collect(stream: AsyncIterable<unknown>) {
  const events: unknown[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

const prompt = { messages: [{ role: 'user' as const, content: 'Hello' }] };

describe('provider prompt streaming', () => {
  it('allows slow OpenAI calls and live streams past the old request deadlines', async () => {
    vi.useFakeTimers();
    try {
      const provider = new OpenAIProvider({ apiKey: 'test' });
      const controller = new AbortController();
      const options = { signal: controller.signal };
      mockFetch.mockImplementation(async (url: string, init: RequestInit) => {
        await new Promise((resolve) => setTimeout(resolve, 125_000));
        init.signal?.throwIfAborted();
        if (url.endsWith('/responses'))
          return Response.json({
            status: 'completed',
            output: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }],
          });
        if (JSON.parse(String(init.body)).stream) return response(['data: [DONE]\n\n']);
        return Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
      });
      const pending = Promise.all([
        provider.generate('test', options),
        provider.generateFromPrompt(prompt, options),
        provider.generateStructured(prompt, z.object({ ok: z.boolean() }), options),
        provider.generateWithTools(prompt, [], options),
        collect(provider.streamFromPrompt(prompt, options)),
      ]);
      await vi.advanceTimersByTimeAsync(125_000);
      const results = await pending;
      expect(results[2].data.ok).toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(5);
      for (const [, init] of mockFetch.mock.calls) expect(init.signal).toBe(controller.signal);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['data: {"choices":[{"delta":{"content":"partial"}}]}\n\n', /before completion/],
    ['data: {"error":{"message":"failed"}}\n\ndata: [DONE]\n\n', /stream failed/],
    ['data: malformed\n\ndata: [DONE]\n\n', /Invalid stream data/],
  ] as const)('rejects unfinished or failed OpenAI streams (%s)', async (chunk, message) => {
    mockFetch.mockResolvedValue(response([chunk]));
    await expect(
      collect(new OpenAIProvider({ apiKey: 'test' }).streamFromPrompt(prompt, {}))
    ).rejects.toThrow(message);
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('cancels a pending request without retrying or reporting a timeout', async () => {
    const controller = new AbortController();
    mockFetch.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
        })
    );
    const provider = new OpenAIProvider({ apiKey: 'test' });
    const pending = provider.generateStructured(prompt, z.object({ ok: z.boolean() }), {
      signal: controller.signal,
    });
    controller.abort(new Error('stop'));
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('streams OpenAI chat completion deltas and usage', async () => {
    mockFetch.mockResolvedValue(
      response([
        'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2}}\n\n',
        'data: [DONE]\n\n',
      ])
    );
    const provider = new OpenAIProvider({ apiKey: 'test' });
    expect(
      await collect(provider.streamFromPrompt(prompt, { model: 'gpt-5.4', reasoningEffort: 'low' }))
    ).toEqual([
      { type: 'text', text: 'Hel' },
      { type: 'text', text: 'lo' },
      { type: 'done', usage: { inputTokens: 3, outputTokens: 2 } },
    ]);
    const body = JSON.parse(mockFetch.mock.calls[0]?.[1].body);
    expect(body.reasoning_effort).toBe('low');
    expect(body.temperature).toBeUndefined();
  });

  const tools = [{ name: 'read', description: 'Read', input_schema: { type: 'object' } }];
  const sse = (events: Array<{ type: string } & Record<string, unknown>>) =>
    response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));

  it('shows OpenAI text live while tools are available and returns the terminal response', async () => {
    const output = [
      { type: 'reasoning', id: 'r', encrypted_content: 'opaque' },
      { type: 'message', content: [{ type: 'output_text', text: 'Hello' }] },
      { type: 'function_call', call_id: 'call', name: 'read', arguments: '{"path":"a"}' },
    ];
    mockFetch.mockResolvedValue(
      sse([
        { type: 'response.output_text.delta', delta: 'Hel' },
        { type: 'response.output_text.delta', delta: 'lo' },
        {
          type: 'response.completed',
          response: {
            status: 'completed',
            output,
            usage: { input_tokens: 5, output_tokens: 4 },
          },
        },
      ])
    );
    const onText = vi.fn();
    const result = await new OpenAIProvider({ apiKey: 'test' }).generateWithTools(prompt, tools, {
      model: 'gpt-5.4',
      onText,
    });
    expect(onText.mock.calls).toEqual([['Hel'], ['lo']]);
    expect(result).toMatchObject({
      tool_calls: [{ id: 'call', name: 'read', input: { path: 'a' } }],
      stop_reason: 'tool_use',
      usage: { inputTokens: 5, outputTokens: 4 },
    });
    expect(result._rawAssistantContent?.[0]).toMatchObject({ item: output[0] });
    expect(JSON.parse(mockFetch.mock.calls[0]?.[1].body).stream).toBe(true);
  });

  it('rebuilds a Claude tool response, with signed thinking, from its live events', async () => {
    mockFetch.mockResolvedValue(
      sse([
        { type: 'message_start', message: { usage: { input_tokens: 7, output_tokens: 1 } } },
        {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'thinking', thinking: '' },
        },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'thinking_delta', thinking: 'Plan' },
        },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'signature_delta', signature: 'signed' },
        },
        { type: 'content_block_stop', index: 0 },
        { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Checking' } },
        { type: 'content_block_stop', index: 1 },
        {
          type: 'content_block_start',
          index: 2,
          content_block: { type: 'tool_use', id: 'call', name: 'read', input: {} },
        },
        {
          type: 'content_block_delta',
          index: 2,
          delta: { type: 'input_json_delta', partial_json: '{"path":' },
        },
        {
          type: 'content_block_delta',
          index: 2,
          delta: { type: 'input_json_delta', partial_json: '"a"}' },
        },
        { type: 'content_block_stop', index: 2 },
        { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 9 } },
        { type: 'message_stop' },
      ])
    );
    const onText = vi.fn();
    const result = await new ClaudeProvider({ apiKey: 'test' }).generateWithTools(prompt, tools, {
      model: 'claude-test',
      onText,
    });
    expect(onText.mock.calls).toEqual([['Checking']]);
    expect(result).toEqual({
      tool_calls: [{ id: 'call', name: 'read', input: { path: 'a' } }],
      stop_reason: 'tool_use',
      usage: { inputTokens: 7, outputTokens: 9 },
      _rawAssistantContent: [
        { type: 'thinking', thinking: 'Plan', signature: 'signed' },
        { type: 'text', text: 'Checking' },
        { type: 'tool_use', id: 'call', name: 'read', input: { path: 'a' } },
      ],
    });
  });

  it.each([
    ['OpenAI', new OpenAIProvider({ apiKey: 'test' }), 'response.output_text.delta'],
    ['Claude', new ClaudeProvider({ apiKey: 'test' }), 'message_start'],
  ])('never accepts a %s tool response that stops early', async (_name, provider, type) => {
    mockFetch.mockImplementation(async () => sse([{ type, delta: 'partial' }]));
    await expect(
      provider.generateWithTools(prompt, tools, { model: 'test', onText: vi.fn() })
    ).rejects.toThrow(/before completion/);
    mockFetch.mockImplementation(async () => sse([{ type: 'error' }]));
    await expect(
      provider.generateWithTools(prompt, tools, { model: 'test', onText: vi.fn() })
    ).rejects.toThrow(/stream failed/);
  });

  it.each([
    [
      { type: 'error', error: { type: 'insufficient_quota', code: 'credit_balance_exhausted' } },
      402,
    ],
    [{ type: 'response.failed', response: { error: { code: 'rate_limit_exceeded' } } }, 429],
    [{ type: 'error', code: 'server_error', message: 'secret' }, 503],
    [{ type: 'error', error: { code: 'something new', message: 'secret' } }, undefined],
  ])('keeps why a stream failed, without the text of the provider', async (event, statusCode) => {
    mockFetch.mockImplementation(async () => sse([event]));
    const failure = await new OpenAIProvider({ apiKey: 'test' })
      .generateWithTools(prompt, tools, { model: 'test', onText: vi.fn() })
      .catch((error) => error);
    expect(failure).toMatchObject({ statusCode });
    expect(failure.message).toContain('stream failed');
    expect(failure.message).not.toContain('secret');
  });

  it('streams Gemini visible parts and usage', async () => {
    mockFetch.mockResolvedValue(
      response([
        'data: {"candidates":[{"content":{"parts":[{"text":"Hel"}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"lo"}]}}],"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":2}}\n\n',
      ])
    );
    const provider = new GeminiProvider({ apiKey: 'test' });
    expect(await collect(provider.streamFromPrompt(prompt, { model: 'gemini-2.5-pro' }))).toEqual([
      { type: 'text', text: 'Hel' },
      { type: 'text', text: 'lo' },
      { type: 'done', usage: { inputTokens: 3, outputTokens: 2 } },
    ]);
  });

  it('streams Claude text deltas and usage', async () => {
    mockFetch.mockResolvedValue(
      response([
        'event: message_start\ndata: {"message":{"usage":{"input_tokens":3}}}\n\n',
        'event: content_block_delta\ndata: {"delta":{"type":"text_delta","text":"Hel"}}\n\n',
        'event: content_block_delta\ndata: {"delta":{"type":"text_delta","text":"lo"}}\n\n',
        'event: message_delta\ndata: {"usage":{"output_tokens":2}}\n\n',
        'event: message_stop\ndata: {}\n\n',
      ])
    );
    const provider = new ClaudeProvider({ apiKey: 'test' });
    expect(
      await collect(provider.streamFromPrompt(prompt, { model: 'claude-sonnet-4-6' }))
    ).toEqual([
      { type: 'text', text: 'Hel' },
      { type: 'text', text: 'lo' },
      { type: 'done', usage: { inputTokens: 3, outputTokens: 2 } },
    ]);
  });
});

describe('provider prompt images', () => {
  const imagePrompt = {
    messages: [
      {
        role: 'user' as const,
        content: [{ type: 'text', text: 'What is this?' }, promptImageBlock('image/png', 'AAAA')],
      },
    ],
  };

  it('maps image blocks to OpenAI chat image_url parts', async () => {
    mockFetch.mockResolvedValue(response(['data: [DONE]\n\n']));
    await collect(new OpenAIProvider({ apiKey: 'test' }).streamFromPrompt(imagePrompt, {}));
    const body = JSON.parse(mockFetch.mock.calls[0]?.[1].body);
    expect(body.messages[0].content).toEqual([
      { type: 'text', text: 'What is this?' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
    ]);
  });

  it('maps image blocks to Gemini inlineData parts', async () => {
    mockFetch.mockResolvedValue(response([]));
    await collect(new GeminiProvider({ apiKey: 'test' }).streamFromPrompt(imagePrompt, {}));
    const body = JSON.parse(mockFetch.mock.calls[0]?.[1].body);
    expect(body.contents[0].parts).toEqual([
      { text: 'What is this?' },
      { inlineData: { mimeType: 'image/png', data: 'AAAA' } },
    ]);
  });

  it('measures prompt size without inline image bytes', () => {
    const large = {
      messages: [
        { role: 'user' as const, content: [promptImageBlock('image/png', 'A'.repeat(10_000))] },
      ],
    };
    expect(promptTextLength(large)).toBeLessThan(100);
  });
});
