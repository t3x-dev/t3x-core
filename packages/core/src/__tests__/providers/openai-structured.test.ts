import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ProviderExtractionDraftSchema } from '../../extractors/v2/providerDraft';
import { LLMProviderError } from '../../llm/types';
import { OpenAIProvider } from '../../providers/llm/openai';
import { ProposalGenerationDraftStructuredSchema } from '../../transition-proposals/generationDraft';

vi.spyOn(console, 'log').mockImplementation(() => {});

const savedProxy: Record<string, string | undefined> = {};
const proxyKeys = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'];

const mockFetchFn = vi.fn();

beforeAll(() => {
  for (const key of proxyKeys) {
    savedProxy[key] = process.env[key];
    delete process.env[key];
  }
  vi.stubGlobal('fetch', mockFetchFn);
});

afterAll(() => {
  vi.unstubAllGlobals();
  for (const key of proxyKeys) {
    if (savedProxy[key] !== undefined) {
      process.env[key] = savedProxy[key];
    }
  }
});

beforeEach(() => {
  mockFetchFn.mockReset();
});

describe('OpenAIProvider.generateFromPrompt', () => {
  it('uses Astra for unqualified requests and honors a configured 5.4 model', async () => {
    mockFetchFn.mockImplementation(async () =>
      Response.json({ choices: [{ message: { content: 'Ready' } }] })
    );
    await new OpenAIProvider({ apiKey: 'test-key' }).generate('Hi');
    await new OpenAIProvider({ apiKey: 'test-key', model: 'gpt-5.4' }).generate('Hi');
    const [astra, previous] = mockFetchFn.mock.calls.map(([, options]) => JSON.parse(options.body));
    expect(astra).toMatchObject({
      model: 'gpt-6.3-astra',
      reasoning_effort: 'low',
      max_completion_tokens: 2048,
    });
    expect(astra).not.toHaveProperty('max_tokens');
    expect(astra).not.toHaveProperty('temperature');
    expect(previous).toMatchObject({ model: 'gpt-5.4', temperature: 0.3 });
    expect(previous).not.toHaveProperty('reasoning_effort');
  });

  it('sends system message and user messages in OpenAI chat format', async () => {
    mockFetchFn.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              choices: [{ message: { content: 'Hello!' } }],
              usage: { prompt_tokens: 10, completion_tokens: 5 },
            })
          ),
      })
    );

    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    const result = await provider.generateFromPrompt(
      {
        system: 'You are helpful.',
        messages: [{ role: 'user', content: 'Hi' }],
      },
      { model: 'gpt-4o', temperature: 0.1, maxTokens: 100 }
    );

    expect(result.text).toBe('Hello!');
    expect(result.usage.inputTokens).toBe(10);

    const body = JSON.parse(mockFetchFn.mock.calls[0][1].body);
    // System message should be first in messages array
    expect(body.messages[0]).toEqual({ role: 'system', content: 'You are helpful.' });
    expect(body.messages[1]).toEqual({ role: 'user', content: 'Hi' });
    expect(body.model).toBe('gpt-4o');
  });

  it('uses max_completion_tokens for GPT-5 family models', async () => {
    mockFetchFn.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              choices: [{ message: { content: 'Hello!' } }],
              usage: { prompt_tokens: 10, completion_tokens: 5 },
            })
          ),
      })
    );

    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    await provider.generateFromPrompt(
      {
        messages: [{ role: 'user', content: 'Hi' }],
      },
      { model: 'gpt-5.4', temperature: 0.1, maxTokens: 100 }
    );

    const body = JSON.parse(mockFetchFn.mock.calls[0][1].body);
    expect(body.max_completion_tokens).toBe(100);
    expect(body).not.toHaveProperty('max_tokens');
  });
});

describe('OpenAIProvider.generateStructured', () => {
  it('keeps structured output and the requested reasoning effort together on Astra', async () => {
    mockFetchFn.mockResolvedValueOnce(
      Response.json({
        choices: [{ message: { content: JSON.stringify({ title: 'Offline reading' }) } }],
      })
    );
    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    const result = await provider.generateStructured(
      { messages: [{ role: 'user', content: 'Suggest a title' }] },
      z.object({ title: z.string() }),
      { model: 'gpt-6.3-astra', reasoningEffort: 'medium', temperature: 0.2, maxTokens: 800 }
    );
    const request = JSON.parse(mockFetchFn.mock.calls[0][1].body);
    expect(request).toMatchObject({
      model: 'gpt-6.3-astra',
      max_completion_tokens: 800,
      reasoning_effort: 'medium',
      response_format: { type: 'json_schema', json_schema: { strict: true } },
    });
    expect(request).not.toHaveProperty('temperature');
    expect(result.data).toEqual({ title: 'Offline reading' });
    expect(mockFetchFn).toHaveBeenCalledOnce();
  });

  it('sends json_schema response_format and parses response', async () => {
    mockFetchFn.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              choices: [{ message: { content: '{"name": "Alice", "age": 30}' } }],
              usage: { prompt_tokens: 20, completion_tokens: 15 },
            })
          ),
      })
    );

    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    const schema = z.object({ name: z.string(), age: z.number() });
    const result = await provider.generateStructured(
      { messages: [{ role: 'user', content: 'Extract info about Alice, age 30' }] },
      schema,
      { model: 'gpt-4o' }
    );

    expect(result.data).toEqual({ name: 'Alice', age: 30 });
    expect(result.usage.inputTokens).toBe(20);

    // Verify response_format was sent
    const body = JSON.parse(mockFetchFn.mock.calls[0][1].body);
    expect(body.response_format).toBeDefined();
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema.name).toBe('extract_data');
    expect(body.response_format.json_schema.schema).toBeDefined();
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.response_format.json_schema.schema.additionalProperties).toBe(false);
    expect(body.response_format.json_schema.schema.properties.name).toMatchObject({
      type: 'string',
    });
  });

  it('throws LLMProviderError when both structured and plain-text fallback fail to produce JSON', async () => {
    // First call: structured path returns non-JSON. Second call (fallback via
    // generateFromPrompt): also returns non-JSON. Both paths fail → throws.
    mockFetchFn.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              choices: [{ message: { content: 'not valid json' } }],
              usage: { prompt_tokens: 10, completion_tokens: 8 },
            })
          ),
      })
    );

    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    const schema = z.object({ name: z.string(), age: z.number() });
    await expect(
      provider.generateStructured({ messages: [{ role: 'user', content: 'Extract' }] }, schema, {
        model: 'gpt-4o',
      })
    ).rejects.toThrow(LLMProviderError);
    // Both paths were tried.
    expect(mockFetchFn.mock.calls.length).toBe(2);
  });

  it('falls back to plain-text JSON retry when structured path returns non-JSON content', async () => {
    // First call: structured returns preamble + no JSON.
    // Second call: plain generateFromPrompt returns JSON in a ```json fence.
    mockFetchFn
      .mockImplementationOnce(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                choices: [{ message: { content: "I'll think about it…" } }],
                usage: { prompt_tokens: 10, completion_tokens: 5 },
              })
            ),
        })
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                choices: [
                  {
                    message: {
                      content: 'Here is the answer:\n\n```json\n{"name":"Alice","age":30}\n```',
                    },
                  },
                ],
                usage: { prompt_tokens: 12, completion_tokens: 8 },
              })
            ),
        })
      );

    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    const schema = z.object({ name: z.string(), age: z.number() });
    const result = await provider.generateStructured(
      { messages: [{ role: 'user', content: 'Extract' }] },
      schema,
      { model: 'gpt-5.4' }
    );

    expect(result.data).toEqual({ name: 'Alice', age: 30 });
    expect(mockFetchFn).toHaveBeenCalledTimes(2);
    // Second call must not use response_format (it's the plain chat path).
    const secondBody = JSON.parse(mockFetchFn.mock.calls[1][1].body);
    expect(secondBody.response_format).toBeUndefined();
  });

  it('falls back to plain-text retry when structured path returns no content', async () => {
    mockFetchFn
      .mockImplementationOnce(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                choices: [{ message: { content: '' } }],
                usage: { prompt_tokens: 10, completion_tokens: 0 },
              })
            ),
        })
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                choices: [{ message: { content: '{"name":"Bob","age":25}' } }],
                usage: { prompt_tokens: 10, completion_tokens: 8 },
              })
            ),
        })
      );

    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    const schema = z.object({ name: z.string(), age: z.number() });
    const result = await provider.generateStructured(
      { messages: [{ role: 'user', content: 'Extract' }] },
      schema,
      { model: 'gpt-5.4' }
    );

    expect(result.data).toEqual({ name: 'Bob', age: 25 });
    expect(mockFetchFn).toHaveBeenCalledTimes(2);
  });

  it('falls back to validated plain-text JSON when OpenAI rejects the response schema', async () => {
    mockFetchFn
      .mockImplementationOnce(() =>
        Promise.resolve({
          ok: false,
          status: 400,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                error: { message: "Invalid schema for response_format 'extract_data'" },
              })
            ),
        })
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                choices: [{ message: { content: '{"name":"Alice","age":30}' } }],
                usage: { prompt_tokens: 12, completion_tokens: 8 },
              })
            ),
        })
      );

    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    const schema = z.object({ name: z.string(), age: z.number() });
    const result = await provider.generateStructured(
      { messages: [{ role: 'user', content: 'Extract' }] },
      schema,
      { model: 'gpt-5.4' }
    );

    expect(result.data).toEqual({ name: 'Alice', age: 30 });
    expect(mockFetchFn).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(mockFetchFn.mock.calls[1][1].body);
    expect(secondBody.response_format).toBeUndefined();
  });

  it('surfaces schema mismatch details after one schema-guided fallback', async () => {
    mockFetchFn.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              choices: [{ message: { content: '{"name":"Alice","age":"thirty"}' } }],
              usage: { prompt_tokens: 10, completion_tokens: 8 },
            })
          ),
      })
    );

    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    const schema = z.object({ name: z.string(), age: z.number() });

    await expect(
      provider.generateStructured({ messages: [{ role: 'user', content: 'Extract' }] }, schema, {
        model: 'gpt-5.4',
      })
    ).rejects.toMatchObject({
      code: 'SCHEMA_MISMATCH',
      details: expect.objectContaining({
        jsonText: '{"name":"Alice","age":"thirty"}',
      }),
    });

    expect(mockFetchFn).toHaveBeenCalledTimes(2);
    const fallbackBody = JSON.parse(mockFetchFn.mock.calls[1][1].body);
    expect(fallbackBody.response_format).toBeUndefined();
    expect(fallbackBody.messages[0]).toMatchObject({ role: 'system' });
    expect(fallbackBody.messages[0].content).toContain('Return JSON only.');
    expect(fallbackBody.messages[0].content).toContain('"age":{"type":"number"}');
  });

  it('lowers provider draft schema to an OpenAI-compatible strict subset', async () => {
    mockFetchFn.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content:
                      '{"schema":"t3x/provider-extraction-draft","version":1,"mode":"bootstrap","items":[],"warnings":[]}',
                  },
                },
              ],
              usage: { prompt_tokens: 20, completion_tokens: 15 },
            })
          ),
      })
    );

    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    await provider.generateStructured(
      { messages: [{ role: 'user', content: 'Extract' }] },
      ProviderExtractionDraftSchema,
      { model: 'gpt-5.4-mini' }
    );

    const body = JSON.parse(mockFetchFn.mock.calls[0][1].body);
    const schema = body.response_format.json_schema.schema;
    expect(schema.properties.schema).toMatchObject({
      type: 'string',
      enum: ['t3x/provider-extraction-draft'],
    });
    expect(JSON.stringify(schema)).not.toContain('"const"');
    expect(schema.additionalProperties).toBe(false);
  });

  it('gives proposal generation locators and operations a JSON Schema type', async () => {
    mockFetchFn.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      schema: 't3x.dev/proposal-generation-draft/v1',
                      version: 1,
                      posture: 'guided',
                      intent: {
                        mode: 'authored',
                        value: 'Prepare the launch PRD',
                        evidencePointers: [],
                      },
                      rationale: { mode: 'unspecified' },
                      changes: [
                        {
                          id: 'audience',
                          operations: [{ set: { path: 'product/audience', value: 'enterprise' } }],
                          claimedOrigin: 'inferred',
                          evidencePointers: [],
                          basisPointers: [],
                          assumptions: [],
                          reason: 'Summarize the conversation',
                          challenges: [],
                        },
                      ],
                      alternatives: [],
                      warnings: [],
                    }),
                  },
                },
              ],
              usage: { prompt_tokens: 20, completion_tokens: 15 },
            })
          ),
      })
    );

    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    await provider.generateStructured(
      { messages: [{ role: 'user', content: 'Generate' }] },
      ProposalGenerationDraftStructuredSchema,
      { model: 'gpt-5.4-mini' }
    );

    const body = JSON.parse(mockFetchFn.mock.calls[0][1].body);
    const schema = body.response_format.json_schema.schema;
    const attributedIntent = schema.properties.intent.anyOf[1];
    const locatorValue =
      attributedIntent.properties.evidencePointers.items.properties.locator.properties.value;
    const operation = schema.properties.changes.items.properties.operations.items;

    expect(locatorValue).toMatchObject({
      type: 'object',
      required: expect.arrayContaining(['quote', 'occurrence']),
      properties: {
        quote: { type: 'string' },
        occurrence: { type: 'integer' },
      },
    });
    expect(operation.anyOf).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'object',
          properties: expect.objectContaining({
            set: expect.objectContaining({ type: 'object' }),
          }),
        }),
      ])
    );
    expect(JSON.stringify(schema)).not.toMatch(/"properties":\{"value":\{\}\}/);
  });

  it('F14: surfaces OpenAI refusal with code=REFUSAL and refusalText in details', async () => {
    mockFetchFn.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              choices: [
                {
                  message: {
                    role: 'assistant',
                    refusal: 'I cannot assist with that request.',
                    content: null,
                  },
                },
              ],
              usage: { prompt_tokens: 12, completion_tokens: 0 },
            })
          ),
      })
    );

    const provider = new OpenAIProvider({ apiKey: 'test-key' });
    const schema = z.object({ name: z.string() });

    try {
      await provider.generateStructured(
        { messages: [{ role: 'user', content: 'refuse me' }] },
        schema,
        { model: 'gpt-5.4' }
      );
      throw new Error('expected refusal to be thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(LLMProviderError);
      const e = err as LLMProviderError;
      expect(e.code).toBe('REFUSAL');
      expect(e.message).toContain('Model refused to produce structured output');
      expect(e.details?.refusalText).toBe('I cannot assist with that request.');
    }

    // Refusals must NOT fall through to the plain-text retry path.
    expect(mockFetchFn).toHaveBeenCalledTimes(1);
  });
});
