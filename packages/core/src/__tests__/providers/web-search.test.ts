import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaudeProvider } from '../../providers/llm/claude';
import { OpenAIProvider } from '../../providers/llm/openai';
import { withWebSources } from '../../providers/llm/web-sources';

const mockFetch = vi.fn();
beforeEach(() => {
  mockFetch.mockReset();
  for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) vi.stubEnv(key, '');
  vi.stubGlobal('fetch', mockFetch);
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const prompt = { messages: [{ role: 'user' as const, content: 'What is new?' }] };
const sse = (events: object[]) =>
  new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''));
const sent = (call: number) => JSON.parse(String(mockFetch.mock.calls[call]?.[1].body));

describe('withWebSources', () => {
  it('links each cited page once and keeps links the text already has', () => {
    expect(
      withWebSources('A fact. ', [
        { url: 'https://www.example.com/a_(b)' },
        { url: 'https://www.example.com/a_(b)' },
      ])
    ).toBe('A fact. ([example.com](https://www.example.com/a_%28b%29)) ');
    const linked = 'A fact ([example.com](https://example.com/a))';
    expect(withWebSources(linked, [{ url: 'https://example.com/a' }])).toBe(linked);
  });

  it('ignores addresses that are not web pages', () => {
    expect(withWebSources('Text', [{ url: 'javascript:alert(1)' }, { url: 'nope' }, {}])).toBe(
      'Text'
    );
  });
});

describe('OpenAI web search', () => {
  const search = { type: 'web_search_call', id: 'ws_1', status: 'completed' };
  const message = {
    type: 'message',
    content: [
      {
        type: 'output_text',
        text: 'It shipped.',
        annotations: [{ type: 'url_citation', url: 'https://example.com/news', title: 'News' }],
      },
    ],
  };

  it('offers the hosted search, reports it and links its sources', async () => {
    mockFetch.mockResolvedValue(
      sse([
        { type: 'response.output_item.added', item: search },
        { type: 'response.output_item.done', item: search },
        { type: 'response.output_text.delta', delta: 'It shipped.' },
        {
          type: 'response.completed',
          response: { status: 'completed', output: [search, message] },
        },
      ])
    );
    const onSearch = vi.fn();
    const result = await new OpenAIProvider({ apiKey: 'test' }).generateWithTools(prompt, [], {
      model: 'gpt-5.4',
      onText: vi.fn(),
      webSearch: { onSearch },
    });
    expect(sent(0).tools).toEqual([{ type: 'web_search' }]);
    expect(onSearch.mock.calls).toEqual([
      [{ id: 'ws_1', status: 'started' }],
      [{ id: 'ws_1', status: 'completed' }],
    ]);
    expect(result.text).toBe('It shipped. ([example.com](https://example.com/news))');
    // The continuation needs the original item, not a rewritten one.
    expect(result._rawAssistantContent).toContainEqual(expect.objectContaining({ item: search }));
  });

  it('answers without search when the model does not support it', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response('unsupported tool', { status: 400 }))
      .mockResolvedValueOnce(Response.json({ status: 'completed', output: [message] }));
    const result = await new OpenAIProvider({ apiKey: 'test' }).generateWithTools(prompt, [], {
      model: 'gpt-5.4',
      webSearch: {},
    });
    expect(sent(1).tools).toEqual([]);
    expect(result.stop_reason).toBe('end_turn');
  });

  it('never searches unless asked to', async () => {
    mockFetch.mockResolvedValue(new Response('bad request', { status: 400 }));
    await expect(
      new OpenAIProvider({ apiKey: 'test' }).generateWithTools(prompt, [], { model: 'gpt-5.4' })
    ).rejects.toThrow('400');
    expect(mockFetch).toHaveBeenCalledOnce();
    expect(sent(0).tools).toEqual([]);
  });
});

describe('Claude web search', () => {
  const use = { type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: {} };
  const found = { type: 'web_search_tool_result', tool_use_id: 'srv_1', content: [] };

  it('continues a paused search and links streamed citations', async () => {
    mockFetch
      .mockResolvedValueOnce(
        sse([
          { type: 'message_start', message: { usage: { input_tokens: 5 } } },
          { type: 'content_block_start', index: 0, content_block: use },
          {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'input_json_delta', partial_json: '{"query":"news"}' },
          },
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', delta: { stop_reason: 'pause_turn' } },
          { type: 'message_stop' },
        ])
      )
      .mockResolvedValueOnce(
        sse([
          { type: 'message_start', message: { usage: { input_tokens: 7 } } },
          { type: 'content_block_start', index: 0, content_block: found },
          { type: 'content_block_stop', index: 0 },
          { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
          {
            type: 'content_block_delta',
            index: 1,
            delta: {
              type: 'citations_delta',
              citation: { type: 'web_search_result_location', url: 'https://example.com/news' },
            },
          },
          {
            type: 'content_block_delta',
            index: 1,
            delta: { type: 'text_delta', text: 'It shipped.' },
          },
          { type: 'content_block_stop', index: 1 },
          {
            type: 'message_delta',
            delta: { stop_reason: 'end_turn' },
            usage: { output_tokens: 3 },
          },
          { type: 'message_stop' },
        ])
      );
    const onSearch = vi.fn();
    const result = await new ClaudeProvider({ apiKey: 'test' }).generateWithTools(prompt, [], {
      model: 'claude-sonnet-4-6',
      onText: vi.fn(),
      webSearch: { onSearch },
    });
    expect(sent(0).tools).toEqual([
      { type: 'web_search_20250305', name: 'web_search', max_uses: 5 },
    ]);
    expect(sent(1).messages.at(-1)).toEqual({
      role: 'assistant',
      content: [{ ...use, input: { query: 'news' } }],
    });
    expect(onSearch.mock.calls.map(([event]) => event.status)).toEqual(['started', 'completed']);
    expect(result.text).toBe('It shipped. ([example.com](https://example.com/news))');
    expect(result.usage).toEqual({ inputTokens: 12, outputTokens: 3 });
  });
});
