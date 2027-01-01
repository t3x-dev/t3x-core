import type { LLMPrompt, LLMProvider } from '@t3x-dev/core';
import { normalizeYSchemaObject } from '@t3x-dev/yschema';
import { describe, expect, it, vi } from 'vitest';
import { createInferenceRuntime } from '../lib/inference';
import {
  GENERATION_MODEL_SPECIFICATION_VERSION,
  type GenerationModel,
  GenerationModelError,
} from '../lib/model-runtime-contract';
import { ProposalGenerationDraftError } from '../lib/proposal-generation';
import type { AssistantEvent } from '../lib/workspace-assistant/contracts';
import { runAssistantTurn } from '../lib/workspace-assistant/execution';
import { AssistantInputError } from '../lib/workspace-assistant/mistakes';

const usage = { inputTokens: 4, outputTokens: 2 };
const answer = { tool_calls: [], text: 'Nothing changed.', usage };
function invalidSchemaDefinition(): Error {
  try {
    normalizeYSchemaObject({ yschema: '0.1', name: 'Test', nodes: { scratchpad: { nodes: {} } } });
  } catch (failure) {
    if (failure instanceof Error) return failure;
    throw failure;
  }
  throw new Error('Expected native definition validation to reject nested nodes');
}
function fixture() {
  const runtime = createInferenceRuntime();
  const metered = vi.spyOn(runtime, 'execute');
  const events: AssistantEvent[] = [];
  return {
    metered,
    events,
    input: {
      model: 'test-model',
      reasoningEffort: 'high' as const,
      prompt: {
        system: 'test',
        messages: [{ role: 'user' as const, content: 'Explain current Draft' }],
      },
      inference: {
        runtime,
        runId: 'inference-parent',
        scope: { actor: { kind: 'user' as const, id: 'u' }, projectId: 'p' },
      },
      operationNamespace: 'business-operation-1',
      assertCurrent: vi.fn(async () => {}),
      emit: async (event: AssistantEvent) => {
        events.push(event);
      },
    },
  };
}
describe('metered Assistant loop', () => {
  it.each([
    ['repeated identity', 'readStructure', 'r1', /identity/],
  ] as const)('checks the whole read batch before dispatch for %s', async (_case, name, id, error) => {
    const { input, events } = fixture();
    const execute = vi.fn();
    const provider = {
      id: 'test',
      generateWithTools: vi.fn().mockResolvedValue({
        tool_calls: [
          { id: 'r1', name: 'readStructure', input: {} },
          { id, name, input: {} },
        ],
        usage,
      }),
    } as unknown as LLMProvider;
    await expect(
      runAssistantTurn({
        ...input,
        provider,
        capabilities: {
          readStructure: {
            definition: { name: 'readStructure', description: 'Read', input_schema: {} },
            execute,
          },
        },
      })
    ).rejects.toThrow(error);
    expect(execute).not.toHaveBeenCalled();
    expect(events.map((e) => e.type)).toEqual(['capabilities']);
  });
  it.each([
    ['missing', 'missing', false],
    ['constructor', 'constructor', false],
    ['newOperation', 'newOperation', true],
    ['readAction', 'requestProposal', true],
  ])('never runs an unknown or mismatched tool and lets the model choose again (%s)', async (name, definitionName, registered) => {
    const { input, events } = fixture();
    const execute = vi.fn();
    const generateWithTools = vi
      .fn()
      .mockResolvedValueOnce({ tool_calls: [{ id: 'call', name, input: {} }], usage })
      .mockResolvedValueOnce({ tool_calls: [], text: 'Answered without it.', usage });
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generateWithTools } as unknown as LLMProvider,
      capabilities: {
        readStructure: {
          definition: { name: 'readStructure', description: '', input_schema: {} },
          execute,
        },
        ...(registered
          ? {
              [name]: {
                definition: { name: definitionName, description: '', input_schema: {} },
                execute,
              },
            }
          : {}),
      },
    });
    expect(execute).not.toHaveBeenCalled();
    expect(events.some((event) => event.type === 'operation')).toBe(false);
    expect(JSON.stringify(generateWithTools.mock.calls[1]![0])).toContain('is not available');
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
  });

  it('answers with what it has after repeated mistakes instead of ending the reply', async () => {
    const { input, events } = fixture();
    let step = 0;
    const execute = vi.fn().mockRejectedValue(new AssistantInputError('Unknown path'));
    const generateWithTools = vi.fn(async () => ({
      tool_calls: [{ id: `r${++step}`, name: 'readStructure', input: {} }],
      usage,
    }));
    const generateFromPrompt = vi.fn(async (_prompt: LLMPrompt) => ({
      text: 'I could not find that value.',
      usage,
    }));
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generateWithTools, generateFromPrompt } as unknown as LLMProvider,
      capabilities: {
        readStructure: {
          definition: { name: 'readStructure', description: '', input_schema: {} },
          execute,
        },
      },
    });
    expect(execute).toHaveBeenCalledTimes(4);
    expect(generateFromPrompt).toHaveBeenCalledOnce();
    expect(generateFromPrompt.mock.calls[0]![0].system).toContain('last step');
    expect(JSON.stringify(generateFromPrompt.mock.calls[0]![0])).toContain('Unknown path');
    expect(events).toContainEqual({ type: 'text', content: 'I could not find that value.' });
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
  });

  it('keeps long reading inside one prompt and ends it with an answer', async () => {
    const { input, events } = fixture();
    let step = 0;
    const prompts: string[] = [];
    const generateWithTools = vi.fn(async (prompt: LLMPrompt) => {
      prompts.push(JSON.stringify(prompt));
      step += 1;
      return {
        tool_calls: [1, 2, 3].map((part) => ({
          id: `r${step}-${part}`,
          name: 'readStructure',
          input: {},
        })),
        usage,
      };
    });
    const generateFromPrompt = vi.fn(async (_prompt: LLMPrompt) => ({ text: 'Found.', usage }));
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generateWithTools, generateFromPrompt } as unknown as LLMProvider,
      capabilities: {
        readStructure: {
          definition: { name: 'readStructure', description: '', input_schema: {} },
          execute: vi.fn(async () => ({ step, text: 'x'.repeat(15_000) })),
        },
      },
    });
    expect(generateWithTools).toHaveBeenCalledTimes(7);
    const last = JSON.stringify(generateFromPrompt.mock.calls[0]![0]);
    expect(last.length).toBeLessThan(140_000);
    expect(last).toContain('Explain current Draft');
    expect(last).toContain('removed to make room');
    // The newest results stay.
    expect(last).toContain('step\\":7');
    expect(last).not.toContain('step\\":1,');
    expect(prompts[1]).not.toContain('removed to make room');
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
  });

  it.each([
    ['rejected draft', new ProposalGenerationDraftError('items/walk has no field "length"'), true],
    ['lost access', new Error('Access revoked'), false],
  ] as const)('retries one failed edit only when the edit itself was wrong (%s)', async (_case, failure, retried) => {
    const { input, events } = fixture();
    const execute = vi
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce({ kind: 'content', status: 'candidate', transitionId: 't:1' });
    const generateWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        tool_calls: [{ id: 'a', name: 'requestProposal', input: {} }],
        usage,
      })
      .mockResolvedValueOnce({
        tool_calls: [{ id: 'b', name: 'requestProposal', input: {} }],
        usage,
      });
    const run = runAssistantTurn({
      ...input,
      provider: {
        id: 'test',
        generateWithTools,
        generateFromPrompt: vi.fn(async () => ({ text: 'Proposed.', usage })),
      } as unknown as LLMProvider,
      capabilities: {
        requestProposal: {
          definition: { name: 'requestProposal', description: '', input_schema: {} },
          execute,
        },
      },
    });
    if (!retried) {
      await expect(run).rejects.toBe(failure);
      expect(execute).toHaveBeenCalledOnce();
      return;
    }
    await run;
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0]![1]).not.toBe(execute.mock.calls[1]![1]);
    expect(JSON.stringify(generateWithTools.mock.calls[1]![0])).toContain('has no field');
    expect(events).toContainEqual({ type: 'proposal_ready', transitionId: 't:1' });
  });

  it('shows a provider web search and saves the text that links its sources', async () => {
    const { input, events } = fixture();
    const generateWithTools = vi.fn(async (_prompt, _tools, options) => {
      await options.webSearch.onSearch({ id: 'ws', status: 'started' });
      await options.webSearch.onSearch({ id: 'ws', status: 'completed' });
      return {
        tool_calls: [],
        stop_reason: 'end_turn',
        text: 'It shipped ([example.com](https://example.com/)).',
        _rawAssistantContent: [{ type: 'text', text: 'It shipped.' }],
        usage,
      };
    });
    const turn = {
      ...input,
      provider: { id: 'test', generateWithTools } as unknown as LLMProvider,
      capabilities: {
        readStructure: {
          definition: { name: 'readStructure', description: 'Read', input_schema: {} },
          execute: vi.fn(),
        },
      },
    };
    await runAssistantTurn({ ...turn, webSearch: true });
    const operationId = expect.stringMatching(/^assistant:[a-f0-9]{64}$/);
    expect(events.slice(1)).toEqual([
      { type: 'operation', name: 'searchWeb', operationId, status: 'started' },
      { type: 'operation', name: 'searchWeb', operationId, status: 'completed' },
      { type: 'text', content: 'It shipped ([example.com](https://example.com/)).' },
      { type: 'done', reason: 'completed' },
    ]);
    generateWithTools.mockResolvedValue({ tool_calls: [], usage } as never);
    await runAssistantTurn(turn);
    expect(generateWithTools.mock.calls[1]?.[2]).not.toHaveProperty('webSearch');
  });

  it('cannot repeat a proposal after receiving an incomplete business outcome', async () => {
    const { input, events } = fixture();
    const execute = vi.fn().mockResolvedValue({ kind: 'content', status: 'candidate' });
    const generateWithTools = vi.fn().mockResolvedValue({
      tool_calls: [{ id: 'p', name: 'requestProposal', input: {} }],
      usage,
    });
    await expect(
      runAssistantTurn({
        ...input,
        provider: { id: 'test', generateWithTools } as unknown as LLMProvider,
        capabilities: {
          requestProposal: {
            definition: { name: 'requestProposal', description: 'Propose', input_schema: {} },
            execute,
          },
        },
      })
    ).rejects.toThrow('Invalid proposal result');
    expect(execute).toHaveBeenCalledOnce();
    expect(generateWithTools).toHaveBeenCalledOnce();
    expect(events.at(-1)).toMatchObject({ type: 'operation', status: 'started' });
  });

  it('does not dispatch a pending operation after cancellation', async () => {
    const { input, events } = fixture();
    const controller = new AbortController();
    const execute = vi.fn();
    const provider = {
      id: 'test',
      generateWithTools: vi.fn().mockResolvedValue({
        tool_calls: [{ id: 'p', name: 'requestProposal', input: {} }],
        usage,
      }),
    } as unknown as LLMProvider;
    await runAssistantTurn({
      ...input,
      provider,
      signal: controller.signal,
      capabilities: {
        requestProposal: {
          definition: { name: 'requestProposal', description: 'Propose', input_schema: {} },
          execute,
        },
      },
      emit: async (event) => {
        await input.emit(event);
        if (event.type === 'operation' && event.status === 'started') controller.abort();
      },
    });
    expect(execute).not.toHaveBeenCalled();
    expect(provider.generateWithTools).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ signal: controller.signal })
    );
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'cancelled' });
  });
  it('does not complete a direct provider stream on an unexpected EOF', async () => {
    const { input, events, metered } = fixture();
    const provider = {
      id: 'test',
      async *streamFromPrompt() {
        yield { type: 'text', text: 'partial' };
      },
    } as unknown as LLMProvider;
    await expect(runAssistantTurn({ ...input, provider, capabilities: {} })).rejects.toThrow(
      /stream ended before completion/
    );
    expect(events.map((e) => e.type)).toEqual(['capabilities', 'text']);
    expect(metered).toHaveBeenCalledOnce();
  });
  it('rejects display plus write in a single step before either operation starts', async () => {
    const { input, events } = fixture();
    const calls = ['presentWorkspace', 'requestProposal'].map((name) => ({
      id: name,
      name,
      input: {},
    }));
    const generateWithTools = vi
      .fn()
      .mockResolvedValueOnce({ tool_calls: calls, usage })
      .mockResolvedValueOnce(answer);
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generateWithTools } as unknown as LLMProvider,
      capabilities: Object.fromEntries(
        calls.map(({ name }) => [
          name,
          {
            definition: { name, description: name, input_schema: {} },
            execute: vi.fn(),
          },
        ])
      ),
    });
    expect(JSON.stringify(generateWithTools.mock.calls[1]![0])).toContain('invalid_tool_batch');
    expect(events.some((event) => event.type === 'operation')).toBe(false);
  });

  it('does not write before the assistant has seen the results of a history read', async () => {
    const { input, events } = fixture();
    const execute = vi.fn();
    const read = vi.fn(async () => ({ fields: [] }));
    const calls = [
      { id: 'history', name: 'readAction', input: {} },
      { id: 'edit', name: 'requestProposal', input: {} },
    ];
    const generateWithTools = vi
      .fn()
      .mockResolvedValueOnce({ tool_calls: calls, usage })
      .mockResolvedValueOnce({ tool_calls: [{ ...calls[0], id: 'retry' }], usage })
      .mockResolvedValueOnce({
        tool_calls: [],
        _rawAssistantContent: [{ type: 'text', text: 'No changes.' }],
        usage,
      });
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generateWithTools } as unknown as LLMProvider,
      capabilities: {
        requestProposal: {
          definition: { name: 'requestProposal', description: 'Edit', input_schema: {} },
          execute,
        },
        readAction: {
          definition: { name: 'readAction', description: 'History', input_schema: {} },
          execute: read,
        },
      },
    });
    expect(execute).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledOnce();
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
  });
  it.each([
    'requestProposal',
    'applyUserEdit',
  ])('blocks a second %s before either write and suppresses premature success text', async (name) => {
    const { input, events } = fixture();
    const write = vi.fn();
    const generateWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        tool_calls: [
          { id: 'first', name: 'requestProposal', input: {} },
          { id: 'other', name, input: {} },
        ],
        _rawAssistantContent: [{ type: 'text', text: 'Saved!' }],
        usage,
      })
      .mockResolvedValueOnce(answer);
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generateWithTools } as unknown as LLMProvider,
      capabilities: {
        requestProposal: {
          definition: { name: 'requestProposal', description: 'Edit', input_schema: {} },
          execute: write,
        },
        applyUserEdit: {
          definition: { name: 'applyUserEdit', description: 'Save', input_schema: {} },
          execute: write,
        },
      },
    });
    expect(write).not.toHaveBeenCalled();
    expect(events.map((event) => event.type)).toEqual(['capabilities', 'text', 'done']);
    expect(JSON.stringify(events)).not.toContain('Saved!');
  });

  it.each([
    ['nodePath', false],
    ['targetNodePath', true],
  ] as const)('returns a Draft path in Schema %s for one fresh tool choice before dispatch', async (field, repeated) => {
    const { input, events } = fixture();
    const card = vi.fn();
    const ask = vi.fn();
    const invalid = {
      name: 'showSchemaChangeCard',
      input: { [field]: 'content/trees/[key=doc]/children/[key=api]', definition: {} },
    };
    const question = { question: 'Which value should be kept?', options: ['30', '90'] };
    const generateWithTools = vi
      .fn()
      .mockResolvedValueOnce({ tool_calls: [{ ...invalid, id: 'first' }], usage })
      .mockResolvedValueOnce({
        tool_calls: [
          repeated
            ? { ...invalid, id: 'second' }
            : { name: 'askClarification', input: question, id: 'question' },
        ],
        usage,
      })
      .mockResolvedValueOnce(answer);
    const run = runAssistantTurn({
      ...input,
      provider: {
        id: 'test',
        generateWithTools,
        generateFromPrompt: vi.fn().mockResolvedValue({ text: 'Ready', usage }),
      } as unknown as LLMProvider,
      capabilities: {
        showSchemaChangeCard: {
          definition: { name: 'showSchemaChangeCard', description: '', input_schema: {} },
          execute: card,
        },
        askClarification: {
          definition: { name: 'askClarification', description: '', input_schema: {} },
          execute: ask,
        },
      },
    });
    await run;
    expect(events.at(-1)).toEqual({
      type: 'done',
      reason: repeated ? 'completed' : 'awaiting_answer',
    });
    expect(card).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledTimes(repeated ? 0 : 1);
    expect(generateWithTools).toHaveBeenCalledTimes(repeated ? 3 : 2);
    expect(JSON.stringify(generateWithTools.mock.calls[1]![0])).toContain('invalid_schema_target');
    expect(events.some((e) => e.type === 'operation' && e.name === 'showSchemaChangeCard')).toBe(
      false
    );
  });
  it('returns a mixed read/card batch to AI for one bounded correction without executing either call', async () => {
    const { input, events } = fixture();
    const read = vi.fn();
    const card = vi.fn().mockResolvedValue({ status: 'awaiting_confirmation' });
    const generateWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        tool_calls: [
          { id: 'read', name: 'readSchema', input: {} },
          { id: 'card', name: 'showSchemaChangeCard', input: {} },
        ],
        usage,
      })
      .mockResolvedValueOnce({
        tool_calls: [{ id: 'single-card', name: 'showSchemaChangeCard', input: {} }],
        usage,
      });
    await runAssistantTurn({
      ...input,
      provider: {
        id: 'test',
        generateWithTools,
        generateFromPrompt: vi.fn().mockResolvedValue({ text: '请在时间轴逐张确认。', usage }),
      } as unknown as LLMProvider,
      capabilities: {
        readSchema: {
          definition: { name: 'readSchema', description: '', input_schema: {} },
          execute: read,
        },
        showSchemaChangeCard: {
          definition: { name: 'showSchemaChangeCard', description: '', input_schema: {} },
          execute: card,
        },
      },
    });
    expect(read).not.toHaveBeenCalled();
    expect(card).toHaveBeenCalledOnce();
    expect(JSON.stringify(generateWithTools.mock.calls[1]![0])).toContain('invalid_tool_batch');
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'awaiting_confirmation' });
  });
  it.each([
    ['invalid definition', 4],
    ['permission failure', 1],
  ] as const)('bounds Schema card correction for %s', async (kind, attempts) => {
    const { input } = fixture();
    let step = 0;
    const failure =
      kind === 'invalid definition' ? invalidSchemaDefinition() : new Error('Permission failure');
    const execute = vi.fn().mockRejectedValue(failure);
    const generateWithTools = vi.fn(async () => ({
      tool_calls: [{ id: `card-${++step}`, name: 'showSchemaChangeCard', input: {} }],
      usage,
    }));
    const run = runAssistantTurn({
      ...input,
      provider: {
        id: 'test',
        generateWithTools,
        generateFromPrompt: vi.fn(async () => answer),
      } as unknown as LLMProvider,
      capabilities: {
        showSchemaChangeCard: {
          definition: { name: 'showSchemaChangeCard', description: 'settings', input_schema: {} },
          execute,
        },
      },
    });
    if (attempts > 1) await run;
    else await expect(run).rejects.toBe(failure);
    expect(execute).toHaveBeenCalledTimes(attempts);
    expect(generateWithTools).toHaveBeenCalledTimes(attempts);
  });
  it('returns one invalid Schema card definition to AI for correction instead of stopping the conversation', async () => {
    const { input, events } = fixture();
    const execute = vi
      .fn()
      .mockRejectedValueOnce(invalidSchemaDefinition())
      .mockResolvedValueOnce({
        status: 'awaiting_confirmation',
        settings: { settingsId: 'corrected' },
      });
    const generateWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        tool_calls: [{ id: 'bad', name: 'showSchemaChangeCard', input: {} }],
        usage,
      })
      .mockResolvedValueOnce({
        tool_calls: [{ id: 'corrected', name: 'showSchemaChangeCard', input: {} }],
        usage,
      });
    const generateFromPrompt = vi.fn(async () => ({ text: '请确认修正后的结构。', usage }));
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generateWithTools, generateFromPrompt } as unknown as LLMProvider,
      capabilities: {
        showSchemaChangeCard: {
          definition: { name: 'showSchemaChangeCard', description: 'settings', input_schema: {} },
          execute,
        },
      },
    });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(generateWithTools.mock.calls[1][0])).toContain('invalid_definition');
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'awaiting_confirmation' });
  });
  it('returns the settings tool result to a text-only AI continuation before awaiting confirmation', async () => {
    const { input, events } = fixture();
    const execute = vi.fn(async () => ({
      status: 'awaiting_confirmation',
      settings: { settingsId: 's' },
    }));
    const generateWithTools = vi.fn(async () => ({
      tool_calls: [{ id: 'settings', name: 'showSchemaChangeCard', input: {} }],
      stop_reason: 'tool_use',
      usage,
    }));
    const generateFromPrompt = vi.fn(async (_prompt: LLMPrompt) => ({
      text: '请确认上方的字段设置。',
      usage,
    }));
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generateWithTools, generateFromPrompt } as unknown as LLMProvider,
      capabilities: {
        showSchemaChangeCard: {
          definition: {
            name: 'showSchemaChangeCard',
            description: 'settings',
            input_schema: { type: 'object' },
          },
          execute,
        },
      },
    });
    expect(generateWithTools).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(generateFromPrompt).toHaveBeenCalledOnce();
    expect(JSON.stringify(generateFromPrompt.mock.calls[0][0])).toContain('tool_result');
    expect(JSON.stringify(generateFromPrompt.mock.calls[0][0])).toContain('awaiting_confirmation');
    expect(generateFromPrompt.mock.calls[0][0].system).toContain('one brief reply');
    expect(generateFromPrompt.mock.calls[0][0].system).toContain('parent Node');
    expect(events).toContainEqual({ type: 'text', content: '请确认上方的字段设置。' });
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'awaiting_confirmation' });
  });
  it('rejects a batch combining settings with a write before executing either tool', async () => {
    const { input } = fixture();
    const execute = vi.fn();
    const generateWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        tool_calls: [
          { id: 'write', name: 'requestProposal', input: {} },
          { id: 'settings', name: 'showSchemaChangeCard', input: {} },
        ],
        stop_reason: 'tool_use',
        usage,
      })
      .mockResolvedValueOnce(answer);
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generateWithTools } as unknown as LLMProvider,
      capabilities: {
        showSchemaChangeCard: {
          definition: { name: 'showSchemaChangeCard', description: 'settings', input_schema: {} },
          execute,
        },
        requestProposal: {
          definition: { name: 'requestProposal', description: 'proposal', input_schema: {} },
          execute,
        },
      },
    });
    expect(execute).not.toHaveBeenCalled();
  });
  it.each([
    true,
    false,
  ])('preserves managed image input or rejects an unsupported capability: %s', async (supportsImages) => {
    const { input, events } = fixture();
    const generate = vi.fn<GenerationModel['generate']>(async () => ({
      output: [{ type: 'text', text: 'Image understood.' }],
      evidence: { provider: 'gateway', model: 'image-model', usage, finishReason: 'stop' },
    }));
    const run = runAssistantTurn({
      ...input,
      generationModel: {
        specificationVersion: GENERATION_MODEL_SPECIFICATION_VERSION,
        provider: 'gateway',
        modelId: 'balanced',
        capabilities: supportsImages ? ['text', 'image_input'] : ['text'],
        generate,
      },
      prompt: {
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: { type: 'base64', media_type: 'image/png', data: 'image-bytes' },
              },
            ],
          },
        ],
      },
      capabilities: {},
    });
    if (supportsImages) {
      await run;
      expect(generate.mock.calls[0][0].request.messages[0].content).toEqual([
        { type: 'image', mediaType: 'image/png', data: 'image-bytes' },
      ]);
      expect(events).toContainEqual({ type: 'text', content: 'Image understood.' });
    } else {
      await expect(run).rejects.toThrow('generation_content_unsupported');
      expect(generate).not.toHaveBeenCalled();
    }
  });

  it('does not mark an interrupted managed stream as a completed response', async () => {
    const { input, events } = fixture();
    await expect(
      runAssistantTurn({
        ...input,
        generationModel: {
          specificationVersion: GENERATION_MODEL_SPECIFICATION_VERSION,
          provider: 'gateway',
          modelId: 'balanced',
          capabilities: ['text', 'streaming'],
          generate: vi.fn(),
          stream: async () => ({
            chunks: (async function* () {
              yield { type: 'text_delta' as const, delta: 'Partial' };
            })(),
            terminal: Promise.resolve({
              kind: 'failed',
              error: new GenerationModelError('upstream_interrupted', 'unknown'),
            }),
          }),
        },
        capabilities: {},
      })
    ).rejects.toThrow('upstream_interrupted');
    expect(events).toContainEqual({ type: 'text', content: 'Partial' });
    expect(events.some((event) => event.type === 'done')).toBe(false);
  });
  it('meters every continuation and binds operation identity independently from model call IDs', async () => {
    const { input, metered, events } = fixture();
    const execute = vi.fn(async (_input: unknown, _operationId: string) => ({ value: 25 }));
    const generateWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        tool_calls: [
          { id: 'model-invented', name: 'readStructure', input: { path: 'allocation' } },
        ],
        stop_reason: 'tool_use',
        usage,
      })
      .mockResolvedValueOnce({
        tool_calls: [],
        stop_reason: 'end_turn',
        usage,
        _rawAssistantContent: [{ type: 'text', text: 'Current value is 25' }],
      });
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generateWithTools } as unknown as LLMProvider,
      capabilities: {
        readStructure: {
          definition: {
            name: 'readStructure',
            description: 'read',
            input_schema: { type: 'object' },
          },
          execute,
        },
      },
    });
    expect(generateWithTools.mock.calls[0]?.[2]).toMatchObject({ reasoningEffort: 'high' });
    expect(metered).toHaveBeenCalledTimes(2);
    expect(input.assertCurrent).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0]?.[1]).toMatch(/^assistant:[a-f0-9]{64}$/);
    expect(events).toContainEqual({ type: 'text', content: 'Current value is 25' });
  });
  it('falls back to ordinary chat when the actual provider lacks tools', async () => {
    const { input, metered, events } = fixture();
    const tool = vi.fn();
    const generate = vi.fn(async () => ({ text: 'Use Generate to request a proposal.', usage }));
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generate } as unknown as LLMProvider,
      capabilities: {
        requestProposal: {
          definition: { name: 'requestProposal', description: 'proposal', input_schema: {} },
          execute: tool,
        },
      },
    });
    expect(tool).not.toHaveBeenCalled();
    expect(metered).toHaveBeenCalledTimes(1);
    expect(events[0]).toEqual({ type: 'capabilities', tools: false, proposal: false });
  });
  it('forwards provider text deltas instead of buffering the complete reply', async () => {
    const { input, metered, events } = fixture();
    const streamFromPrompt = vi.fn(async function* () {
      yield { type: 'text' as const, text: 'Current ' };
      yield { type: 'text' as const, text: 'value is 25' };
      yield { type: 'done' as const, usage };
    });
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', streamFromPrompt } as unknown as LLMProvider,
      capabilities: {},
    });
    expect(metered).toHaveBeenCalledOnce();
    expect(events).toContainEqual({ type: 'text', content: 'Current ' });
    expect(events).toContainEqual({ type: 'text', content: 'value is 25' });
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
  });
  it('marks live text as provisional until the response is known to need no tools', async () => {
    const { input, events } = fixture();
    const generateWithTools = vi
      .fn()
      .mockImplementationOnce(async (_prompt, _tools, { onText }) => {
        await onText('All done.');
        return {
          tool_calls: [{ id: 'r1', name: 'readStructure', input: {} }],
          _rawAssistantContent: [
            { type: 'text', text: 'All done.' },
            { type: 'tool_use', id: 'r1', name: 'readStructure', input: {} },
          ],
          usage,
        };
      })
      .mockImplementationOnce(async (_prompt, _tools, { onText }) => {
        await onText('Four ');
        await onText('replicas.');
        return {
          tool_calls: [],
          _rawAssistantContent: [{ type: 'text', text: 'Four replicas.' }],
          usage,
        };
      });
    await runAssistantTurn({
      ...input,
      provider: { id: 'test', generateWithTools } as unknown as LLMProvider,
      capabilities: {
        readStructure: {
          definition: { name: 'readStructure', description: 'Read', input_schema: {} },
          execute: vi.fn(async () => ({ replicas: 4 })),
        },
      },
    });
    expect(events.flatMap((event) => (event.type === 'text' ? [event] : []))).toEqual([
      { type: 'text', content: 'All done.', provisional: true },
      { type: 'text', content: 'Four ', provisional: true },
      { type: 'text', content: 'replicas.', provisional: true },
      { type: 'text', content: 'Four replicas.' },
    ]);
  });
  it('delivers a content candidate before a single short model reply', async () => {
    const { input, events, metered } = fixture();
    const result = { kind: 'content', status: 'candidate', transitionId: 'transition:1' };
    const execute = vi.fn(async () => result);
    const authorizeContinuation = vi.fn(async () => {});
    const generateWithTools = vi.fn().mockResolvedValueOnce({
      tool_calls: [
        {
          id: 'call_1',
          name: 'requestProposal',
          input: { instruction: 'change replicas from 4 to 10' },
        },
      ],
      stop_reason: 'tool_use',
      usage,
    });
    const generateFromPrompt = vi.fn();
    const streamFromPrompt = vi.fn(async function* () {
      expect(events.at(-1)).toEqual({ type: 'proposal_ready', transitionId: 'transition:1' });
      yield { type: 'text' as const, text: 'I proposed changing ' };
      yield { type: 'text' as const, text: 'the number of replicas to 10.' };
      yield { type: 'done' as const, usage };
    });
    await runAssistantTurn({
      ...input,
      maxSteps: 1,
      authorizeContinuation,
      prompt: {
        system: 'test',
        messages: [{ role: 'user', content: 'change replicas from 4 to 10' }],
      },
      provider: {
        id: 'test',
        generateWithTools,
        generateFromPrompt,
        streamFromPrompt,
      } as unknown as LLMProvider,
      capabilities: {
        requestProposal: {
          definition: { name: 'requestProposal', description: 'proposal', input_schema: {} },
          execute,
        },
      },
    });
    expect(generateFromPrompt).not.toHaveBeenCalled();
    expect(events.flatMap((event) => (event.type === 'text' ? [event] : []))).toEqual([
      { type: 'text', content: 'I proposed changing ' },
      { type: 'text', content: 'the number of replicas to 10.' },
    ]);
    expect(execute).toHaveBeenCalledWith(
      { instruction: 'change replicas from 4 to 10' },
      expect.stringMatching(/^assistant:[a-f0-9]{64}$/)
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'operation',
        name: 'requestProposal',
        status: 'completed',
        result,
      })
    );
    expect(generateWithTools).toHaveBeenCalledOnce();
    expect(streamFromPrompt).toHaveBeenCalledOnce();
    expect(streamFromPrompt).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ maxTokens: 512, reasoningEffort: 'low' }),
      undefined
    );
    expect(metered.mock.calls[1]?.[0]).toMatchObject({
      runId: 'inference-parent:proposal-reply',
      attemptIndex: 0,
    });
    expect(input.assertCurrent).toHaveBeenCalledOnce();
    expect(authorizeContinuation).toHaveBeenCalledOnce();
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
  });
  it('does not run requestProposal when the model answers without a tool call', async () => {
    const { input, events } = fixture();
    const execute = vi.fn();
    const generateWithTools = vi.fn(async () => ({
      tool_calls: [],
      stop_reason: 'end_turn' as const,
      usage,
      _rawAssistantContent: [{ type: 'text' as const, text: 'Which card should change?' }],
    }));
    await runAssistantTurn({
      ...input,
      prompt: { system: 'test', messages: [{ role: 'user', content: '生成一张新卡片' }] },
      provider: { id: 'test', generateWithTools } as unknown as LLMProvider,
      capabilities: {
        requestProposal: {
          definition: { name: 'requestProposal', description: 'proposal', input_schema: {} },
          execute,
        },
      },
    });
    expect(execute).not.toHaveBeenCalled();
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
  });
  it('rejects arbitrary code tools and stops before a stale continuation', async () => {
    const { input } = fixture();
    const provider = {
      id: 'test',
      generateWithTools: vi.fn(async () => ({
        tool_calls: [{ id: 'x', name: 'shell', input: { command: 'touch file' } }],
        stop_reason: 'tool_use' as const,
        usage,
      })),
    } as unknown as LLMProvider;
    const capabilities = {
      readStructure: {
        definition: { name: 'readStructure', description: 'read', input_schema: {} },
        execute: vi.fn(),
      },
    };
    // The same call identity comes back, which can never be matched to a result.
    await expect(runAssistantTurn({ ...input, provider, capabilities })).rejects.toThrow(
      'identity'
    );
    expect(capabilities.readStructure.execute).not.toHaveBeenCalled();
    input.assertCurrent.mockRejectedValueOnce(new Error('Revision changed'));
    const called = vi.mocked(provider.generateWithTools!).mock.calls.length;
    await expect(runAssistantTurn({ ...input, provider, capabilities })).rejects.toThrow(
      'Revision changed'
    );
    expect(vi.mocked(provider.generateWithTools!).mock.calls).toHaveLength(called);
  });
});

it('stops for one editable clarification and rejects a mixed question and write before either executes', async () => {
  const { input, events } = fixture();
  const question = { question: 'Which service?', options: ['API', 'Worker'] };
  const ask = { id: 'q', name: 'askClarification', input: question };
  const generateWithTools = vi
    .fn()
    .mockResolvedValueOnce({
      tool_calls: [ask],
      usage,
      _rawAssistantContent: [{ type: 'text', text: question.question }],
    })
    .mockResolvedValueOnce({
      tool_calls: [{ id: 'p', name: 'requestProposal', input: {} }, ask],
      usage,
    })
    .mockResolvedValueOnce(answer);
  const execute = vi.fn().mockResolvedValue({ status: 'awaiting_answer', question });
  const write = vi.fn();
  const args = {
    ...input,
    provider: { id: 'test', generateWithTools } as unknown as LLMProvider,
    capabilities: {
      askClarification: {
        definition: { name: 'askClarification', description: 'Question', input_schema: {} },
        execute,
      },
      requestProposal: {
        definition: { name: 'requestProposal', description: 'Edit', input_schema: {} },
        execute: write,
      },
    },
  };
  await runAssistantTurn(args);
  expect(events.filter((event) => event.type === 'text' || event.type === 'done')).toEqual([
    { type: 'text', content: question.question },
    { type: 'done', reason: 'awaiting_answer' },
  ]);
  await runAssistantTurn(args);
  expect(JSON.stringify(generateWithTools.mock.calls[2]![0])).toContain('invalid_tool_batch');
  expect(execute).toHaveBeenCalledOnce();
  expect(write).not.toHaveBeenCalled();
});
