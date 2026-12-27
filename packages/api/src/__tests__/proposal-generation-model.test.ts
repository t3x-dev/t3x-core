import { applyNativeYOps, LLMProviderError, NativeYOpSchema } from '@t3x-dev/core';
import type { YSchema } from '@t3x-dev/yschema';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  allowAllInferenceAdmissionPolicy,
  createInferenceRuntime,
  executeMeteredInference,
} from '../lib/inference';
import {
  GENERATION_MODEL_SPECIFICATION_VERSION,
  type GenerationModel,
} from '../lib/model-runtime-contract';
import type {
  ProposalGenerationMeter,
  ProposalGenerationModelInput,
} from '../lib/proposal-generation';
import { defaultProposalGenerationModel } from '../lib/proposal-generation-model';
import { semanticSchemaLayout } from '../lib/semantic-schema-layout';
import { createWorkspaceProposalModel } from '../lib/workspace-assistant/adapters/generation-model';

const { generateStructured, resolveProviderAndModel } = vi.hoisted(() => ({
  generateStructured: vi.fn(),
  resolveProviderAndModel: vi.fn(),
}));
vi.mock('../lib/provider-resolver', () => ({ resolveProviderAndModel }));

const brief: YSchema = {
  nodes: {
    product: {
      slots: { title: { type: 'string', minLength: 1 }, problem: { type: 'string', minLength: 1 } },
      requiredSlots: ['title', 'problem'],
    },
    requirements: {
      required: true,
      repeated: true,
      slots: {
        title: { type: 'string', minLength: 1 },
        acceptance: { type: 'string', minLength: 1 },
        priority: { type: 'string', enum: ['must', 'should', 'could'] },
      },
      requiredSlots: ['title', 'acceptance'],
    },
  },
};

const input = {
  prompt: 'Edit only the current Draft. Return the required schema.',
  profile: {},
  context: {},
  base: {},
  authoring: { current: {} },
  yschema: { value: brief },
  schemaLayout: semanticSchemaLayout(brief, 'prd'),
  sources: [],
  instruction: '生成一个新的卡片，天气为晴天',
} as unknown as ProposalGenerationModelInput;
const draft = {
  schema: 't3x.dev/proposal-generation-draft/v1',
  version: 1,
  posture: 'guided',
  intent: { mode: 'unspecified' },
  rationale: { mode: 'unspecified' },
  changes: [
    {
      id: 'weather',
      operations: [{ set: { path: 'weather', value: { title: '天气为晴天' } } }],
      claimedOrigin: 'inferred',
      evidencePointers: [],
      basisPointers: [],
      assumptions: [],
      reason: 'User requested a new card',
      challenges: [],
    },
  ],
  warnings: [],
};

describe('managed Workspace Proposal binding', () => {
  const evidence = {
    provider: 'hosted-gateway',
    model: 'actual-model',
    usage: { inputTokens: 12, outputTokens: 8 },
    finishReason: 'stop' as const,
    providerRequestId: 'structured-request',
    providerReportedCost: { amount: '0.002', currency: 'USD' },
  };
  function managed(generate: GenerationModel['generate']) {
    return createWorkspaceProposalModel({
      specificationVersion: GENERATION_MODEL_SPECIFICATION_VERSION,
      provider: 'managed',
      modelId: 'balanced',
      capabilities: ['text', 'structured_output'],
      generate,
    });
  }
  function invoke(generate: GenerationModel['generate'], generationInput = input) {
    const target = managed(generate);
    let generation = 0;
    const settle = vi.fn(allowAllInferenceAdmissionPolicy.settle);
    const runtime = createInferenceRuntime({
      admissionPolicy: { ...allowAllInferenceAdmissionPolicy, settle },
      createGenerationId: () => `managed-proposal-attempt-${++generation}`,
    });
    const meter: ProposalGenerationMeter = (attemptIndex, invoke) =>
      executeMeteredInference({
        runtime,
        input: {
          runId: 'proposal-run',
          attemptIndex,
          feature: 'transition.proposal-generation',
          requestedModel: 'balanced',
          scope: { actor: { kind: 'user', id: 'u' }, projectId: 'p' },
        },
        resolvedProvider: target.provider,
        resolvedModel: target.model,
        invoke,
      });
    return { result: target.generateMetered(generationInput, meter), settle };
  }
  it('uses the admitted identity and existing draft validation with actual upstream evidence', async () => {
    const generate = vi.fn<GenerationModel['generate']>(async () => ({
      output: [{ type: 'json', value: draft }],
      evidence,
    }));
    const result = await invoke(generate).result;
    expect(result.value).toEqual(draft);
    expect(generate).toHaveBeenCalledOnce();
    expect(generate.mock.calls[0][0]).toMatchObject({
      generationId: 'managed-proposal-attempt-1',
      runId: 'proposal-run',
      attemptIndex: 0,
      feature: 'transition.proposal-generation',
      request: {
        output: { type: 'json', name: 'ProposalGenerationDraft' },
        maxOutputTokens: 16000,
      },
    });
    expect(result.receipt).toMatchObject({
      resolvedProvider: evidence.provider,
      resolvedModel: evidence.model,
      providerRequestId: evidence.providerRequestId,
      providerReportedCost: evidence.providerReportedCost,
      usage: evidence.usage,
    });
  });
  it('repairs a milestone whose cited source supports its title but omits its sequence', async () => {
    const schema: YSchema = {
      nodes: {
        milestones: {
          repeated: true,
          slots: { title: { type: 'string' }, sequence: { type: 'integer' } },
          requiredSlots: ['title', 'sequence'],
        },
      },
    };
    const title = '完成试用访谈';
    const change = {
      ...draft.changes[0],
      id: 'add-milestone',
      claimedOrigin: 'source_backed',
      operations: [
        {
          append: {
            path: 'content/trees/[key=prd]/children/[key=milestones]/children',
            value: { key: 'interview', slots: { title, sequence: 1 }, children: [] },
          },
        },
      ],
      evidencePointers: [
        { sourceIndex: 0, locator: { scheme: 't3x.text-quote/v1', value: { quote: title } } },
      ],
    };
    const generationInput = {
      ...input,
      yschema: { ...input.yschema, value: schema },
      schemaLayout: semanticSchemaLayout(schema, 'prd'),
      instruction: '根据来源生成里程碑，按计划排序。',
      sources: [{ content: `里程碑：${title}。` }],
      authoring: {
        ...input.authoring!,
        current: {
          domain: 't3x.dev/semantic-content',
          version: 1,
          content: {
            trees: [
              { key: 'prd', slots: {}, children: [{ key: 'milestones', slots: {}, children: [] }] },
            ],
            relations: [],
          },
        },
      },
    } as ProposalGenerationModelInput;
    const corrected = {
      ...change,
      claimedOrigin: 'inferred',
      basisPointers: [{ kind: 'source', index: 0 }],
      assumptions: ['The sequence is a planning suggestion.'],
    };
    const generate = vi
      .fn<GenerationModel['generate']>()
      .mockResolvedValueOnce({
        output: [{ type: 'json', value: { ...draft, changes: [change] } }],
        evidence,
      })
      .mockResolvedValueOnce({
        output: [{ type: 'json', value: { ...draft, changes: [corrected] } }],
        evidence,
      });

    await expect(invoke(generate, generationInput).result).resolves.toMatchObject({
      value: { changes: [corrected] },
      attempt: { attemptIndex: 1 },
    });
    expect(generate).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(generate.mock.calls[1][0].request.messages)).toContain('add-milestone');
  });
  it.each([
    'invalid operations',
    'invalid JSON',
  ])('repairs %s in its own metered attempt', async (caseName) => {
    const invalid = structuredClone(draft);
    invalid.changes[0].operations = [
      { append: { path: 'missing/children', value: 'invalid' } },
    ] as never;
    const generate = vi
      .fn<GenerationModel['generate']>()
      .mockResolvedValueOnce({
        output: [
          caseName === 'invalid JSON'
            ? { type: 'text', text: '{"changes":[' }
            : { type: 'json', value: invalid },
        ],
        evidence,
      })
      .mockResolvedValueOnce({
        output: [{ type: 'text', text: JSON.stringify(draft) }],
        evidence: { ...evidence, providerRequestId: 'repair-request' },
      });
    const { result, settle } = invoke(generate);
    await expect(result).resolves.toMatchObject({
      value: draft,
      attempt: { generationId: 'managed-proposal-attempt-2', attemptIndex: 1 },
    });
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[1][0]).toMatchObject({
      generationId: 'managed-proposal-attempt-2',
      runId: 'proposal-run',
      attemptIndex: 1,
    });
    expect(JSON.stringify(generate.mock.calls[1][0].request.messages)).toContain(
      caseName === 'invalid JSON' ? 'Return valid JSON only' : 'changes.operations'
    );
    expect(settle.mock.calls.map(([call]) => call.terminal)).toMatchObject([
      { kind: 'receipt', receipt: { providerRequestId: 'structured-request' } },
      { kind: 'receipt', receipt: { providerRequestId: 'repair-request' } },
    ]);
  });
  it('adds the semantic envelope to a managed first proposal without another model call', async () => {
    const trees = [
      {
        key: 'prd',
        slots: {},
        children: [
          {
            key: 'requirements',
            slots: {},
            children: [
              {
                key: 'weather',
                slots: { title: '天气为晴天', acceptance: '显示天气' },
                children: [],
              },
            ],
          },
        ],
      },
    ];
    const generate = vi.fn<GenerationModel['generate']>(async () => ({
      output: [
        {
          type: 'json',
          value: {
            ...draft,
            changes: [
              {
                ...draft.changes[0],
                operations: [{ set: { path: 'content/trees', value: trees } }],
              },
            ],
          },
        },
      ],
      evidence,
    }));
    const result = await invoke(generate).result;
    const operations = NativeYOpSchema.array().parse(
      result.value.changes.flatMap((change) => change.operations)
    );
    expect(applyNativeYOps({}, operations)).toMatchObject({
      ok: true,
      doc: { domain: 't3x.dev/semantic-content', version: 1, content: { trees, relations: [] } },
    });
    expect(generate).toHaveBeenCalledOnce();
  });

  it('stops after one repair when the proposal is still invalid', async () => {
    const generate = vi.fn<GenerationModel['generate']>(async () => ({
      output: [{ type: 'json', value: {} }],
      evidence,
    }));
    await expect(invoke(generate).result).rejects.toThrow('Generated Proposal Draft is invalid');
    expect(generate).toHaveBeenCalledTimes(2);
  });
  it('does not retry a provider failure', async () => {
    const generate = vi.fn<GenerationModel['generate']>().mockRejectedValue(new Error('offline'));
    await expect(invoke(generate).result).rejects.toThrow('offline');
    expect(generate).toHaveBeenCalledOnce();
  });
});

async function model(signal?: AbortSignal) {
  return defaultProposalGenerationModel({
    db: {},
    projectId: 'test',
    request: {},
    signal,
  } as Parameters<typeof defaultProposalGenerationModel>[0]);
}

describe('Proposal generation targeted repair', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resolveProviderAndModel.mockResolvedValue({
      ok: true,
      providerId: 'test',
      model: 'test-model',
      provider: { generateStructured },
    });
  });

  it('passes cancellation to structured generation and does not reask after stop', async () => {
    const controller = new AbortController();
    generateStructured.mockImplementationOnce(async (_prompt, _schema, options) => {
      expect(options.signal).toBe(controller.signal);
      controller.abort();
      throw new LLMProviderError('openai', undefined, 'Invalid draft', 'SCHEMA_MISMATCH');
    });
    await expect((await model(controller.signal)).generate(input)).rejects.toThrow();
    expect(generateStructured).toHaveBeenCalledOnce();
    expect(controller.signal.aborted).toBe(true);
  });

  it('reasks when new-card operations address a missing parent in an empty Draft', async () => {
    const invalid = structuredClone(draft);
    invalid.changes[0].operations = [
      { append: { path: 'requirements/children', value: { title: '天气为晴天' } } },
    ] as never;
    generateStructured
      .mockResolvedValueOnce({ data: invalid })
      .mockResolvedValueOnce({ data: draft });
    expect((await (await model()).generate(input)).draft).toEqual(draft);
    expect(generateStructured).toHaveBeenCalledTimes(2);
    expect(generateStructured.mock.calls[1][0].messages[2].content).toContain('changes.operations');
  });

  it.each([
    'SCHEMA_MISMATCH',
    'JSON_PARSE',
  ])('repairs %s using existing feedback and prior output', async (code) => {
    generateStructured
      .mockRejectedValueOnce(
        new LLMProviderError('openai', undefined, 'Invalid draft', code, {
          jsonText: '{"changes":[]}',
          issues: [{ path: ['changes'], message: 'Must contain at least one change' }],
        })
      )
      .mockResolvedValueOnce({ data: draft, usage: { inputTokens: 12, outputTokens: 8 } });
    const result = await (await model()).generate(input);
    expect(result.draft).toEqual(draft);
    expect(generateStructured).toHaveBeenCalledTimes(2);
    const [firstPrompt, schema, options] = generateStructured.mock.calls[0];
    const [retryPrompt, retrySchema, retryOptions] = generateStructured.mock.calls[1];
    expect(retryPrompt.system).toBe(firstPrompt.system);
    expect(retryPrompt.messages[0]).toEqual(firstPrompt.messages[0]);
    expect(retryPrompt.messages[1]).toEqual({ role: 'assistant', content: '{"changes":[]}' });
    expect(retryPrompt.messages[2].content).toContain('ProposalGenerationDraft');
    expect(retryPrompt.messages[2].content).toContain(
      code === 'SCHEMA_MISMATCH'
        ? 'changes: Must contain at least one change'
        : 'Return valid JSON only'
    );
    expect(retrySchema).toBe(schema);
    expect(retryOptions).toEqual(options);
  });

  it('stops after two failed attempts without returning an invalid candidate', async () => {
    const error = new LLMProviderError('openai', undefined, 'Invalid draft', 'SCHEMA_MISMATCH');
    generateStructured.mockRejectedValue(error);
    await expect((await model()).generate(input)).rejects.toBe(error);
    expect(generateStructured).toHaveBeenCalledTimes(2);
  });

  it.each(['REFUSAL', 'NETWORK_ERROR'])('does not format-retry %s', async (code) => {
    const error = new LLMProviderError('openai', undefined, 'Failed', code);
    generateStructured.mockRejectedValue(error);
    await expect((await model()).generate(input)).rejects.toBe(error);
    expect(generateStructured).toHaveBeenCalledTimes(1);
  });

  it('does not retry a valid first response', async () => {
    generateStructured.mockResolvedValue({ data: draft });
    expect((await (await model()).generate(input)).draft).toEqual(draft);
    expect(generateStructured).toHaveBeenCalledTimes(1);
  });

  it('decodes structured OpenAI values before replaying native operations', async () => {
    resolveProviderAndModel.mockResolvedValueOnce({
      ok: true,
      providerId: 'openai',
      model: 'gpt-5.4-mini',
      provider: { generateStructured },
    });
    const card = {
      key: 'weather',
      slots: { title: '天气为晴天', acceptance: '展示当前天气', priority: 'should' },
      children: [],
    };
    const path = 'content/trees/[key=prd]/children/[key=requirements]/children';
    const requested = {
      ...input,
      authoring: {
        current: {
          domain: 't3x.dev/semantic-content',
          version: 1,
          content: {
            trees: [
              {
                key: 'prd',
                slots: {},
                children: [{ key: 'requirements', slots: {}, children: [] }],
              },
            ],
            relations: [],
          },
        },
      },
    };
    generateStructured.mockImplementationOnce(async (_prompt, schema) => ({
      data: schema.parse({
        ...draft,
        alternatives: [],
        changes: [
          {
            ...draft.changes[0],
            operations: [{ append: { path, value: { valueJson: JSON.stringify(card) } } }],
          },
        ],
      }),
    }));

    const generated = await (await model()).generate(requested);
    expect(generated.draft).toMatchObject({
      changes: [{ operations: [{ append: { path, value: card } }] }],
    });
    expect(generateStructured).toHaveBeenCalledOnce();
  });

  it('accepts first-card bootstrap operations against an empty Draft', async () => {
    const bootstrap = {
      ...draft,
      changes: [
        {
          ...draft.changes[0],
          operations: [
            { set: { path: 'domain', value: 't3x.dev/semantic-content' } },
            { set: { path: 'version', value: 1 } },
            {
              set: {
                path: 'content',
                value: {
                  trees: [
                    {
                      key: 'prd',
                      slots: {},
                      children: [
                        {
                          key: 'requirements',
                          slots: {},
                          children: [
                            { key: 'weather', slots: { title: '天气为晴天' }, children: [] },
                          ],
                        },
                      ],
                    },
                  ],
                  relations: [],
                },
              },
            },
          ],
        },
      ],
    };
    generateStructured.mockResolvedValue({ data: bootstrap });
    expect((await (await model()).generate(input)).draft).toEqual(bootstrap);
    expect(generateStructured).toHaveBeenCalledTimes(1);
  });

  it('completes a new collection item with the explicitly requested title and content', async () => {
    const requested = {
      ...input,
      instruction: '新建1个卡片标题为气温 内容为低于30度',
      authoring: {
        current: {
          domain: 't3x.dev/semantic-content',
          version: 1,
          content: {
            trees: [
              {
                key: 'prd',
                slots: {},
                children: [{ key: 'requirements', slots: {}, children: [] }],
              },
            ],
            relations: [],
          },
        },
      },
    };
    const path = 'content/trees/[key=prd]/children/[key=requirements]/children';
    const titleOnly = {
      ...draft,
      changes: [
        {
          ...draft.changes[0],
          operations: [
            {
              append: {
                path,
                value: { key: 'temperature', slots: { title: '气温' }, children: [] },
              },
            },
          ],
        },
      ],
    };
    const complete = {
      ...draft,
      changes: [
        {
          ...draft.changes[0],
          operations: [
            {
              append: {
                path,
                value: {
                  key: 'temperature',
                  slots: { title: '气温', acceptance: '低于30度' },
                  children: [],
                },
              },
            },
          ],
        },
      ],
    };
    generateStructured.mockResolvedValueOnce({ data: titleOnly });
    expect((await (await model()).generate(requested)).draft).toEqual(complete);
    expect(generateStructured).toHaveBeenCalledTimes(1);
  });

  it('rejects a card if a retry still omits the requested content', async () => {
    const requested = { ...input, instruction: '新建1个卡片标题为气温 内容为低于30度' };
    generateStructured.mockResolvedValue({ data: draft });
    await expect((await model()).generate(requested)).rejects.toThrow(
      'Generated card omitted explicitly requested content'
    );
    expect(generateStructured).toHaveBeenCalledTimes(2);
  });

  it('still accepts in-place edits against an existing Draft', async () => {
    const edit = {
      ...draft,
      changes: [
        {
          ...draft.changes[0],
          operations: [{ set: { path: 'weather/title', value: '天气为晴天' } }],
        },
      ],
    };
    generateStructured.mockResolvedValue({ data: edit });
    const existing = {
      ...input,
      authoring: {
        ...input.authoring!,
        current: { weather: { title: '天气为阴天' }, sibling: 'unchanged' },
      },
    };
    expect((await (await model()).generate(existing)).draft).toEqual(edit);
    expect(existing.authoring.current.sibling).toBe('unchanged');
    expect(generateStructured).toHaveBeenCalledTimes(1);
  });

  describe('a guided edit inside an existing list', () => {
    const containers = 'workload/containers';
    const current = {
      workload: { containers: [{ name: 'web', image: 'nginx:1.27', ports: [80] }] },
    };
    const existing = {
      ...input,
      profile: { id: 'guided' },
      instruction: 'Use image nginx:1.28 for web.',
      sources: [{ content: 'Use image nginx:1.28 for web.' }],
      authoring: { ...input.authoring!, current },
    } as unknown as ProposalGenerationModelInput;
    const change = (operation: object, extra = {}) => ({
      ...draft,
      changes: [{ ...draft.changes[0], operations: [operation], ...extra }],
    });
    const wholeList = change({
      set: { path: containers, value: [{ name: 'web', image: 'nginx:1.28', ports: [80] }] },
    });

    it('asks once for the exact field when the whole list was replaced', async () => {
      const exact = change(
        { set: { path: `${containers}/[name=web]/image`, value: 'nginx:1.28' } },
        {
          claimedOrigin: 'source_backed',
          evidencePointers: [
            {
              sourceIndex: 0,
              locator: { scheme: 't3x.text-quote/v1', value: { quote: 'image nginx:1.28' } },
            },
          ],
        }
      );
      generateStructured
        .mockResolvedValueOnce({ data: wholeList })
        .mockResolvedValueOnce({ data: exact });
      const result = await (await model()).generate(existing);
      expect(result.draft.changes).toEqual(exact.changes);
      expect(generateStructured).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(generateStructured.mock.calls[1][0])).toContain(
        'Address only the fields that change'
      );
    });

    it('leaves a repeated whole-list replacement inferred for review to block', async () => {
      generateStructured.mockResolvedValue({ data: wholeList });
      const result = await (await model()).generate(existing);
      expect(result.draft.changes).toEqual(wholeList.changes);
      expect(generateStructured).toHaveBeenCalledTimes(2);
    });

    it('does not ask again for an exact inferred edit', async () => {
      const exact = change({
        set: { path: `${containers}/[name=web]/image`, value: 'nginx:stable' },
      });
      generateStructured.mockResolvedValue({ data: exact });
      await (await model()).generate(existing);
      expect(generateStructured).toHaveBeenCalledTimes(1);
    });
  });

  it('fills requested card content into whichever free-text slot the bound schema defines', async () => {
    const backlog: YSchema = {
      nodes: {
        tasks: {
          repeated: true,
          slots: {
            name: { type: 'string', minLength: 1 },
            status: { type: 'string', enum: ['open', 'done'] },
            notes: { type: 'array' },
          },
          requiredSlots: ['name', 'notes'],
        },
      },
    };
    const path = 'content/trees/[key=board]/children/[key=tasks]/children';
    const requested = {
      ...input,
      instruction: '新建1个卡片标题为气温 内容为低于30度',
      yschema: { value: backlog },
      schemaLayout: semanticSchemaLayout(backlog, 'board'),
      authoring: {
        current: {
          domain: 't3x.dev/semantic-content',
          version: 1,
          content: {
            trees: [
              {
                key: 'board',
                slots: {},
                children: [{ key: 'tasks', slots: {}, children: [] }],
              },
            ],
            relations: [],
          },
        },
      },
    };
    const append = (slots: Record<string, unknown>) => ({
      ...draft,
      changes: [
        {
          ...draft.changes[0],
          operations: [{ append: { path, value: { key: 'temperature', slots, children: [] } } }],
        },
      ],
    });
    generateStructured.mockResolvedValueOnce({ data: append({ name: '气温', status: 'open' }) });
    expect((await (await model()).generate(requested)).draft).toEqual(
      append({ name: '气温', status: 'open', notes: ['低于30度'] })
    );
    expect(generateStructured).toHaveBeenCalledTimes(1);
  });

  describe('schema layout check', () => {
    const root = (children: unknown[], extraTrees: unknown[] = []) => ({
      domain: 't3x.dev/semantic-content',
      version: 1,
      content: {
        trees: [{ key: 'prd', slots: {}, children }, ...extraTrees],
        relations: [],
      },
    });
    const requirements = { key: 'requirements', slots: {}, children: [] };
    const item = { key: 'export', slots: { title: 'Export', acceptance: 'Works' }, children: [] };
    const withOps = (operations: unknown[]) => ({
      ...draft,
      changes: [{ ...draft.changes[0], operations }],
    });
    const correct = withOps([
      {
        append: {
          path: 'content/trees/[key=prd]/children/[key=requirements]/children',
          value: item,
        },
      },
    ]);

    it('keeps sibling cards from a single batch when one append has an invalid destination', async () => {
      const rootPath = 'content/trees/[key=prd]';
      const collection = `${rootPath}/children/[key=requirements]/children`;
      const append = (path: string, key: string) => ({
        append: { path, value: { ...item, key } },
      });
      const setup = [
        { set: { path: 'content', value: root([requirements]).content } },
        { set: { path: 'domain', value: 't3x.dev/semantic-content' } },
        { set: { path: 'version', value: 1 } },
      ];
      const first = append(collection, 'first');
      const last = append(collection, 'last');
      generateStructured.mockResolvedValue({
        data: withOps([
          ...setup,
          first,
          append(`${rootPath}/children/[key=missing]/children`, 'bad'),
          last,
        ]),
      });

      const generated = (await (await model()).generate(input)).draft as typeof draft;

      expect(generated.changes[0]?.operations).toEqual([...setup, first, last]);
      expect(generated.warnings).toEqual([
        expect.stringMatching(/Skipped weather operation 5.*missing/u),
      ]);
      expect(generateStructured).toHaveBeenCalledOnce();
    });

    it('drops a creation and its failed follow-up while keeping an independent card', async () => {
      const path = 'content/trees/[key=prd]/children/[key=requirements]/children';
      const create = { append: { path, value: item } };
      const setInvalidSlot = { set: { path: `${path}/[key=export]/slots/acceptance`, value: 42 } };
      const independent = { append: { path, value: { ...item, key: 'independent' } } };
      generateStructured.mockResolvedValue({
        data: {
          ...draft,
          changes: [
            { ...draft.changes[0], id: 'create', operations: [create] },
            { ...draft.changes[0], id: 'follow-up', operations: [setInvalidSlot] },
            { ...draft.changes[0], id: 'independent', operations: [independent] },
          ],
        },
      });

      const generated = (
        await (
          await model()
        ).generate({
          ...input,
          authoring: { current: root([requirements]) },
        } as never)
      ).draft as typeof draft;

      expect(generated.changes).toMatchObject([{ id: 'independent', operations: [independent] }]);
      expect(generated.warnings).toEqual([
        expect.stringContaining('Skipped follow-up:'),
        expect.stringContaining('Skipped create:'),
      ]);
      expect(generateStructured).toHaveBeenCalledOnce();
    });

    it.each([
      ['a top-level tree beside the root', 'content/trees', 'UNEXPECTED_ROOT_TREE'],
      ['an item beside its collection', 'content/trees/[key=prd]/children', 'UNEXPECTED_NODE'],
    ])('reasks when the model places %s', async (_label, parent, code) => {
      const misplaced = withOps([{ append: { path: parent, value: item } }]);
      generateStructured
        .mockResolvedValueOnce({ data: misplaced })
        .mockResolvedValueOnce({ data: correct });
      const result = await (await model()).generate({
        ...input,
        authoring: { current: root([requirements]) },
      } as never);
      expect(result.draft).toEqual(correct);
      expect(generateStructured).toHaveBeenCalledTimes(2);
      expect(generateStructured.mock.calls[1][0].messages[2].content).toContain(code);
    });

    it('reasks on a slot value that violates the schema type', async () => {
      const wrongType = withOps([
        {
          append: {
            path: 'content/trees/[key=prd]/children/[key=requirements]/children',
            value: { ...item, slots: { title: 'Export', acceptance: ['Works'] } },
          },
        },
      ]);
      generateStructured
        .mockResolvedValueOnce({ data: wrongType })
        .mockResolvedValueOnce({ data: correct });
      await (await model()).generate({
        ...input,
        authoring: { current: root([requirements]) },
      } as never);
      expect(generateStructured.mock.calls[1][0].messages[2].content).toContain('INVALID_TYPE');
    });

    it('does not blame the model for misplaced content already in the Draft', async () => {
      generateStructured.mockResolvedValue({ data: correct });
      const result = await (await model()).generate({
        ...input,
        authoring: { current: root([requirements], [{ key: 'stray', slots: {}, children: [] }]) },
      } as never);
      expect(result.draft).toEqual(correct);
      expect(generateStructured).toHaveBeenCalledTimes(1);
    });

    it('accepts a partial Draft with readiness gaps', async () => {
      const partial = withOps([
        {
          append: {
            path: 'content/trees/[key=prd]/children/[key=requirements]/children',
            value: { key: 'export', slots: { title: 'Export' }, children: [] },
          },
        },
      ]);
      generateStructured.mockResolvedValue({ data: partial });
      await (await model()).generate({
        ...input,
        authoring: { current: root([requirements]) },
      } as never);
      expect(generateStructured).toHaveBeenCalledTimes(1);
    });
  });
});
