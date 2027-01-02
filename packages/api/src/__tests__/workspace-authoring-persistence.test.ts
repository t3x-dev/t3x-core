import { currentComposition, REPOSITORY_STATE_POLICY } from '@t3x-dev/application';
import {
  compileProposalDraft,
  createHumanProposalDraft,
  createYOpsState,
  YOPS_MUTATION_DRIVER_REF,
} from '@t3x-dev/core';
import {
  bindTransitionPolicy,
  confirmChangeSource,
  createMaterial,
  findDraftReviewSnapshot,
  findWorkspaceDraft,
  getLatestTransitionReviewSnapshot,
  getTransitionProposalPreparation,
  getTransitionRefHead,
  insertBranch,
  insertProject,
  resolveTransitionProposalGraph,
  transactWorkspaceAuthoring,
  updateDraft,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { parseEffect } from '@t3x-dev/transition';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readCommitChanges } from '../lib/commit-changes';
import { commitRepositoryYOpsState } from '../lib/repository-state-transition';
import { verifyTransition } from '../lib/transition-control-plane';
import {
  resolveApplicableTransitionPolicy,
  UNPROTECTED_REF_POLICY,
} from '../lib/transition-control-plane/applicable-policy';
import {
  commitTransition,
  decideTransition,
  TransitionReviewStaleError,
} from '../lib/transition-control-plane/lifecycle';
import { materializeTransitionProposal } from '../lib/transition-control-plane/materialize';
import {
  buildAuthoringEffect,
  buildAuthoringPreparation,
  ensureWorkspaceAuthoringSchema,
  initializeWorkspaceAuthoring,
  ledgerMakesEffect,
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
  workspaceAuthoringState,
} from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import { captureWorkspaceSchema, readCommittedSchemaBinding } from '../lib/workspace-schema-review';
import { decideWorkspaceTransition } from '../lib/workspace-transition';
import { setupTestDB } from './setup';

function schemaGaps(reviewed: Awaited<ReturnType<typeof prepareWorkspaceAuthoringReview>>) {
  return reviewed.view.transition.checks.validation.runs.flatMap((run) =>
    run.predicate.outcome === 'unsupported' ? [] : run.predicate.gaps
  );
}

describe('durable Draft authoring commands', () => {
  let setup: Awaited<ReturnType<typeof setupTestDB>>;
  let projectId: string;
  const actor = { kind: 'human' as const, id: 'human:test' };
  beforeAll(async () => {
    setup = await setupTestDB();
    const project = await insertProject(setup.db, { name: 'Authoring persistence' });
    projectId = project.projectId;
    await insertBranch(setup.db, { projectId, name: 'main' });
  });
  afterAll(async () => {
    await setup?.cleanup();
  });
  async function initialize(workspaceId: string, unbound = false) {
    await insertBranch(setup.db, { projectId, name: workspaceId });
    const draft = await upsertWorkspaceDraft(setup.db, {
      project_id: projectId,
      workspace_id: workspaceId,
      title: workspaceId,
      target_branch: workspaceId,
      workspace_state: {
        targetBranch: workspaceId,
        yopsDraft: { operations: [] },
        schemaBindings: unbound
          ? []
          : [{ canonicalName: 't3x/prd', version: 'v2', mode: 'pinned' }],
      },
    });
    return initializeWorkspaceAuthoring(setup.db, {
      projectId,
      workspaceId,
      expectedWorkspaceRevision: draft.revision,
      expectedRefHead: null,
      actionId: `import:${workspaceId}`,
      actor,
    });
  }
  it('freezes an exact unbound Schema base when initializing from a schema-less Commit', async () => {
    const workspaceId = 'schema-less-commit';
    await insertBranch(setup.db, { projectId, name: workspaceId });
    await commitRepositoryYOpsState({
      db: setup.db,
      projectId,
      refName: workspaceId,
      expectedHead: null,
      target: createYOpsState({ seeded: true }),
      actor,
      intent: 'Seed a schema-less workspace base',
    });
    const head = await getTransitionRefHead(setup.db, { projectId, refName: workspaceId });
    const draft = await upsertWorkspaceDraft(setup.db, {
      project_id: projectId,
      workspace_id: workspaceId,
      title: workspaceId,
      target_branch: workspaceId,
      workspace_state: {
        targetBranch: workspaceId,
        yopsDraft: { operations: [] },
        schemaBindings: [],
      },
    });

    await initializeWorkspaceAuthoring(setup.db, {
      projectId,
      workspaceId,
      expectedWorkspaceRevision: draft.revision,
      expectedRefHead: head.head,
      actionId: `import:${workspaceId}`,
      actor,
    });

    expect(
      (await findWorkspaceDraft(setup.db, projectId, workspaceId))?.workspace_state
        ?.workspaceSchemaBase
    ).toEqual({
      refHead: head.head,
      snapshot: { status: 'unbound', schemaHash: null, definition: null, bindings: [] },
    });
  });
  it('keeps an unbound Workspace unbound instead of guessing a default Schema', async () => {
    const init = await initialize('unbound', true);
    const input = { projectId, workspaceId: 'unbound', expectedRevision: init.draft.revision };
    const unbound = await readWorkspaceAuthoring(setup.db, input);
    expect(unbound.currentSchema).toEqual({
      status: 'unbound',
      schemaHash: null,
      definition: null,
      bindings: [],
    });
    expect(await findWorkspaceDraft(setup.db, projectId, 'unbound')).toEqual(init.draft);
    const revision = await ensureWorkspaceAuthoringSchema(setup.db, input);
    const saved = (await findWorkspaceDraft(setup.db, projectId, 'unbound'))!;
    expect(revision).toBe(init.draft.revision);
    expect(saved.workspace_state?.authoringLedger).toEqual(
      init.draft.workspace_state?.authoringLedger
    );
    expect(saved.workspace_state?.authoringBasis).toEqual(
      init.draft.workspace_state?.authoringBasis
    );
    expect(saved.workspace_state?.schemaBindings).toEqual([]);
    await ensureWorkspaceAuthoringSchema(setup.db, { ...input, expectedRevision: revision });
    expect((await findWorkspaceDraft(setup.db, projectId, 'unbound'))?.revision).toBe(revision);
  });
  it('records the authored root key instead of deriving it from the Schema name', async () => {
    const workspaceId = 'dynamic-root';
    const init = await initialize(workspaceId);
    const edited = await publishWorkspaceAuthoringAction(setup.db, {
      projectId,
      workspaceId,
      actionId: 'edit-dynamic-root',
      actor,
      channel: 'manual',
      expectedRevision: 0,
      expectedWorkspaceRevision: init.draft.revision,
      expectedRefHead: null,
      operations: [{ set: { path: 'checklist', value: { title: 'Dynamic root' } } }],
    });

    const prepared = await prepareWorkspaceAuthoringReview({
      db: setup.db,
      projectId,
      workspaceId,
      requestId: 'review-before-root-repair',
      actor,
      expectedRevision: 1,
      expectedWorkspaceRevision: edited.draft.revision,
      expectedRefHead: null,
    }).catch(() => null);
    if (prepared) expect(prepared.view.precondition.workspaceRevision).toBe(edited.draft.revision);
    expect((await findWorkspaceDraft(setup.db, projectId, workspaceId))?.revision).toBe(
      edited.draft.revision
    );

    const revision = await ensureWorkspaceAuthoringSchema(setup.db, {
      projectId,
      workspaceId,
      expectedRevision: edited.draft.revision,
    });

    expect(revision).toBe(edited.draft.revision + 1);
    expect(
      (await findWorkspaceDraft(setup.db, projectId, workspaceId))?.workspace_state?.schemaBindings
    ).toEqual([expect.objectContaining({ canonicalName: 't3x/prd', rootKey: 'checklist' })]);
  });
  async function commitTwiceWithoutSchema(workspaceId: string) {
    let draft = (await initialize(workspaceId, true)).draft;
    let refHead: string | null = null;
    const review = async (name: string, path = 'notes') => {
      const saved = await publishWorkspaceAuthoringAction(setup.db, {
        projectId,
        workspaceId,
        actionId: name,
        actor,
        channel: 'manual',
        expectedRevision: 0,
        expectedWorkspaceRevision: draft.revision,
        expectedRefHead: refHead,
        operations: [{ set: { path: `${path}/${name}`, value: 'Any text' } }],
      });
      return prepareWorkspaceAuthoringReview({
        db: setup.db,
        projectId,
        workspaceId,
        requestId: `${workspaceId}-${name}`,
        actor,
        expectedRevision: 1,
        expectedWorkspaceRevision: saved.draft.revision,
        expectedRefHead: refHead,
      });
    };
    for (const name of ['first', 'second']) {
      const reviewed = await review(name);
      expect(reviewed.schemaReview).toMatchObject({
        base: { status: 'unbound' },
        draft: { status: 'unbound' },
      });
      expect(reviewed.view.transition.checks.validation.runs).toEqual([]);
      const { precondition, transitionId } = reviewed.view;
      const decided = await decideWorkspaceTransition(setup.db, {
        projectId,
        workspaceId,
        transitionId,
        actor,
        policyBinding: null,
        outcome: 'accepted',
        precondition: {
          workspaceRevision: precondition.workspaceRevision,
          refHead: precondition.refHead,
          effectDigest: precondition.effectDigest,
          proposalDigest: precondition.proposalDigest,
          statementDigests: [...precondition.statementDigests],
          policyDigest: precondition.policyDigest!,
        },
      });
      expect(decided.commit).toBeDefined();
      draft = (await findWorkspaceDraft(setup.db, projectId, workspaceId))!;
      refHead = (draft.workspace_state?.authoringBasis as { refHead: string }).refHead;
      expect(await readCommittedSchemaBinding(setup.db, projectId, refHead)).toMatchObject({
        status: 'unbound',
      });
    }

    const setSchema = async (change: Record<string, unknown>) => {
      await transactWorkspaceAuthoring(
        setup.db,
        { projectId, workspaceId, refName: workspaceId },
        async (_, current) => ({
          workspace: { ...current.workspace_state!, ...change },
          value: null,
        })
      );
      draft = (await findWorkspaceDraft(setup.db, projectId, workspaceId))!;
    };
    return { review, setSchema, refHead };
  }
  it('commits again and again without a Schema, and is checked once it has one', async () => {
    const { review, setSchema } = await commitTwiceWithoutSchema('without-schema');
    await setSchema({
      schemaBindings: [{ canonicalName: 't3x/prd', version: 'v2', mode: 'pinned' }],
    });
    const checked = await review('title', 'prd');
    expect(checked.schemaReview).toMatchObject({
      base: { status: 'unbound' },
      draft: { status: 'bound' },
    });
    expect(checked.view.transition.checks.validation.outcomes).toEqual(['failed']);
  });
  it('does not drop the Schema of a branch without a word', async () => {
    const { review, setSchema, refHead } = await commitTwiceWithoutSchema('lost-schema');
    const snapshot = await captureWorkspaceSchema(setup.db, projectId, {
      schemaBindings: [{ canonicalName: 't3x/prd', version: 'v2', mode: 'pinned' }],
    });
    expect(snapshot).toMatchObject({ status: 'bound' });
    await setSchema({ workspaceSchemaBase: { refHead, snapshot } });
    await expect(review('lost')).rejects.toThrow('The Schema of this branch is missing');
  });
  it('persists a new root object after earlier actions added fields to an existing object', async () => {
    const workspaceId = 'append-root-after-edit';
    const init = await initialize(workspaceId);
    const command = {
      projectId,
      workspaceId,
      actor,
      channel: 'manual' as const,
      expectedRefHead: null,
    };
    const seeded = await publishWorkspaceAuthoringAction(setup.db, {
      ...command,
      actionId: 'seed-root',
      expectedRevision: 0,
      expectedWorkspaceRevision: init.draft.revision,
      operations: [
        {
          set: { path: 'trees', value: [{ key: 'prd', slots: { title: 'Draft' }, children: [] }] },
        },
      ],
    });
    const edited = await publishWorkspaceAuthoringAction(setup.db, {
      ...command,
      actionId: 'edit-root',
      expectedRevision: 1,
      expectedWorkspaceRevision: seeded.draft.revision,
      operations: [{ set: { path: 'trees/[key=prd]/slots/audience', value: 'Team' } }],
    });
    const added = await publishWorkspaceAuthoringAction(setup.db, {
      ...command,
      actionId: 'append-root',
      expectedRevision: 2,
      expectedWorkspaceRevision: edited.draft.revision,
      operations: [
        { append: { path: 'trees', value: { key: 'new-root', slots: {}, children: [] } } },
      ],
    });
    expect(added.value.kind).toBe('published');
    const recovered = workspaceAuthoringState(
      (await findWorkspaceDraft(setup.db, projectId, workspaceId))!.workspace_state!
    );
    const expected = {
      trees: [
        { key: 'prd', slots: { title: 'Draft', audience: 'Team' }, children: [] },
        { key: 'new-root', slots: {}, children: [] },
      ],
    };
    expect(recovered.ledger.compositionRevision).toBe(3);
    expect(currentComposition(recovered.ledger)).toEqual(expected);
    expect(buildAuthoringEffect(recovered.ledger).result.value).toEqual(expected);
  });

  it('persists a multi-node action, recovers a lost response, and reconstructs immutable views', async () => {
    const init = await initialize('durable');
    const command = {
      projectId,
      workspaceId: 'durable',
      actionId: 'a1',
      actor,
      channel: 'manual' as const,
      expectedRevision: 0,
      expectedWorkspaceRevision: init.draft.revision,
      expectedRefHead: null,
      operations: [
        { set: { path: 'allocation', value: 10 } },
        { set: { path: 'enabled', value: true } },
      ],
    };
    const first = await publishWorkspaceAuthoringAction(setup.db, command);
    expect(first.value.kind).toBe('published');
    const retry = await publishWorkspaceAuthoringAction(setup.db, command);
    expect(retry.value.kind).toBe('reused');
    expect(retry.draft.revision).toBe(first.draft.revision);
    const recovered = workspaceAuthoringState(
      (await findWorkspaceDraft(setup.db, projectId, 'durable'))!.workspace_state!
    );
    expect(currentComposition(recovered.ledger)).toEqual({ allocation: 10, enabled: true });
    expect(buildAuthoringEffect(recovered.ledger).result.value).toEqual({
      allocation: 10,
      enabled: true,
    });
    await publishWorkspaceAuthoringAction(setup.db, {
      ...command,
      actionId: 'a2',
      expectedRevision: 1,
      expectedWorkspaceRevision: first.draft.revision,
      operations: [{ set: { path: 'allocation', value: 25 } }],
    });
    const old = await readWorkspaceAuthoring(setup.db, {
      projectId,
      workspaceId: 'durable',
      actionId: 'a1',
      nodeId: 'node:allocation@1:0',
    });
    expect(old.selected?.cards).toHaveLength(2);
    expect(old.selected?.cards.find((c) => c.path === 'allocation')?.after).toBe(10);
    expect(old.node?.current).toBe(25);
    await expect(
      publishWorkspaceAuthoringAction(setup.db, { ...command, reason: 'different facts' })
    ).rejects.toThrow('different');
  });
  it('serializes racing writers, and rolls back failed commands without partial state', async () => {
    const init = await initialize('race');
    const command = {
      projectId,
      workspaceId: 'race',
      actor,
      channel: 'mcp' as const,
      expectedRevision: 0,
      expectedWorkspaceRevision: init.draft.revision,
      expectedRefHead: null,
      operations: [{ set: { path: 'x', value: 1 } }],
    };
    const results = await Promise.allSettled(
      ['r1', 'r2'].map((actionId) =>
        publishWorkspaceAuthoringAction(setup.db, { ...command, actionId })
      )
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      (await readWorkspaceAuthoring(setup.db, { projectId, workspaceId: 'race' }))
        .compositionRevision
    ).toBe(1);
    const draft = await findWorkspaceDraft(setup.db, projectId, 'race');
    await expect(
      transactWorkspaceAuthoring(
        setup.db,
        { projectId, workspaceId: 'race', refName: 'race' },
        async () => {
          throw new Error('crash before save');
        }
      )
    ).rejects.toThrow('crash');
    expect((await findWorkspaceDraft(setup.db, projectId, 'race'))?.revision).toBe(draft?.revision);
    await expect(
      publishWorkspaceAuthoringAction(setup.db, {
        ...command,
        projectId: 'other',
        actionId: 'cross',
      })
    ).rejects.toThrow();
  });
  it('persists no-change outcomes and does not advance composition', async () => {
    const init = await initialize('no-op');
    const command = {
      projectId,
      workspaceId: 'no-op',
      actionId: 'noop',
      actor,
      channel: 'manual' as const,
      expectedRevision: 0,
      expectedWorkspaceRevision: init.draft.revision,
      expectedRefHead: null,
      operations: [],
    };
    const first = await publishWorkspaceAuthoringAction(setup.db, command);
    expect(first.value.kind).toBe('no_change');
    const again = await publishWorkspaceAuthoringAction(setup.db, command);
    expect(again.draft.revision).toBe(first.draft.revision);
    expect(
      (await readWorkspaceAuthoring(setup.db, { projectId, workspaceId: 'no-op' })).actions
    ).toEqual([]);
  });
  it('prepares Review through the public service with the complete Draft and explicit schema findings', async () => {
    const init = await initialize('review-service');
    const saved = await publishWorkspaceAuthoringAction(setup.db, {
      projectId,
      workspaceId: 'review-service',
      actionId: 'edit',
      actor,
      channel: 'manual',
      expectedRevision: 0,
      expectedWorkspaceRevision: init.draft.revision,
      expectedRefHead: null,
      operations: [{ set: { path: 'prd', value: { audience: 'operators' } } }],
    });
    const reviewed = await prepareWorkspaceAuthoringReview({
      db: setup.db,
      projectId,
      workspaceId: 'review-service',
      requestId: 'review-service',
      actor,
      expectedRevision: 1,
      expectedWorkspaceRevision: saved.draft.revision,
      expectedRefHead: null,
      reason: 'Review the complete Draft',
    });
    const scope = { projectId, workspaceId: 'review-service' };
    const view = await readWorkspaceAuthoring(setup.db, scope);
    const fixed = await getLatestTransitionReviewSnapshot(setup.db, {
      ...scope,
      transitionId: reviewed.view.transitionId,
    });
    expect(fixed).not.toBeNull();
    expect(view.fixedReview).toEqual({
      snapshotId: fixed!.snapshotId,
      number: expect.stringMatching(/^[1-9][0-9]*$/),
    });
    const facts = {
      ...scope,
      workspaceRevision: view.workspaceRevision,
      compositionRevision: view.compositionRevision,
      basis: view.basis,
    };
    for (const changed of [
      { workspaceId: 'different' },
      { workspaceRevision: facts.workspaceRevision + 1 },
      { compositionRevision: facts.compositionRevision + 1 },
      { basis: { ...facts.basis, refHead: 'sha256:' + 'f'.repeat(64) } },
      { basis: { ...facts.basis, baseDigest: 'sha256:' + 'f'.repeat(64) } },
    ])
      await expect(findDraftReviewSnapshot(setup.db, { ...facts, ...changed })).resolves.toBeNull();
    expect(reviewed.authoring.actionCount).toBe(1);
    expect(reviewed.authoring.preparationDigest).toMatch(/^sha256:/);
    const graph = await resolveTransitionProposalGraph(
      setup.db,
      projectId,
      reviewed.view.transitionId
    );
    expect(graph.result.value).toEqual({ prd: { audience: 'operators' } });
    expect(JSON.parse(graph.preparation!.canonicalJson).ledger.actions).toHaveLength(1);
    expect(reviewed.view.precondition.workspaceRevision).toBe(saved.draft.revision);
  });
  it('lets a verified source pass the check, and stops offering the Review that failed without it', async () => {
    const workspaceId = 'review-verified-source';
    const init = await initialize(workspaceId);
    const command = (actionId: string, revision: number, workspaceRevision: number) => ({
      projectId,
      workspaceId,
      actionId,
      actor,
      channel: 'mcp' as const,
      expectedRevision: revision,
      expectedWorkspaceRevision: workspaceRevision,
      expectedRefHead: null,
    });
    const problem = await publishWorkspaceAuthoringAction(setup.db, {
      ...command('problem', 0, init.draft.revision),
      operations: [{ set: { path: 'prd', value: { summary: { problem: 'Slow reviews' } } } }],
      source: { quote: 'Reviews take us too long.' },
    });
    const saved = await publishWorkspaceAuthoringAction(setup.db, {
      ...command('outcome', 1, problem.draft.revision),
      operations: [{ set: { path: 'prd/summary/outcome', value: 'Fast reviews' } }],
      source: { quote: 'We want them done in a day.' },
    });
    const review = async (requestId: string) => {
      const reviewed = await prepareWorkspaceAuthoringReview({
        db: setup.db,
        projectId,
        workspaceId,
        requestId,
        actor,
        expectedRevision: 2,
        expectedWorkspaceRevision: saved.draft.revision,
        expectedRefHead: null,
        reason: 'Review the same Draft',
      });
      return schemaGaps(reviewed)
        .filter(({ code }) => code === 'REQUIRED_EVIDENCE_MISSING')
        .map(({ path }) => path);
    };
    const scope = { projectId, workspaceId };
    const offered = async () => (await readWorkspaceAuthoring(setup.db, scope)).fixedReview;

    expect(await review('before')).toEqual(
      expect.arrayContaining(['summary/problem', 'summary/outcome'])
    );
    const failed = await offered();
    expect(failed).toBeDefined();

    await confirmChangeSource(setup.db, { ...scope, actionId: 'problem' }, actor.id);
    expect(await offered()).toBeUndefined();

    const after = await review('after');
    expect(after).not.toContain('summary/problem');
    expect(after).toContain('summary/outcome');
    expect((await offered())?.snapshotId).not.toBe(failed?.snapshotId);
  });
  it('accepts provenance-required slots when a document source resolves inside the project', async () => {
    const workspaceId = 'review-evidence';
    const init = await initialize(workspaceId);
    const prd = {
      summary: {
        problem: 'Teams need a schema-backed PRD.',
        audience: 'Product collaborators',
        outcome: 'Candidates can be reviewed before commit.',
      },
      requirements: {
        review_gate: {
          title: 'Show validation before commit',
          priority: 'must',
          acceptance: ['Gaps stay separate from hard errors.'],
        },
      },
    };
    const saved = await publishWorkspaceAuthoringAction(setup.db, {
      projectId,
      workspaceId,
      actionId: 'edit',
      actor,
      channel: 'mcp',
      expectedRevision: 0,
      expectedWorkspaceRevision: init.draft.revision,
      expectedRefHead: null,
      operations: [{ set: { path: 'prd', value: prd } }],
    });
    const missing = await prepareWorkspaceAuthoringReview({
      db: setup.db,
      projectId,
      workspaceId,
      requestId: 'review-evidence-missing',
      actor,
      expectedRevision: 1,
      expectedWorkspaceRevision: saved.draft.revision,
      expectedRefHead: null,
    });
    const missingGaps = schemaGaps(missing);
    expect(missingGaps.some((gap) => gap.code === 'REQUIRED_EVIDENCE_MISSING')).toBe(true);
    expect(missing.view.transition.checks.validation.outcomes).toEqual(['failed']);

    const material = await createMaterial(setup.db, {
      project_id: projectId,
      source_type: 'document',
      title: 'prd.docx',
      content_text: 'Product collaborators need a schema-backed PRD.',
      content_hash: 'evidence-hash',
    });
    const state = saved.draft.workspace_state;
    if (!state) throw new Error('Workspace state missing');
    const sourceBundle = [
      {
        id: `material:${material.id}`,
        type: 'document',
        title: 'prd.docx',
        materialId: material.id,
        contentHash: material.content_hash,
      },
    ];
    const sourced = await updateDraft(
      setup.db,
      saved.draft.id,
      {
        workspace_state: {
          ...state,
          sourceBundle,
        },
      },
      saved.draft.revision
    );
    const reviewed = await prepareWorkspaceAuthoringReview({
      db: setup.db,
      projectId,
      workspaceId,
      requestId: 'review-evidence-bound',
      actor,
      expectedRevision: 1,
      expectedWorkspaceRevision: sourced.revision,
      expectedRefHead: null,
    });
    expect(schemaGaps(reviewed)).toEqual([]);
    expect(reviewed.view.transition.checks.validation.outcomes).toEqual(['passed']);
    const preparation = await getTransitionProposalPreparation(
      setup.db,
      reviewed.view.transitionId
    );
    expect(JSON.parse(preparation!.canonicalJson).sourceBundle).toEqual(sourceBundle);
  });
  it('freezes the full manifest through canonical Review, Decision and Commit', async () => {
    const init = await initialize('review');
    const saved = await publishWorkspaceAuthoringAction(setup.db, {
      projectId,
      workspaceId: 'review',
      actionId: 'full',
      actor,
      channel: 'manual',
      expectedRevision: 0,
      expectedWorkspaceRevision: init.draft.revision,
      expectedRefHead: null,
      operations: [{ set: { path: 'x', value: 1 } }, { set: { path: 'y', value: 2 } }],
    });
    const policy = structuredClone(REPOSITORY_STATE_POLICY.policy);
    policy.checks.replay = {
      issuers: { mode: 'any' },
      tools: { mode: 'any' },
      environments: { mode: 'any' },
    };
    await bindTransitionPolicy(setup.db, {
      projectId,
      refName: 'review',
      uri: 't3x://tests/authoring-policy',
      policy,
      actor,
    });
    const frozen = buildAuthoringPreparation(saved.draft.workspace_state!);
    const built = buildAuthoringEffect(frozen.ledger);
    const base = createYOpsState(frozen.ledger.base);
    const proposal = compileProposalDraft({
      draft: createHumanProposalDraft({ why: 'Save both fields' }),
      effect: built.effect,
      actor,
    });
    if (!proposal.ok) throw new Error('Compilation failed');
    const created = await materializeTransitionProposal({
      db: setup.db,
      projectId,
      workspaceId: 'review',
      workspaceRevision: saved.draft.revision,
      refName: 'review',
      refHead: null,
      requestKind: 'structured_yops',
      requestId: 'review',
      requestFacts: { operation: 'review' },
      preparationFacts: JSON.parse(JSON.stringify(frozen)),
      actor,
      base,
      result: built.result,
      effect: built.effect,
      proposal: proposal.proposal,
    });
    const id = created.membership.transitionId;
    const verified = await verifyTransition({
      db: setup.db,
      projectId,
      transitionId: id,
      requestId: 'verify',
      actor,
    });
    const decision = await decideTransition({
      db: setup.db,
      projectId,
      transitionId: id,
      requestId: 'decide',
      actor,
      outcome: 'accepted',
      precondition: verified.view.precondition,
    });
    const committed = await commitTransition({
      db: setup.db,
      projectId,
      transitionId: id,
      requestId: 'commit',
      actor,
      decisionDigest: decision.decisionDigest,
      expectedHead: null,
    });
    const graph = await resolveTransitionProposalGraph(setup.db, projectId, id);
    expect(JSON.parse(graph.preparation!.canonicalJson)).toEqual(frozen);
    const renewed = await findWorkspaceDraft(setup.db, projectId, 'review');
    expect(renewed?.status).toBe('editing');
    expect(renewed?.workspace_state?.authoringHistory).toEqual([
      expect.objectContaining({
        commitDigest: committed.commitDigest,
        preparationDigest: graph.preparation!.digest,
        compositionRevision: frozen.ledger.compositionRevision,
        basis: frozen.basis,
      }),
    ]);
    expect(renewed?.workspace_state?.authoringLedger).toMatchObject({
      base: { x: 1, y: 2 },
      compositionRevision: 0,
      actions: [],
    });
    expect(renewed?.workspace_state?.authoringBasis).toMatchObject({
      refName: 'review',
      refHead: committed.commitDigest,
    });
    const next = await publishWorkspaceAuthoringAction(setup.db, {
      projectId,
      workspaceId: 'review',
      actionId: 'after-commit',
      actor,
      channel: 'manual',
      expectedRevision: 0,
      expectedWorkspaceRevision: renewed!.revision,
      expectedRefHead: committed.commitDigest,
      operations: [{ set: { path: 'z', value: 3 } }],
    });
    expect(next.value.kind).toBe('published');
    const historical = await readCommitChanges(setup.db, projectId, committed.commitDigest);
    expect(historical).toMatchObject({ source: 'authoring', current: { x: 1, y: 2 } });
    expect(historical?.actions.map((item) => item.action.actionId)).toEqual(['full']);
    expect(historical?.actions[0]?.after).toEqual({ x: 1, y: 2 });
    expect(historical?.current).not.toHaveProperty('z');
    expect(
      buildAuthoringPreparation(next.draft.workspace_state!).ledger.actions.map((a) => a.actionId)
    ).toEqual(['after-commit']);
    expect(
      (
        await commitTransition({
          db: setup.db,
          projectId,
          transitionId: id,
          requestId: 'commit',
          actor,
          decisionDigest: decision.decisionDigest,
          expectedHead: null,
        })
      ).commitDigest
    ).toBe(committed.commitDigest);
  });
  it('reviews, commits and opens a change whose Effect still holds the old operations', async () => {
    const init = await initialize('old-operations');
    const operations = [{ set: { path: 'x', value: 1 } }, { set: { path: 'y', value: 2 } }];
    const saved = await publishWorkspaceAuthoringAction(setup.db, {
      projectId,
      workspaceId: 'old-operations',
      actionId: 'old',
      actor,
      channel: 'manual',
      expectedRevision: 0,
      expectedWorkspaceRevision: init.draft.revision,
      expectedRefHead: null,
      operations,
    });
    const policy = structuredClone(REPOSITORY_STATE_POLICY.policy);
    policy.checks.replay = {
      issuers: { mode: 'any' },
      tools: { mode: 'any' },
      environments: { mode: 'any' },
    };
    await bindTransitionPolicy(setup.db, {
      projectId,
      refName: 'old-operations',
      uri: 't3x://tests/authoring-policy',
      policy,
      actor,
    });
    const frozen = buildAuthoringPreparation(saved.draft.workspace_state!);
    const built = buildAuthoringEffect(frozen.ledger);
    // What was saved before the five words: the same States, and the old operations between them.
    const effect = parseEffect({
      ...built.effect,
      driver: { ...YOPS_MUTATION_DRIVER_REF },
      operations,
    });
    const proposal = compileProposalDraft({
      draft: createHumanProposalDraft({ why: 'Save both fields' }),
      effect,
      actor,
    });
    if (!proposal.ok) throw new Error('Compilation failed');
    const command = { db: setup.db, projectId, actor };
    const created = await materializeTransitionProposal({
      ...command,
      workspaceId: 'old-operations',
      workspaceRevision: saved.draft.revision,
      refName: 'old-operations',
      refHead: null,
      requestKind: 'structured_yops',
      requestId: 'old-review',
      requestFacts: { operation: 'review' },
      preparationFacts: JSON.parse(JSON.stringify(frozen)),
      base: createYOpsState(frozen.ledger.base),
      result: built.result,
      effect,
      proposal: proposal.proposal,
    });
    const transitionId = created.membership.transitionId;
    const verified = await verifyTransition({ ...command, transitionId, requestId: 'old-verify' });
    const decision = await decideTransition({
      ...command,
      transitionId,
      requestId: 'old-decide',
      outcome: 'accepted',
      precondition: verified.view.precondition,
    });
    const committed = await commitTransition({
      ...command,
      transitionId,
      requestId: 'old-commit',
      decisionDigest: decision.decisionDigest,
      expectedHead: null,
    });

    const changes = await readCommitChanges(setup.db, projectId, committed.commitDigest);
    expect(changes).toMatchObject({ source: 'authoring', current: { x: 1, y: 2 } });
    expect(changes?.actions.map((item) => item.action.actionId)).toEqual(['old']);

    // Other States are never taken for the same change.
    const other = { ...effect, result: { ...effect.result, digest: effect.base.digest } };
    expect(ledgerMakesEffect(frozen.ledger, effect)).toBe(true);
    expect(ledgerMakesEffect(frozen.ledger, other)).toBe(false);
    // The five words have to be exactly the ones of the saved edits.
    expect(
      ledgerMakesEffect(frozen.ledger, {
        ...built.effect,
        operations: [...built.effect.operations].reverse(),
      })
    ).toBe(false);
  });
  it('lets a human commit a Draft on an unprotected ref while machine actors still need a rule', async () => {
    const init = await initialize('unprotected');
    const saved = await publishWorkspaceAuthoringAction(setup.db, {
      projectId,
      workspaceId: 'unprotected',
      actionId: 'edit',
      actor,
      channel: 'manual',
      expectedRevision: 0,
      expectedWorkspaceRevision: init.draft.revision,
      expectedRefHead: null,
      operations: [{ set: { path: 'prd', value: { audience: 'operators' } } }],
    });
    const reviewed = await prepareWorkspaceAuthoringReview({
      db: setup.db,
      projectId,
      workspaceId: 'unprotected',
      requestId: 'unprotected-review',
      actor,
      expectedRevision: 1,
      expectedWorkspaceRevision: saved.draft.revision,
      expectedRefHead: null,
    });
    const precondition = reviewed.view.precondition;
    const policy = resolveApplicableTransitionPolicy({
      refPolicyBinding: UNPROTECTED_REF_POLICY,
      requestKind: 'structured_yops',
      preparationFacts: {
        ...buildAuthoringPreparation(saved.draft.workspace_state!),
        schemaReview: reviewed.schemaReview,
      } as never,
    });
    expect(precondition.policyDigest).toBe(policy.resource.digest);
    expect(policy.policy.authorization).toEqual(UNPROTECTED_REF_POLICY.policy.authorization);
    expect(policy.policy.checks.validation.requirement).toBe('required');
    expect(policy.policy.override.allowMissingValidation).toBe(false);
    await expect(
      decideTransition({
        db: setup.db,
        projectId,
        transitionId: reviewed.view.transitionId,
        requestId: 'agent-decide',
        actor: { kind: 'agent', id: 'agent:test' },
        outcome: 'accepted',
        precondition,
      })
    ).rejects.toBeInstanceOf(TransitionReviewStaleError);

    const decide = (outcome: 'accepted' | 'overridden', decisionReason?: string) =>
      decideWorkspaceTransition(setup.db, {
        projectId,
        workspaceId: 'unprotected',
        transitionId: reviewed.view.transitionId,
        actor,
        policyBinding: null,
        outcome,
        ...(decisionReason === undefined ? {} : { decisionReason }),
        precondition: {
          workspaceRevision: precondition.workspaceRevision,
          refHead: precondition.refHead,
          effectDigest: precondition.effectDigest,
          proposalDigest: precondition.proposalDigest,
          statementDigests: [...precondition.statementDigests],
          policyDigest: precondition.policyDigest!,
        },
      });
    await expect(decide('accepted')).rejects.toMatchObject({
      failures: [expect.objectContaining({ code: 'VALIDATION_FAILED', overrideable: false })],
    });
    // A broken rule of the schema has no exception, also not with a reason.
    await expect(decide('overridden', 'Ship the partial PRD')).rejects.toMatchObject({
      failures: [expect.objectContaining({ code: 'VALIDATION_FAILED' })],
    });
  });
  it('does not ask again about values an earlier commit already decided', async () => {
    const workspaceId = 'decided-values';
    const init = await initialize(workspaceId);
    const scope = { projectId, workspaceId };
    const review = async (requestId: string) => {
      const view = await readWorkspaceAuthoring(setup.db, scope);
      return prepareWorkspaceAuthoringReview({
        ...scope,
        db: setup.db,
        requestId,
        actor,
        expectedRevision: view.compositionRevision,
        expectedWorkspaceRevision: view.workspaceRevision,
        expectedRefHead: view.basis.refHead,
      });
    };
    const missing = (reviewed: Awaited<ReturnType<typeof review>>) =>
      schemaGaps(reviewed)
        .filter((gap) => gap.code === 'REQUIRED_EVIDENCE_MISSING')
        .map((gap) => gap.path)
        .sort();
    const summary = {
      problem: 'Slow setup',
      audience: 'Operators',
      outcome: 'Setup in 10 minutes',
    };
    const requirements = {
      guide: { title: 'Write a guide', priority: 'must', acceptance: ['It is online.'] },
    };
    await publishWorkspaceAuthoringAction(setup.db, {
      ...scope,
      actionId: 'first',
      actor,
      channel: 'mcp',
      expectedRevision: 0,
      expectedWorkspaceRevision: init.draft.revision,
      expectedRefHead: null,
      operations: [{ set: { path: 'prd', value: { summary, requirements } } }],
    });
    const first = await review('decided-first');
    const undecided = missing(first);
    expect(undecided).toContain('summary/problem');
    const { precondition } = first.view;
    const decided = await decideWorkspaceTransition(setup.db, {
      ...scope,
      transitionId: first.view.transitionId,
      actor,
      policyBinding: null,
      outcome: 'overridden',
      decisionReason: 'Known requirements without a source document',
      precondition: {
        workspaceRevision: precondition.workspaceRevision,
        refHead: precondition.refHead,
        effectDigest: precondition.effectDigest,
        proposalDigest: precondition.proposalDigest,
        statementDigests: [...precondition.statementDigests],
        policyDigest: precondition.policyDigest!,
      },
    });
    expect(decided.commit).toBeDefined();
    const stored = await findWorkspaceDraft(setup.db, projectId, workspaceId);
    expect(stored?.status).toBe('editing');
    expect(stored?.parent_commit_hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(stored?.workspace_state?.authoringBasis).toMatchObject({
      refHead: stored?.parent_commit_hash,
    });
    const renewed = await readWorkspaceAuthoring(setup.db, scope);
    await publishWorkspaceAuthoringAction(setup.db, {
      ...scope,
      actionId: 'second',
      actor,
      channel: 'mcp',
      expectedRevision: 0,
      expectedWorkspaceRevision: renewed.workspaceRevision,
      expectedRefHead: renewed.basis.refHead,
      operations: [{ set: { path: 'prd/summary/problem', value: 'Setup is slow and unclear' } }],
    });
    expect(missing(await review('decided-second'))).toEqual(['summary/problem']);
  });
});
