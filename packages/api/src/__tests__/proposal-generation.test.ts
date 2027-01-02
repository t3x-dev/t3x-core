import { parseAcceptancePolicy, parseProposalGenerationPreparation } from '@t3x-dev/core';
import {
  type AnyDB,
  bindTransitionPolicy,
  createMaterial,
  ensureMainBranch,
  findWorkspaceDraft,
  getLatestTransitionReviewSnapshot,
  getTransitionRefHead,
  insertConversation,
  insertProject,
  insertTurn,
  resolveTransitionProposalGraph,
  saveWorkspaceSchemaPreparation,
  TransitionRequestConflictError,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createInferenceRuntime } from '../lib/inference';
import {
  generateTransitionProposal,
  PROPOSAL_GENERATOR_ACTOR,
  ProposalGenerationContextError,
  ProposalGenerationDraftError,
  type ProposalGenerationModel,
  ProposalGenerationNoChangeError,
  resolveProposalGenerationSources,
} from '../lib/proposal-generation';
import { createProposalGenerationModel } from '../lib/proposal-generation-model';
import { createProposalGenerationPostureProvider } from '../lib/proposal-generation-posture-provider';
import { verifyTransition } from '../lib/transition-control-plane';
import { commitTransition, decideTransition } from '../lib/transition-control-plane/lifecycle';
import { materializeTransitionProposal } from '../lib/transition-control-plane/materialize';
import {
  buildAuthoringPreparation,
  initializeWorkspaceAuthoring,
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
} from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import {
  previewWorkspaceGeneration,
  publishWorkspaceGeneration,
  readGenerationReceipt,
} from '../lib/workspace-generation-publication';
import {
  decideWorkspaceReconciliation,
  prepareWorkspaceReconciliation,
} from '../lib/workspace-reconciliation';
import {
  decideWorkspaceTransition,
  WorkspaceTransitionReviewStaleError,
} from '../lib/workspace-transition';
import { setupTestDB, testData } from './setup';

let db: AnyDB;
let cleanup: () => Promise<void>;

function policy() {
  return parseAcceptancePolicy({
    schema: 't3x.dev/acceptance-policy/v1',
    version: 1,
    authorization: {
      decide: { actors: { mode: 'any' } },
      override: { actors: { mode: 'any' } },
      allowSelfApproval: true,
    },
    claims: {
      intent: {
        allowedModes: ['stated'],
        minimumEvidence: 1,
        humanConfirmation: 'not_required',
      },
      rationale: {
        allowedModes: ['authored'],
        minimumEvidence: 0,
        humanConfirmation: 'not_required',
      },
    },
    checks: {
      replay: {
        issuers: { mode: 'any' },
        tools: { mode: 'any' },
        environments: { mode: 'any' },
      },
      validation: {
        requirement: 'optional',
        issuers: { mode: 'any' },
        tools: { mode: 'any' },
        environments: { mode: 'any' },
        profiles: { mode: 'any' },
        schemas: { mode: 'any' },
        contexts: { mode: 'any' },
      },
      humanConfirmation: { issuers: { mode: 'any' } },
    },
    override: {
      allowClaimFailures: false,
      allowFailedValidation: false,
      allowMissingHumanConfirmation: false,
      allowMissingValidation: false,
    },
  });
}

async function fixture(name: string, sourceText = 'The launch audience is enterprise operators.') {
  const project = await insertProject(db, testData.project({ name }));
  await ensureMainBranch(db, project.projectId);
  const workspaceId = `ws_${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '_')}`;
  const material = await createMaterial(db, {
    project_id: project.projectId,
    source_type: 'document',
    title: 'launch-notes.txt',
    content_text: sourceText,
    content_hash: `test:${name}`,
  });
  const workspace = await upsertWorkspaceDraft(db, {
    project_id: project.projectId,
    workspace_id: workspaceId,
    title: name,
    target_branch: 'main',
    workspace_state: {
      id: workspaceId,
      projectId: project.projectId,
      title: name,
      targetBranch: 'main',
      schemaBindings: [{ canonicalName: 't3x/prd', version: 'v2', mode: 'pinned' }],
      sourceBundle: [
        {
          id: `material:${material.id}`,
          type: 'document',
          materialId: material.id,
          contentHash: material.content_hash,
        },
      ],
    },
  });
  await bindTransitionPolicy(db, {
    projectId: project.projectId,
    refName: 'main',
    uri: `t3x://policies/${project.projectId}/generation`,
    policy: policy(),
    actor: { kind: 'human', id: 'user:policy-admin' },
  });
  return { projectId: project.projectId, workspaceId, workspace, material, sourceText };
}

function draft(
  quote = 'launch audience is enterprise operators',
  posture: 'source_only' | 'guided' | 'recommend' = 'guided',
  value = 'enterprise operators'
) {
  const pointer = {
    sourceIndex: 0,
    locator: { scheme: 't3x.text-quote/v1', value: { quote } },
  };
  return {
    schema: 't3x.dev/proposal-generation-draft/v1',
    version: 1,
    posture,
    intent: { mode: 'stated', value: 'Target enterprise operators', evidencePointers: [pointer] },
    rationale: {
      mode: 'authored',
      value: 'Turn the source claim into structured state',
      evidencePointers: [],
    },
    changes: [
      {
        id: 'audience',
        operations: [{ add: { audience: value }, in: '', name: 'prd' }],
        claimedOrigin: 'source_backed',
        evidencePointers: [pointer],
        basisPointers: [],
        assumptions: [],
        reason: 'The source states the audience explicitly',
        challenges: [],
      },
    ],
    warnings: [],
  } as const;
}

function model(
  generate = vi.fn(async () => ({ draft: draft(), usage: { inputTokens: 11, outputTokens: 7 } }))
): ProposalGenerationModel {
  return { provider: 'test', model: 'test-model', generate };
}

let generationSequence = 0;
const inferenceRuntime = createInferenceRuntime({
  createGenerationId: () => `gen_proposal_${++generationSequence}`,
});

function inference(projectId: string) {
  return {
    runtime: inferenceRuntime,
    runId: `test:proposal-generation:${projectId}`,
    scope: {
      actor: { kind: 'user' as const, id: 'user:test' },
      projectId,
      projectVisibility: 'unknown' as const,
    },
  };
}

function databaseFacade(target: AnyDB): AnyDB {
  return new Proxy(target as unknown as object, {
    get(object, property, receiver) {
      const value = Reflect.get(object, property, receiver);
      return typeof value === 'function' ? value.bind(object) : value;
    },
  }) as AnyDB;
}

beforeAll(async () => {
  const setup = await setupTestDB();
  db = setup.db;
  cleanup = setup.cleanup;
});

afterAll(async () => cleanup());

describe('governed Proposal generation', () => {
  it('single-flights generation, atomically binds the Manifest, and reuses durable retries', async () => {
    const data = await fixture('Generation identity');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const generate = vi.fn(async () => {
      await gate;
      return { draft: draft(), usage: { inputTokens: 11, outputTokens: 7 } };
    });
    const selected = model(generate);
    const requester = { kind: 'human' as const, id: 'user:requester' };
    const common = {
      db,
      projectId: data.projectId,
      requestId: 'generation:identity',
      requester,
      request: {
        workspaceId: data.workspaceId,
        posture: 'guided' as const,
        instruction: 'Structure the launch audience.',
        sourceMaterialIds: [data.material.id],
        expectedRevision: data.workspace.revision,
      },
      resolveModel: async () => selected,
      inference: inference(data.projectId),
      now: () => new Date('2026-08-13T01:00:00.000Z'),
    };

    const first = generateTransitionProposal(common);
    const concurrent = generateTransitionProposal(common);
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    release();
    const [left, right] = await Promise.all([first, concurrent]);

    expect(left.view.transitionId).toBe(right.view.transitionId);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0]?.[0].prompt).toContain(
      'create one change group per\nindependently stated item'
    );
    expect(generate.mock.calls[0]?.[0].prompt).toContain(
      'A standalone item must\nbecome its own collection item'
    );
    expect(generate.mock.calls[0]?.[0].prompt).toContain(
      '"/content/trees" holds exactly that one tree and nothing else'
    );
    expect(generate.mock.calls[0]?.[0].prompt).toContain(
      'places in the semantic tree MUST start with "/content/trees/"'
    );
    expect(generate.mock.calls[0]?.[0].prompt).toContain(
      'create each new collection item with one add into the "children" list'
    );
    expect(generate.mock.calls[0]?.[0].prompt).not.toMatch(/\[key=prd\]/);
    const schemaLayout = generate.mock.calls[0]?.[0].schemaLayout;
    expect(schemaLayout?.rootPath).toBe(`content/trees/[key=${schemaLayout?.rootKey}]`);
    expect(schemaLayout?.nodes.length).toBeGreaterThan(0);
    expect(generate.mock.calls[0]?.[0].prompt).toContain(
      'set works only on what is there, and add only on what is not'
    );
    expect(generate.mock.calls[0]?.[0].prompt).toContain(
      'Mark the whole group inferred and give basisPointers'
    );
    expect(left.view.precondition.policyDigest).not.toBeNull();
    const graph = await resolveTransitionProposalGraph(db, data.projectId, left.view.transitionId);
    expect(graph.membership.actor).toEqual(PROPOSAL_GENERATOR_ACTOR);
    expect(graph.proposal.actor).toEqual(PROPOSAL_GENERATOR_ACTOR);
    const preparation = parseProposalGenerationPreparation(
      JSON.parse(graph.preparation!.canonicalJson)
    );
    expect(preparation.requestedBy).toEqual(requester);
    expect(preparation.generator).toEqual(PROPOSAL_GENERATOR_ACTOR);
    expect(preparation.bindings[0]?.evidence[0]?.locator.value).toEqual({
      quote: 'launch audience is enterprise operators',
    });
    expect(preparation.bindings[0]?.evidence[0]?.resource.uri).toContain(
      `/materials/${data.material.id}`
    );

    const reused = await generateTransitionProposal({
      ...common,
      resolveModel: async () => {
        throw new Error('durable retry must not resolve or invoke a model');
      },
    });
    expect(reused.reused).toBe(true);
    expect(reused.view.transitionId).toBe(left.view.transitionId);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('passes the Compose conversation transcript into the generation model', async () => {
    const data = await fixture('Conversation memory');
    const generate = vi.fn(async () => ({
      draft: draft(),
      usage: { inputTokens: 11, outputTokens: 7 },
    }));

    await generateTransitionProposal({
      db,
      projectId: data.projectId,
      requestId: 'generation:conversation',
      requester: { kind: 'human', id: 'user:conversation' },
      request: {
        workspaceId: data.workspaceId,
        posture: 'guided',
        instruction: 'Summarize the conversation into schema-aligned changes.',
        sourceMaterialIds: [data.material.id],
        conversationTranscript: 'You: Raise allocation to 25%.\n\nAssistant: That is on page 3.',
      },
      resolveModel: async () => model(generate),
      inference: inference(data.projectId),
    });

    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationTranscript: 'You: Raise allocation to 25%.\n\nAssistant: That is on page 3.',
        context: expect.objectContaining({
          memories: [expect.objectContaining({ mediaType: 'text/plain;charset=utf-8' })],
        }),
      }),
      expect.objectContaining({
        generationId: expect.stringMatching(/^gen_proposal_/),
        feature: 'transition.proposal-generation',
        scope: expect.objectContaining({ projectId: data.projectId }),
      })
    );
  });

  it('passes attached images as memories but never as quotable Sources', async () => {
    const data = await fixture('Image memory');
    const image = await createMaterial(db, {
      project_id: data.projectId,
      source_type: 'image',
      title: 'whiteboard.png',
      mime_type: 'image/png',
      content_text: 'iVBORw0KGgo=',
      content_hash: 'test:image-memory',
    });
    const generate = vi.fn(async () => ({
      draft: draft(),
      usage: { inputTokens: 11, outputTokens: 7 },
    }));
    const request = {
      workspaceId: data.workspaceId,
      posture: 'guided' as const,
      instruction: 'Use the whiteboard photo.',
      sourceMaterialIds: [data.material.id],
      imageMaterialIds: [image.id],
    };

    await generateTransitionProposal({
      db,
      projectId: data.projectId,
      requestId: 'generation:image',
      requester: { kind: 'human', id: 'user:image' },
      request,
      resolveModel: async () => model(generate),
      inference: inference(data.projectId),
    });

    const input = generate.mock.calls[0]?.[0];
    expect(input?.sources.map((source) => source.materialId)).toEqual([data.material.id]);
    expect(input?.context.memories.at(-1)).toEqual(
      expect.objectContaining({
        uri: expect.stringContaining(`/materials/${image.id}`),
        mediaType: 'image/png',
      })
    );
    expect(input?.images).toEqual({
      memoryIndexOffset: input!.context.memories.length - 1,
      items: [expect.objectContaining({ materialId: image.id, data: 'iVBORw0KGgo=' })],
    });

    await expect(
      generateTransitionProposal({
        db,
        projectId: data.projectId,
        requestId: 'generation:image-as-source',
        requester: { kind: 'human', id: 'user:image' },
        request: { ...request, sourceMaterialIds: [image.id], imageMaterialIds: [] },
        resolveModel: async () => model(generate),
        inference: inference(data.projectId),
      })
    ).rejects.toThrow('is not quotable text and cannot be a Source');
  });

  it('aligns drifted provider drafts so guided conversation summaries can compile', async () => {
    const data = await fixture('Aligned conversation draft');
    const generate = vi.fn(async () => ({
      draft: {
        schema: 't3x.dev/proposal-generation-draft/v1',
        version: 1,
        posture: 'source_only',
        intent: { mode: 'authored', value: 'Summarize the conversation', evidencePointers: [] },
        rationale: { mode: 'unspecified' },
        changes: [
          {
            id: 'audience',
            operations: [{ add: { audience: 'enterprise operators' }, in: '', name: 'prd' }],
            claimedOrigin: 'inferred',
            evidencePointers: [],
            basisPointers: [{ kind: 'search_result', index: 0 }],
            assumptions: [],
            reason: 'The conversation asks for a structured audience slot',
            challenges: [],
          },
        ],
        alternatives: [],
        warnings: [],
      },
      usage: { inputTokens: 11, outputTokens: 7 },
    }));

    const generated = await generateTransitionProposal({
      db,
      projectId: data.projectId,
      requestId: 'generation:aligned-conversation',
      requester: { kind: 'human', id: 'user:aligned' },
      request: {
        workspaceId: data.workspaceId,
        posture: 'guided',
        instruction: 'Summarize the conversation into schema-aligned changes.',
        sourceMaterialIds: [data.material.id],
        conversationTranscript: 'You: Raise allocation to 25%.',
      },
      resolveModel: async () => model(generate),
      inference: inference(data.projectId),
    });

    expect(generated.reused).toBe(false);
    expect(generated.view.generation?.groups[0]?.origin).toBe('inferred');
  });

  it('rejects forged quote pointers without persisting a Proposal', async () => {
    const data = await fixture('Forged evidence');
    const generate = vi.fn(async () => ({
      draft: draft('a claim absent from the source'),
      usage: { inputTokens: 11, outputTokens: 7 },
    }));

    await expect(
      generateTransitionProposal({
        db,
        projectId: data.projectId,
        requestId: 'generation:forged',
        requester: { kind: 'human', id: 'user:forged' },
        request: {
          workspaceId: data.workspaceId,
          posture: 'guided',
          instruction: 'Structure the launch audience.',
          sourceMaterialIds: [data.material.id],
        },
        resolveModel: async () => model(generate),
        inference: inference(data.projectId),
      })
    ).rejects.toBeInstanceOf(ProposalGenerationDraftError);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('rejects cross-project Source ids before resolving a model', async () => {
    const owner = await fixture('Source owner');
    const consumer = await fixture('Source consumer');
    const resolveModel = vi.fn(async () => model());

    await expect(
      generateTransitionProposal({
        db,
        projectId: consumer.projectId,
        requestId: 'generation:cross-project',
        requester: { kind: 'human', id: 'user:consumer' },
        request: {
          workspaceId: consumer.workspaceId,
          posture: 'guided',
          instruction: 'Use another project source.',
          sourceMaterialIds: [owner.material.id],
        },
        resolveModel,
        inference: inference(consumer.projectId),
      })
    ).rejects.toBeInstanceOf(ProposalGenerationContextError);
    expect(resolveModel).not.toHaveBeenCalled();
  });

  it('detects an idempotency-key payload conflict before resolving a model', async () => {
    const data = await fixture('Generation conflict');
    const requester = { kind: 'agent' as const, id: 'agent:planner' };
    const selected = model();
    await generateTransitionProposal({
      db,
      projectId: data.projectId,
      requestId: 'generation:conflict',
      requester,
      request: {
        workspaceId: data.workspaceId,
        posture: 'guided',
        instruction: 'First instruction.',
        sourceMaterialIds: [data.material.id],
      },
      resolveModel: async () => selected,
      inference: inference(data.projectId),
    });
    const resolveModel = vi.fn(async () => selected);

    await expect(
      generateTransitionProposal({
        db,
        projectId: data.projectId,
        requestId: 'generation:conflict',
        requester,
        request: {
          workspaceId: data.workspaceId,
          posture: 'guided',
          instruction: 'Changed instruction.',
          sourceMaterialIds: [data.material.id],
        },
        resolveModel,
        inference: inference(data.projectId),
      })
    ).rejects.toBeInstanceOf(TransitionRequestConflictError);
    expect(resolveModel).not.toHaveBeenCalled();
  });

  it('returns the durable winner when independent workers race to materialize one request', async () => {
    const data = await fixture('Generation worker race');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const generate = vi.fn(async () => {
      await gate;
      return { draft: draft(), usage: { inputTokens: 11, outputTokens: 7 } };
    });
    const common = {
      projectId: data.projectId,
      requestId: 'generation:worker-race',
      requester: { kind: 'human' as const, id: 'user:worker-race' },
      request: {
        workspaceId: data.workspaceId,
        posture: 'guided' as const,
        instruction: 'Structure the launch audience.',
        sourceMaterialIds: [data.material.id],
        expectedRevision: data.workspace.revision,
      },
      resolveModel: async () => model(generate),
      inference: inference(data.projectId),
      now: () => new Date('2026-08-13T01:00:00.000Z'),
    };
    const first = generateTransitionProposal({
      ...common,
      db: databaseFacade(db),
    });
    const second = generateTransitionProposal({
      ...common,
      db: databaseFacade(db),
    });
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
    release();

    const [left, right] = await Promise.all([first, second]);
    expect(left.view.transitionId).toBe(right.view.transitionId);
    expect([left.reused, right.reused]).toContain(true);
  });

  it('cannot be decided through the legacy Workspace compatibility policy', async () => {
    const data = await fixture('Generation compatibility boundary');
    const generated = await generateTransitionProposal({
      db,
      projectId: data.projectId,
      requestId: 'generation:compatibility-boundary',
      requester: { kind: 'human', id: 'user:compatibility-boundary' },
      request: {
        workspaceId: data.workspaceId,
        posture: 'guided',
        instruction: 'Structure the launch audience.',
        sourceMaterialIds: [data.material.id],
        expectedRevision: data.workspace.revision,
      },
      resolveModel: async () => model(),
      inference: inference(data.projectId),
    });
    const policyDigest = generated.view.precondition.policyDigest;
    if (policyDigest === null) throw new Error('Generated Proposal has no applicable policy');

    await expect(
      decideWorkspaceTransition(db, {
        projectId: data.projectId,
        workspaceId: data.workspaceId,
        transitionId: generated.view.transitionId,
        content: { trees: [], relations: [] },
        outcome: 'accepted',
        precondition: {
          workspaceRevision: generated.view.precondition.workspaceRevision,
          refHead: generated.view.precondition.refHead,
          effectDigest: generated.view.precondition.effectDigest,
          proposalDigest: generated.view.precondition.proposalDigest,
          statementDigests: generated.view.precondition.statementDigests,
          policyDigest,
        },
        actor: { kind: 'human', id: 'human:compatibility-boundary' },
      })
    ).rejects.toBeInstanceOf(WorkspaceTransitionReviewStaleError);
  });
});

it('publishes a first semantic proposal with a complete envelope and an unchanged empty Base', async () => {
  const data = await fixture('First semantic proposal');
  const actor = { kind: 'human' as const, id: 'user:compose' };
  const initialized = await initializeWorkspaceAuthoring(db, {
    projectId: data.projectId,
    workspaceId: data.workspaceId,
    expectedWorkspaceRevision: data.workspace.revision,
    expectedRefHead: null,
    actionId: 'init',
    actor,
  });
  const proposed = await generateTransitionProposal({
    db,
    projectId: data.projectId,
    requestId: 'first-semantic',
    requester: actor,
    request: {
      workspaceId: data.workspaceId,
      expectedRevision: initialized.draft.revision,
      posture: 'guided',
      instruction: 'Set the problem in the product summary',
      sourceMaterialIds: [data.material.id],
    },
    resolveModel: async () => ({
      provider: 'test',
      model: 'test-model',
      generate: async (input) => ({
        draft: {
          ...draft(),
          intent: { mode: 'unspecified' },
          changes: [
            {
              ...draft().changes[0],
              claimedOrigin: 'inferred',
              evidencePointers: [],
              basisPointers: [{ kind: 'source', index: 0 }],
              operations: [
                {
                  set: {
                    path: 'content',
                    value: {
                      trees: [
                        {
                          key: input.schemaLayout.rootKey,
                          slots: {},
                          children: [
                            {
                              key: 'summary',
                              slots: { problem: 'Review the audience' },
                              children: [],
                            },
                          ],
                        },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
        usage: { inputTokens: 11, outputTokens: 7 },
      }),
    }),
    inference: inference(data.projectId),
  });
  const saved = await publishWorkspaceGeneration({
    db,
    projectId: data.projectId,
    workspaceId: data.workspaceId,
    transitionId: proposed.view.transitionId,
    requestId: 'publish-first-semantic',
    actor,
  });
  expect(saved.value.kind).toBe('published');
  const view = await readWorkspaceAuthoring(db, {
    projectId: data.projectId,
    workspaceId: data.workspaceId,
  });
  expect(view.base).toEqual({});
  expect(view.current).toEqual({
    domain: 't3x.dev/semantic-content',
    version: 1,
    content: {
      trees: [
        {
          key: 'prd',
          slots: {},
          children: [{ key: 'summary', slots: { problem: 'Review the audience' }, children: [] }],
        },
      ],
      relations: [],
    },
  });
});

it('publishes the applicable groups once and retains the skipped failure for review', async () => {
  const data = await fixture('Partial generated authoring');
  const scope = { projectId: data.projectId, workspaceId: data.workspaceId };
  const actor = { kind: 'human' as const, id: 'user:compose' };
  const opened = await initializeWorkspaceAuthoring(db, {
    ...scope,
    expectedWorkspaceRevision: data.workspace.revision,
    expectedRefHead: null,
    actionId: 'init',
    actor,
  });
  const output = {
    ...draft(),
    alternatives: [],
    intent: { mode: 'unspecified' },
  };
  const valid = output.changes[0]!;
  const pointer = {
    sourceIndex: 0,
    locator: {
      scheme: 't3x.text-quote/v1',
      value: { quote: 'launch audience is enterprise operators', occurrence: 0 },
    },
  };
  const good = {
    ...valid,
    evidencePointers: [pointer],
    operations: [
      {
        add: 'enterprise operators',
        in: '',
        name: 'audience',
        before: null,
        after: null,
      },
    ],
  };
  const input = {
    db,
    projectId: data.projectId,
    requester: actor,
    request: {
      workspaceId: data.workspaceId,
      posture: 'guided' as const,
      instruction: 'Set the launch audience and rollout phase.',
      sourceMaterialIds: [data.material.id],
    },
    inference: inference(data.projectId),
  };
  const resolveOutput = (changes: unknown[]) => async () =>
    createProposalGenerationModel({
      providerId: 'openai',
      model: 'gpt-5.4-mini',
      provider: {
        generateStructured: async (_prompt, schema) => ({
          data: schema.parse({ ...output, changes }),
          usage: { inputTokens: 10, outputTokens: 10 },
        }),
      },
    });
  const badEvidence = {
    ...good,
    id: 'unverified-item',
    operations: [{ set: '/restriction', to: 'not from the source' }],
    evidencePointers: [
      {
        ...pointer,
        locator: { ...pointer.locator, value: { quote: 'invented quote', occurrence: 0 } },
      },
    ],
  };
  const proposed = await generateTransitionProposal({
    ...input,
    requestId: 'partial-test',
    request: { ...input.request, expectedRevision: opened.draft.revision },
    resolveModel: resolveOutput([
      good,
      {
        ...good,
        id: 'unchanged-audience',
        operations: [{ set: '/audience', to: 'enterprise operators' }],
      },
      badEvidence,
      {
        ...good,
        id: 'malformed-item',
        operations: [{ set: '/methods', to: { valueJson: '{' } }],
      },
      {
        ...good,
        id: 'unavailable-item',
        operations: [
          {
            add: { valueJson: '{"key":"missing"}' },
            in: '/missing/children',
            name: null,
            before: null,
            after: null,
          },
        ],
      },
      {
        ...good,
        id: 'rollout',
        claimedOrigin: 'inferred',
        reason: 'Use an initial pilot rollout',
        operations: [{ set: '/rollout', to: 'pilot' }],
      },
    ]),
  });
  expect(proposed.view.generation?.warnings).toEqual([
    expect.stringMatching(/Skipped unchanged-audience:.*did not change/u),
    expect.stringMatching(/Skipped unverified-item:.*exact Source bytes/u),
    expect.stringMatching(/Skipped malformed-item:.*invalid JSON/u),
    expect.stringMatching(/Skipped unavailable-item:.*missing/u),
  ]);
  const publication = {
    ...scope,
    db,
    actor,
    transitionId: proposed.view.transitionId,
    requestId: 'publish-partial',
  };
  const preview = await previewWorkspaceGeneration(publication);
  expect(preview.compositionRevision).toBe(0);
  expect(preview.warnings).toEqual(proposed.view.generation?.warnings);
  expect((await readWorkspaceAuthoring(db, scope)).compositionRevision).toBe(0);
  const saved = await publishWorkspaceGeneration(publication);
  expect(saved.value.kind).toBe('published');
  // The sources a person sees before applying are the ones that are saved.
  expect(saved.value.action.generation).toMatchObject(preview.generation);
  expect((await publishWorkspaceGeneration(publication)).value.kind).toBe('reused');
  const view = await readWorkspaceAuthoring(db, scope);
  expect(view.compositionRevision).toBe(1);
  expect(view.selected?.cards.map(({ path, before, after }) => ({ path, before, after }))).toEqual(
    preview.cards.map(({ path, before, after }) => ({ path, before, after }))
  );
  expect(view.selected?.after).toEqual({ audience: 'enterprise operators', rollout: 'pilot' });
  expect(view.selected?.action.operations).toEqual([
    { add: 'enterprise operators', in: '', name: 'audience' },
    { add: 'pilot', in: '', name: 'rollout' },
  ]);
  await expect(previewWorkspaceGeneration(publication)).rejects.toThrow('Draft changed');
  for (const [id, changes] of [
    ['empty', []],
    ['already-present', [good]],
  ] as const) {
    await expect(
      generateTransitionProposal({
        ...input,
        requestId: id,
        resolveModel: resolveOutput([...changes]),
      })
    ).rejects.toBeInstanceOf(ProposalGenerationNoChangeError);
  }
  await expect(
    generateTransitionProposal({
      ...input,
      requestId: 'all-unverified',
      resolveModel: resolveOutput([badEvidence]),
    })
  ).rejects.toThrow('does not resolve to exact Source bytes');
  expect((await readWorkspaceAuthoring(db, scope)).compositionRevision).toBe(1);
});

it.each([
  'repair',
  'persistent',
  'exact',
  'source_only',
] as const)('checks mixed-provenance milestones before publication and through Review (%s)', async (scenario) => {
  const exact = scenario === 'exact';
  const sourceOnly = scenario === 'source_only';
  const firstTitle = '完成试用访谈';
  const secondTitle = '发布试用版';
  const data = await fixture(
    `Milestone source support ${scenario}`,
    `${firstTitle}${exact ? ' 1' : ''}。 ${secondTitle} 2。`
  );
  const scope = { projectId: data.projectId, workspaceId: data.workspaceId };
  const actor = { kind: 'human' as const, id: 'user:compose' };
  const opened = await initializeWorkspaceAuthoring(db, {
    ...scope,
    actionId: 'initialize',
    actor,
    expectedWorkspaceRevision: data.workspace.revision,
    expectedRefHead: null,
  });
  const seeded = await publishWorkspaceAuthoringAction(db, {
    ...scope,
    actionId: 'manual-prd',
    actor,
    channel: 'manual',
    expectedRevision: 0,
    expectedWorkspaceRevision: opened.draft.revision,
    expectedRefHead: null,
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
                    key: 'summary',
                    slots: {
                      problem: 'Prepare a pilot',
                      audience: 'Operators',
                      outcome: 'Review the pilot',
                    },
                    children: [],
                  },
                  {
                    key: 'requirements',
                    slots: {},
                    children: [
                      {
                        key: 'pilot',
                        slots: {
                          title: 'Review the first draft',
                          priority: 'must',
                          acceptance: ['Display the draft'],
                        },
                        children: [],
                      },
                    ],
                  },
                  { key: 'milestones', slots: {}, children: [] },
                ],
              },
            ],
            relations: [],
          },
        },
      },
    ],
  });
  const append = (id: string, title: string, sequence: number, quote: string) => ({
    ...draft().changes[0],
    id,
    operations: [
      {
        append: {
          path: 'content/trees/[key=prd]/children/[key=milestones]/children',
          value: { key: id, slots: { title, sequence }, children: [] },
        },
      },
    ],
    evidencePointers: [
      { sourceIndex: 0, locator: { scheme: 't3x.text-quote/v1', value: { quote } } },
    ],
  });
  const interview = append('interview', firstTitle, 1, exact ? `${firstTitle} 1` : firstTitle);
  const launch = append('launch', secondTitle, 2, `${secondTitle} 2`);
  const generateStructured = vi.fn().mockImplementation(async (_prompt, schema) => {
    const firstAttempt = generateStructured.mock.calls.length === 1;
    const revise = !firstAttempt && (scenario === 'repair' || sourceOnly);
    const changes =
      firstAttempt && scenario === 'repair'
        ? [
            {
              ...interview,
              id: 'add-milestones',
              operations: [...interview.operations, ...launch.operations],
              evidencePointers: [...interview.evidencePointers, ...launch.evidencePointers],
            },
          ]
        : [
            revise
              ? {
                  ...interview,
                  claimedOrigin: 'inferred',
                  basisPointers: [{ kind: 'source', index: 0 }],
                  assumptions: ['Sequence 1 is proposed.'],
                }
              : interview,
            launch,
          ];
    return {
      data: schema.parse({
        ...draft(),
        posture: sourceOnly ? 'source_only' : 'guided',
        intent: { mode: 'unspecified' },
        rationale: { mode: 'unspecified' },
        changes,
      }),
      usage: { inputTokens: 12, outputTokens: 8 },
    };
  });
  const proposed = await generateTransitionProposal({
    db,
    ...scope,
    requestId: 'generate-milestones',
    requester: actor,
    request: {
      workspaceId: data.workspaceId,
      expectedRevision: seeded.draft.revision,
      posture: sourceOnly ? 'source_only' : 'guided',
      instruction: 'Generate milestones from the material.',
      sourceMaterialIds: [data.material.id],
    },
    resolveModel: async () =>
      createProposalGenerationModel({
        providerId: 'test',
        model: 'test-model',
        provider: { generateStructured },
      }),
    inference: inference(data.projectId),
  });
  expect(generateStructured).toHaveBeenCalledTimes(exact ? 1 : 2);
  if (scenario === 'repair') {
    expect(JSON.stringify(generateStructured.mock.calls[1]![0])).toContain(
      'add-milestones: Some introduced values have no verbatim support'
    );
  }
  const kept = exact || scenario === 'repair';
  expect(proposed.view.generation?.groups.map(({ id, origin }) => ({ id, origin }))).toEqual([
    ...(kept ? [{ id: 'interview', origin: exact ? 'source_backed' : 'inferred' }] : []),
    { id: 'launch', origin: 'source_backed' },
  ]);
  if (!kept) {
    expect(proposed.view.generation?.warnings).toContainEqual(
      expect.stringContaining('Skipped interview')
    );
  }
  const saved = await publishWorkspaceGeneration({
    db,
    ...scope,
    actor,
    transitionId: proposed.view.transitionId,
    requestId: 'publish-milestones',
  });
  expect(saved.value.kind).toBe('published');
  const reviewed = await prepareWorkspaceAuthoringReview({
    db,
    ...scope,
    actor,
    requestId: 'review-milestones',
    expectedWorkspaceRevision: saved.draft.revision,
    expectedRevision: 2,
    expectedRefHead: null,
  });
  expect(reviewed.view.transition.checks.runner.outcomes).toEqual(['passed']);
  expect(reviewed.view.transition.checks.validation.outcomes).toEqual(['passed']);

  if (exact) {
    const fixedReview = await getLatestTransitionReviewSnapshot(db, scope);
    expect(fixedReview).not.toBeNull();
    const beforeReset = await saveWorkspaceSchemaPreparation(db, {
      ...scope,
      expectedRevision: saved.draft.revision,
      schemaEditCandidate: { candidateId: 'pending-schema', revision: 1 },
    });
    const precondition = {
      ...scope,
      expectedWorkspaceRevision: beforeReset.revision,
      expectedRefHead: null,
    };
    const preview = await prepareWorkspaceReconciliation(db, precondition);
    const input = {
      ...precondition,
      actor,
      requestId: 'reset-content',
      preparationDigest: preview.preparationDigest,
      action: 'reset_content' as const,
    };
    await expect(
      decideWorkspaceReconciliation(db, {
        ...input,
        expectedWorkspaceRevision: saved.draft.revision,
      })
    ).rejects.toThrow();
    const reset = await decideWorkspaceReconciliation(db, input);
    expect(reset.value.kind).toBe('discarded');
    expect(reset.draft.workspace_state).toMatchObject({
      authoringLedger: { base: {}, actions: [], compositionRevision: 0 },
      sourceBundle: beforeReset.workspace_state?.sourceBundle,
      schemaBindings: beforeReset.workspace_state?.schemaBindings,
      schemaEditCandidate: beforeReset.workspace_state?.schemaEditCandidate,
      authoringReconciliations: [
        { outcome: 'reset_content', ledger: beforeReset.workspace_state?.authoringLedger },
      ],
    });
    const current = await readWorkspaceAuthoring(db, scope);
    expect(current).toMatchObject({ current: {}, actions: [], netDiff: [] });
    expect(current.fixedReview).toBeUndefined();
    expect(await getLatestTransitionReviewSnapshot(db, scope)).toEqual(fixedReview);
    expect(
      (await getTransitionRefHead(db, { projectId: scope.projectId, refName: 'main' })).head
    ).toBeNull();
    const retry = await decideWorkspaceReconciliation(db, input);
    expect(retry.value.kind).toBe('reused');
    expect(retry.draft.revision).toBe(reset.draft.revision);
  }
});

it('generates incrementally over saved manual edits, then publishes one verified action', async () => {
  const data = await fixture('Incremental authoring');
  const actor = { kind: 'human' as const, id: 'user:compose' };
  const initialized = await initializeWorkspaceAuthoring(db, {
    projectId: data.projectId,
    workspaceId: data.workspaceId,
    expectedWorkspaceRevision: data.workspace.revision,
    expectedRefHead: null,
    actionId: 'init',
    actor,
  });
  const manual = await publishWorkspaceAuthoringAction(db, {
    projectId: data.projectId,
    workspaceId: data.workspaceId,
    actionId: 'manual',
    actor,
    channel: 'manual',
    expectedWorkspaceRevision: initialized.draft.revision,
    expectedRevision: 0,
    expectedRefHead: null,
    operations: [{ set: { path: 'manual', value: 'keep' } }],
  });
  const proposed = await generateTransitionProposal({
    db,
    projectId: data.projectId,
    requestId: 'incremental',
    requester: actor,
    request: {
      workspaceId: data.workspaceId,
      expectedRevision: manual.draft.revision,
      posture: 'guided',
      instruction: 'Add the audience without removing manual edits',
      sourceMaterialIds: [data.material.id],
    },
    resolveModel: async () => ({
      provider: 'test',
      model: 'test-model',
      generate: async (input) => {
        expect(input.authoring?.current).toEqual({ manual: 'keep' });
        const value = structuredClone(draft());
        return {
          draft: { ...value, intent: { ...value.intent, value: 'enterprise operators' } },
          usage: { inputTokens: 11, outputTokens: 7 },
        };
      },
    }),
    inference: inference(data.projectId),
  });
  const candidate = await resolveTransitionProposalGraph(
    db,
    data.projectId,
    proposed.view.transitionId
  );
  const pendingView = await readWorkspaceAuthoring(db, {
    projectId: data.projectId,
    workspaceId: data.workspaceId,
  });
  expect(pendingView.pendingCandidates).toEqual([
    expect.objectContaining({ transitionId: proposed.view.transitionId, status: 'candidate' }),
  ]);
  expect(pendingView.basis).not.toHaveProperty('initialization');
  expect(candidate.base.value).toEqual({});
  expect(candidate.result.value).toEqual({
    manual: 'keep',
    prd: { audience: 'enterprise operators' },
  });
  expect(
    (await readWorkspaceAuthoring(db, { projectId: data.projectId, workspaceId: data.workspaceId }))
      .compositionRevision
  ).toBe(1);
  const input = {
    db,
    projectId: data.projectId,
    workspaceId: data.workspaceId,
    transitionId: proposed.view.transitionId,
    requestId: 'publish',
    actor,
  };
  const timings = {};
  const saved = await publishWorkspaceGeneration({ ...input, timings });
  expect(timings).toMatchObject({
    candidate_read_ms: expect.any(Number),
    workspace_read_ms: expect.any(Number),
    lock_acquire_ms: expect.any(Number),
    lock_held_ms: expect.any(Number),
    head_validation_ms: expect.any(Number),
    source_validation_ms: expect.any(Number),
    schema_validation_ms: expect.any(Number),
  });
  expect(saved.value.kind).toBe('published');
  expect(saved.value.ledger.actions).toHaveLength(2);
  expect(saved.value.ledger.actions[1].generation?.transitionId).toBe(proposed.view.transitionId);
  expect((await publishWorkspaceGeneration(input)).value.kind).toBe('reused');
  const view = await readWorkspaceAuthoring(db, {
    projectId: data.projectId,
    workspaceId: data.workspaceId,
  });
  expect(view.pendingCandidates).toEqual([]);
  expect(view.selected?.cards).toHaveLength(1);
  expect(view.netDiff).toHaveLength(2);
  expect(view.selected?.before).toEqual({ manual: 'keep' });
  expect(view.selected?.after).toEqual({
    manual: 'keep',
    prd: { audience: 'enterprise operators' },
  });
  const finalGraph = await materializeTransitionProposal({
    db,
    projectId: data.projectId,
    workspaceId: data.workspaceId,
    workspaceRevision: saved.draft.revision,
    refName: 'main',
    refHead: null,
    requestKind: 'structured_yops',
    requestId: 'final-review',
    requestFacts: { adapter: 'workspace_transition_review' },
    preparationFacts: JSON.parse(
      JSON.stringify(buildAuthoringPreparation(saved.draft.workspace_state!))
    ),
    actor: PROPOSAL_GENERATOR_ACTOR,
    base: candidate.base,
    result: candidate.result,
    effect: candidate.effect,
    proposal: candidate.proposal,
  });
  const checked = await verifyTransition({
    db,
    projectId: data.projectId,
    transitionId: finalGraph.membership.transitionId,
    requestId: 'verify-final',
    actor,
    options: { nativeProviders: [createProposalGenerationPostureProvider()] },
  });
  const decision = await decideTransition({
    db,
    projectId: data.projectId,
    transitionId: finalGraph.membership.transitionId,
    requestId: 'decide-final',
    actor,
    outcome: 'accepted',
    precondition: checked.view.precondition,
  });
  const committed = await commitTransition({
    db,
    projectId: data.projectId,
    transitionId: finalGraph.membership.transitionId,
    requestId: 'commit-final',
    actor,
    decisionDigest: decision.decisionDigest,
    expectedHead: null,
  });
  expect(committed.commitDigest).toMatch(/^sha256:/);
  expect((await publishWorkspaceGeneration(input)).value.kind).toBe('reused');
  await expect(
    publishWorkspaceGeneration({ ...input, requestId: 'publish-again' })
  ).rejects.toThrow('committed Draft round');
  const renewed = await readWorkspaceAuthoring(db, {
    projectId: data.projectId,
    workspaceId: data.workspaceId,
  });
  expect(renewed.basis.refHead).toBe(committed.commitDigest);
  expect(renewed.base).toEqual({ manual: 'keep', prd: { audience: 'enterprise operators' } });
  expect(renewed.actions).toEqual([]);
  const archived = await findWorkspaceDraft(db, data.projectId, data.workspaceId);
  expect(
    await readGenerationReceipt(db, archived!.workspace_state!, proposed.view.transitionId)
  ).toEqual({
    action: view.selected!.action,
    cards: view.selected!.cards,
    commit: { hash: committed.commitDigest, committedAt: expect.any(String) },
  });
});

it('allows structurally valid Draft edits despite semantic findings and retains them for Review', async () => {
  const data = await fixture('Draft before semantic review');
  const actor = { kind: 'human' as const, id: 'user:editor' };
  const initialized = await initializeWorkspaceAuthoring(db, {
    projectId: data.projectId,
    workspaceId: data.workspaceId,
    actionId: 'initialize',
    actor,
    expectedWorkspaceRevision: data.workspace.revision,
    expectedRefHead: null,
  });
  const proposed = await generateTransitionProposal({
    db,
    projectId: data.projectId,
    requestId: 'natural-language-edit',
    requester: actor,
    request: {
      workspaceId: data.workspaceId,
      expectedRevision: initialized.draft.revision,
      posture: 'source_only',
      instruction: 'Change the audience to small business owners',
      sourceMaterialIds: [data.material.id],
    },
    resolveModel: async () => ({
      provider: 'test',
      model: 'test-model',
      generate: async () => ({
        draft: draft(
          'launch audience is enterprise operators',
          'source_only',
          'small business owners'
        ),
        usage: { inputTokens: 11, outputTokens: 7 },
      }),
    }),
    inference: inference(data.projectId),
  });
  const verification = {
    db,
    projectId: data.projectId,
    transitionId: proposed.view.transitionId,
    actor,
    options: { nativeProviders: [createProposalGenerationPostureProvider()] },
  };
  const checked = await verifyTransition({ ...verification, requestId: 'semantic-check' });
  expect(checked.view.generation?.verification.status).toBe('failed');
  const input = {
    db,
    projectId: data.projectId,
    workspaceId: data.workspaceId,
    transitionId: proposed.view.transitionId,
    requestId: 'apply-to-draft',
    actor,
  };
  const saved = await publishWorkspaceGeneration(input);
  expect(saved.value.kind).toBe('published');
  expect(saved.value.ledger.actions).toHaveLength(1);
  expect(saved.value.ledger.actions[0].generation?.transitionId).toBe(proposed.view.transitionId);
  expect((await publishWorkspaceGeneration(input)).value.kind).toBe('reused');
  const reviewed = await verifyTransition({ ...verification, requestId: 'review-still-checks' });
  expect(reviewed.view.generation?.verification.status).toBe('failed');
});

it('accepts original project user turns as evidence and rejects assistant self-claims or foreign turns', async () => {
  const data = await fixture('Original conversation evidence');
  const conversation = await insertConversation(db, {
    projectId: data.projectId,
    title: 'Sources',
  });
  const original = await insertTurn(db, {
    projectId: data.projectId,
    conversationId: conversation.conversationId,
    role: 'user',
    content: 'Budget is 25.',
  });
  const assistant = await insertTurn(db, {
    projectId: data.projectId,
    conversationId: conversation.conversationId,
    role: 'assistant',
    content: 'Budget is 50.',
  });
  const sources = await resolveProposalGenerationSources(
    db,
    data.projectId,
    [],
    [original.turnHash]
  );
  expect(sources[0].content).toBe('Budget is 25.');
  await expect(
    resolveProposalGenerationSources(db, data.projectId, [], [assistant.turnHash])
  ).rejects.toThrow();
  const other = await fixture('Foreign conversation evidence');
  await expect(
    resolveProposalGenerationSources(db, other.projectId, [], [original.turnHash])
  ).rejects.toThrow();
});

it('does not treat Agent-ingested material as original evidence', async () => {
  const data = await fixture('Machine-ingested material');
  const material = await createMaterial(db, {
    project_id: data.projectId,
    source_type: 'document',
    content_text: 'Machine-supplied material.',
    content_hash: 'machine-ingested-fixture',
    created_by: 'agent:api-key:key_ingestion',
  });
  await expect(resolveProposalGenerationSources(db, data.projectId, [material.id])).rejects.toThrow(
    ProposalGenerationContextError
  );
  expect(
    await resolveProposalGenerationSources(db, data.projectId, [data.material.id])
  ).toHaveLength(1);
});
