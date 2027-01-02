import { randomUUID } from 'node:crypto';
import { WorkspaceAssistantEventSchema } from '@t3x-dev/api-client';
import {
  generationValueAtPath,
  type LLMPrompt,
  type NativeYValue,
  resolveNativeYOpsPath,
  yopsPlaceOfPath,
} from '@t3x-dev/core';
import {
  addPullRequestActivity,
  createMaterial,
  createPullRequest,
  findMaterialsByProject,
  findTurnsByConversation,
  findWorkspaceDraft,
  getTransitionRefHead,
  insertBranch,
  insertConversation,
  insertProject,
  insertTurn,
  resolveTransitionProposalGraph,
  saveMaterialFile,
  transactWorkspaceAuthoring,
  updatePullRequest,
  upsertWorkspaceDraft,
  upsertYSchemaArtifactVersion,
} from '@t3x-dev/storage';
import { normalizeYSchemaObject, sha256CompositionValue } from '@t3x-dev/yschema';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readCommitChanges } from '../lib/commit-changes';
import { removeCommittedWords } from '../lib/request-note-removal';
import { extraSchemaEcosystemStarters } from '../lib/schema-ecosystem-extra-starters';
import { parseSourceAttachment } from '../lib/source-attachments';
import { explanationInstructions } from '../lib/workspace-assistant/tool-policy';
import {
  initializeWorkspaceAuthoring,
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
} from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import {
  previewWorkspaceGeneration,
  publishWorkspaceGeneration,
} from '../lib/workspace-generation-publication';
import { decideWorkspaceTransition } from '../lib/workspace-transition';
import { workspaceAssistantRoutes } from '../routes/workspace-assistant.openapi';
import { pdfWithPages } from './fixtures/pdf';
import { placesHolding } from './helpers/places-holding';
import { setupTestDB } from './setup';

const explains = ({ messages }: LLMPrompt) =>
  messages.at(-1)?.content === explanationInstructions.proposal;
// Only provider responses are scripted. Conversation storage, context, tools,
// governed generation, previews, replay and publication all run normally.
const runtime = vi.hoisted(() => ({
  db: null as unknown,
  generateWithTools: vi.fn(),
  generateStructured: vi.fn(),
  generate: vi.fn(),
  parseUrl: vi.fn(),
}));
vi.mock('../lib/import', async (original) => ({
  ...(await original<typeof import('../lib/import')>()),
  parseUrl: runtime.parseUrl,
}));
vi.mock('../lib/provider-resolver', () => ({
  resolveProviderAndModel: async () => ({
    ok: true,
    providerId: 'test',
    model: 'test',
    provider: {
      id: 'test',
      generateWithTools: runtime.generateWithTools,
      generateStructured: runtime.generateStructured,
      generate: runtime.generate,
    },
  }),
}));
vi.mock('../lib/db', () => ({ getDB: async () => runtime.db }));
const actor = { kind: 'human' as const, id: 'human:local-user' };
const app = new Hono().route('/', workspaceAssistantRoutes);
const title = '设计初稿';
const background = '本系统可以帮住用户在离线时查看项目。';
const path = 'content/trees/[key=spec]/children/[key=thesis]/slots/background';
const tree = (
  key: string,
  slots: Record<string, NativeYValue> = {},
  children: NativeYValue[] = []
) => ({
  key,
  slots,
  children,
});
const service = 'content/trees/[key=spec]/children/[key=service]/slots';
const timeout = service + '/timeout';
const heading = service + '/title';
const features = 'content/trees/[key=spec]/children/[key=features]/children';
const usage = { inputTokens: 5, outputTokens: 1 };
type Step = { name: string; input: Record<string, unknown> };
const proposal = (instruction: string, onlyPaths?: string[], previewOnly = false): Step => ({
  name: 'requestProposal',
  input: { instruction, onlyPaths, previewOnly },
});
const readAction = (actionId: string): Step => ({ name: 'readAction', input: { actionId } });
const set = (path: string, value: string | number) => ({ set: { path, value } });
/** The same edit as the Draft keeps it. */
const savedStep = (path: string, to: string | number) =>
  expect.objectContaining({ set: yopsPlaceOfPath(path), to });
const fixtureSchema = (requireOwner: boolean) =>
  normalizeYSchemaObject({
    yschema: '0.1',
    name: 'team/spec',
    version: requireOwner ? '1.0.1' : '1.0.0',
    strict: true,
    nodes: {
      thesis: { slots: { background: { type: 'string' }, abstract: { type: 'string' } } },
      service: {
        slots: {
          title: { type: 'string' },
          timeout: { type: 'number', description: 'Timeout in seconds' },
        },
      },
      features: {
        repeated: true,
        slots: {
          title: { type: 'string' },
          description: { type: 'string' },
          owner: { type: 'string' },
        },
        requiredSlots: requireOwner ? ['title', 'owner'] : ['title'],
      },
    },
    relationTypes: {},
    rules: [],
  });
const weekly = normalizeYSchemaObject({
  yschema: '0.1',
  name: 'team/weekly-goals',
  version: '1.0.0',
  nodes: extraSchemaEcosystemStarters.find((s) => s.canonicalName === 't3x/weekly-goals')!
    .contribution.nodes,
});
const sourced = structuredClone(fixtureSchema(false));
sourced.name = 'team/sourced-spec';
sourced.nodes.thesis!.slots!.background!.provenanceRequired = true;
sourced.nodes.thesis!.slots!.abstract!.provenanceRequired = true;
describe('Workspace conversation', () => {
  // Origins claimed by the scripted proposal, one group per operation when several are given.
  let origins: string[] = ['inferred'];
  let cited: unknown[] = [];
  let setup: Awaited<ReturnType<typeof setupTestDB>>;
  let projectId: string;
  beforeAll(async () => {
    setup = await setupTestDB();
    const { db } = setup;
    runtime.db = db;
    projectId = (await insertProject(db, { name: 'Synthetic workspace' })).projectId;
    await insertBranch(db, { projectId, name: 'main' });
    for (const schema of [fixtureSchema(false), fixtureSchema(true), weekly, sourced]) {
      const id = schema === weekly ? 'weekly' : schema === sourced ? 'sourced' : 'spec';
      const manifest = {
        apiVersion: 't3x.dev/yschema-blueprint/v1',
        schema,
        license: 'MIT',
        registry: {
          schemaHash: await sha256CompositionValue(schema),
          renderPlan: [],
          originsByPath: {},
        },
      };
      await upsertYSchemaArtifactVersion(db, {
        artifact_id: id,
        artifact_version_id: id + '-' + schema.version,
        canonical_name: schema.name,
        version: String(schema.version),
        family: 'open',
        kind: 'schema',
        visibility: 'private',
        owner_project_id: projectId,
        status: 'published',
        manifest_json: manifest,
        artifact_hash: await sha256CompositionValue(manifest),
        path_count: Object.keys(schema.nodes).length,
        provides: [],
        requires: [],
      });
    }
  });
  afterAll(async () => setup?.cleanup());
  async function fixture(
    requireOwner: boolean | 'weekly' | 'sourced' | 'empty' | 'no-schema' = false,
    inProject = projectId
  ) {
    const { db } = setup;
    const schema =
      requireOwner === 'weekly'
        ? weekly
        : requireOwner === 'sourced'
          ? sourced
          : fixtureSchema(requireOwner === true);
    const workspaceId = randomUUID();
    const scope = { projectId: inProject, workspaceId };
    await upsertWorkspaceDraft(db, {
      project_id: inProject,
      workspace_id: workspaceId,
      title: 'Synthetic',
      target_branch: 'main',
      workspace_state: {
        targetBranch: 'main',
        schemaBindings:
          requireOwner === 'empty' || requireOwner === 'no-schema'
            ? []
            : [
                {
                  canonicalName: schema.name,
                  version: schema.version,
                  mode: 'pinned',
                  ...(schema === weekly ? { rootKey: 'candidate' } : {}),
                  ...(schema === sourced ? { rootKey: 'spec' } : {}),
                },
              ],
      },
    });
    const opened = await initializeWorkspaceAuthoring(db, {
      ...scope,
      actionId: 'init',
      actor,
      expectedWorkspaceRevision: 1,
      expectedRefHead: null,
    });
    const content = {
      trees: [
        tree('spec', {}, [
          tree('thesis', { background, abstract: '本系统可以帮住研究人员。' }),
          tree('service', { title, timeout: 30 }),
          tree('features'),
        ]),
      ],
      relations: [],
    };
    if (schema !== weekly && requireOwner !== 'empty')
      await publishWorkspaceAuthoringAction(db, {
        ...scope,
        actor,
        channel: 'mcp',
        actionId: 'fixture',
        reason: 'Initial document before this conversation',
        expectedRevision: 0,
        expectedWorkspaceRevision: opened.draft.revision,
        expectedRefHead: null,
        operations: [
          { set: { path: 'domain', value: 't3x.dev/semantic-content' } },
          { set: { path: 'version', value: 1 } },
          { set: { path: 'content', value: content } },
        ],
      });
    const { conversationId } = await insertConversation(db, {
      projectId: inProject,
      title: 'Test',
    });
    const view = () => readWorkspaceAuthoring(db, scope);
    return async function ask(
      content: string,
      steps: Step[],
      operations: unknown[] = [],
      selection?: Record<string, unknown>,
      terminal: 'done' | 'error' = 'done'
    ) {
      const before = await view();
      const { turnHash } = await insertTurn(db, {
        projectId: inProject,
        conversationId,
        role: 'user',
        content,
      });
      const calls: LLMPrompt[] = [];
      let explained: LLMPrompt | undefined;
      runtime.generateWithTools.mockReset().mockImplementation(async (prompt: LLMPrompt) => {
        explained = explains(prompt) ? structuredClone(prompt) : undefined;
        return {
          tool_calls: [],
          text: explained ? '已生成候选。' : 'Nothing was changed.',
          usage,
        };
      });
      for (const [i, step] of steps.entries())
        runtime.generateWithTools.mockImplementationOnce(async (prompt: LLMPrompt) => {
          calls.push(structuredClone(prompt));
          return { tool_calls: [{ ...step, id: 'step' + i }], usage };
        });
      runtime.generateStructured.mockReset().mockResolvedValue({
        data: {
          schema: 't3x.dev/proposal-generation-draft/v1',
          version: 1,
          posture: 'guided',
          intent: { mode: 'unspecified' },
          rationale: { mode: 'unspecified' },
          changes: origins.map((claimedOrigin, index) => ({
            id: 'edit' + (index || ''),
            operations: origins.length > 1 ? [operations[index]] : operations,
            claimedOrigin,
            evidencePointers: cited,
            basisPointers: [],
            assumptions: [],
            reason: 'Update requested fields',
            challenges: [],
          })),
          warnings: [],
        },
        usage,
      });
      runtime.generate.mockReset();
      const response = await app.request(
        '/v1/projects/' +
          inProject +
          '/workspaces/' +
          workspaceId +
          '/source-chat/assistant/stream',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            request_id: randomUUID(),
            conversation_id: conversationId,
            user_turn_hash: turnHash,
            if_revision: before.workspaceRevision,
            provider: 'test',
            model: 'test',
            allow_proposal: true,
            posture: 'guided',
            ...selection,
          }),
        }
      );
      const body = await response.text();
      expect(response.status, body.slice(0, 450)).toBe(200);
      const events = body
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => JSON.parse(line.slice(6)));
      for (const event of events) WorkspaceAssistantEventSchema.parse(event);
      const ops = events.filter((e) => e.type === 'operation' && e.status === 'completed');
      const candidate = ops.findLast((e) => e.name === 'requestProposal')?.result;
      const reply = events.at(-1);
      expect(reply?.type, JSON.stringify(reply)).toBe(terminal);
      if (terminal === 'error')
        expect(events.some((event) => event.type === 'proposal_ready')).toBe(false);
      const context = JSON.parse(
        String(calls[0]!.messages[0]!.content).split('\n').slice(1).join('\n')
      );
      let actionId: string | undefined;
      let preview: Awaited<ReturnType<typeof previewWorkspaceGeneration>> | undefined;
      if (candidate?.transitionId) {
        const publication = {
          ...scope,
          db,
          actor,
          requestId: 'compose:' + candidate.transitionId,
          transitionId: candidate.transitionId,
        };
        preview = await previewWorkspaceGeneration(publication);
        if (!candidate.previewOnly) {
          const saved = await publishWorkspaceGeneration(publication);
          expect(saved.value.kind).toBe('published');
          actionId = publication.requestId;
        }
      }
      const after = await view();
      return {
        scope,
        conversationId,
        before,
        after,
        candidate,
        reply,
        ops,
        preview,
        actionId,
        context,
        calls,
        turnHash,
      };
    };
  }
  const rich = { message_format: 'rich-v1' };
  const show = (input: Record<string, unknown>): Step => ({
    name: 'presentWorkspace',
    input: {
      message: 'Inspect this value.',
      format: 'preview',
      target: 'field',
      path: timeout,
      ...input,
    },
  });

  it('keeps read values in the model continuation and out of rich events and history', async () => {
    const ask = await fixture();
    const { calls, ops, reply, conversationId } = await ask(
      'Read the timeout and show its field.',
      [{ name: 'readStructure', input: { path: timeout } }, show({})],
      [],
      rich
    );
    const continuation = calls[1]?.messages.at(-1)?.content;
    const read = Array.isArray(continuation) && continuation[0];
    if (!read || read.type !== 'tool_result' || typeof read.content !== 'string')
      throw new Error('Missing model context for the second step');
    expect(JSON.parse(read.content)).toMatchObject({
      path: timeout,
      value: 30,
    });
    expect(ops[0]).toMatchObject({ name: 'readStructure', status: 'completed' });
    expect(ops[0]).not.toHaveProperty('result');
    expect(reply.richMessage.block.target).toEqual({ kind: 'field', path: timeout });
    const saved = await findTurnsByConversation(setup.db, { conversationId, order: 'asc' });
    const transcript = JSON.parse(saved.at(-1)?.ringsJson ?? '{}').workspace_assistant;
    expect(transcript.operations).toEqual(ops);
    expect(transcript.operations[0]).not.toHaveProperty('result');
  });

  const write = (edits: unknown[], more = {}): Step => ({
    name: 'requestProposal',
    input: { instruction: 'Edit', edits, ...more },
  });

  it('checks and proposes the edit that the assistant wrote, without a second model', async () => {
    const ask = await fixture();
    const edit = {
      operations: [set(timeout, 45)],
      quotes: ['to 45  seconds'],
      reason: 'You asked for 45.',
    };
    const { candidate, preview, calls } = await ask(
      'Set the timeout to 45 seconds.',
      [
        // A wrong path, then words that nobody wrote, then the right edit.
        write([{ ...edit, operations: [set(`${service}/nothing`, 45)] }]),
        write([{ ...edit, quotes: ['forty-five'] }]),
        write([edit]),
      ],
      [],
      rich
    );
    expect(runtime.generateStructured).not.toHaveBeenCalled();
    const results = JSON.stringify(calls.slice(1).map((prompt) => prompt.messages.at(-1)));
    expect(results).toContain('not_proposed');
    expect(results).toContain('These words are in none of the sources');
    expect(candidate).toMatchObject({ status: 'candidate' });
    expect(JSON.stringify(preview?.cards)).toContain('"timeout":45');
    // The quote is kept as the user wrote it.
    expect(JSON.stringify(preview?.generation)).toContain('to 45 seconds');
  });

  it('quotes the source, keeps an open proposal and names what it would lose', async () => {
    const ask = await fixture();
    const first = await ask(
      'Set the timeout to 45 seconds.',
      [write([{ operations: [set(timeout, 45)], quotes: ['45'], reason: 'You asked for 45.' }])],
      [],
      rich
    );
    expect(first.candidate).toMatchObject({ status: 'candidate' });
    expect(JSON.stringify(first.preview?.generation)).toContain('source_backed');
    expect(first.preview?.cards).toHaveLength(1);

    const item = (key: string) => ({
      append: { path: features, value: tree(key, { title: key }) },
    });
    const added = { operations: [item('search')], reason: 'You asked for a search feature.' };
    const second = await ask(
      'Also add a feature for search.',
      [
        write([added]),
        write([{ operations: [set(timeout, 45)], reason: 'Kept from before.' }, added]),
      ],
      [],
      rich
    );
    expect(JSON.stringify(second.ops)).toContain('openProposal also changes');
    expect(second.candidate).toMatchObject({ status: 'candidate' });
    expect(JSON.stringify(second.preview?.cards)).toContain('"timeout":45');
    expect(JSON.stringify(second.preview?.cards)).toContain('search');
    expect(runtime.generateStructured).not.toHaveBeenCalled();
  });

  it('changes and adds values in a project without a schema, and binds none', async () => {
    const ask = await fixture('no-schema');
    const { candidate, scope, context } = await ask(
      'Set the timeout to 45 and keep a list of contacts.',
      [
        write([
          { operations: [set(timeout, 45)], reason: 'You asked for 45.' },
          // No schema, so a new part of any name may stand beside the others.
          {
            operations: [
              { append: { path: 'content/trees', value: tree('contacts', { owner: 'Sam' }) } },
            ],
            reason: 'You asked for contacts.',
          },
        ]),
      ],
      [],
      rich
    );
    expect(context.schema).toBeUndefined();
    await publishWorkspaceGeneration({
      ...scope,
      db: setup.db,
      actor,
      requestId: 'compose:' + candidate.transitionId,
      transitionId: candidate.transitionId,
    });
    const { current } = await readWorkspaceAuthoring(setup.db, scope);
    expect(generationValueAtPath(current, timeout)).toBe(45);
    expect(generationValueAtPath(current, 'content/trees/[key=contacts]/slots/owner')).toBe('Sam');
    const draft = await findWorkspaceDraft(setup.db, scope.projectId, scope.workspaceId);
    expect(draft?.workspace_state?.schemaBindings).toEqual([]);
  });

  it('offers the first commit on main itself, because a pull request has nothing to compare with', async () => {
    const ask = await fixture();
    const { reply, conversationId } = await ask(
      'Open a pull request.',
      [
        {
          name: 'prepareCommit',
          input: { message: 'Press the button.', title: 'First values', pullRequest: true },
        },
      ],
      [],
      rich
    );
    expect(reply.richMessage.block).toMatchObject({ kind: 'draft_commit', pullRequest: false });
    const saved = await findTurnsByConversation(setup.db, { conversationId, order: 'asc' });
    expect(JSON.stringify(saved)).toContain('This is the first commit');
  });

  it('moves an item of a list that it names by a field', async () => {
    const ask = await fixture('no-schema');
    const list = `/${service}/steps`;
    const change = async (operation: unknown) => {
      const { candidate, scope } = await ask(
        'Change the steps.',
        [write([{ operations: [operation], reason: 'You asked for it.' }])],
        [],
        rich
      );
      await publishWorkspaceGeneration({
        ...scope,
        db: setup.db,
        actor,
        requestId: 'compose:' + candidate.transitionId,
        transitionId: candidate.transitionId,
      });
      return readWorkspaceAuthoring(setup.db, scope);
    };
    await change({ add: [{ id: 'a' }, { id: 'b' }], in: `/${service}`, name: 'steps' });
    const { current } = await change({ move: `${list}/[id=b]`, before: `${list}/[id=a]` });
    expect(generationValueAtPath(current, `${service}/steps`)).toEqual([{ id: 'b' }, { id: 'a' }]);
  });

  it('renames an item that the same edit adds', async () => {
    const ask = await fixture();
    const { candidate, scope } = await ask(
      'Add search, then call it find.',
      [
        write([
          {
            operations: [
              { add: tree('search', { title: 'search' }), in: `/${features}` },
              { rename: `/${features}/[key=search]`, to: 'find' },
            ],
            reason: 'You asked for the name.',
          },
        ]),
      ],
      [],
      rich
    );
    await publishWorkspaceGeneration({
      ...scope,
      db: setup.db,
      actor,
      requestId: 'compose:' + candidate.transitionId,
      transitionId: candidate.transitionId,
    });
    const { current } = await readWorkspaceAuthoring(setup.db, scope);
    expect(generationValueAtPath(current, `${features}/[key=find]/slots/title`)).toBe('search');
    expect(generationValueAtPath(current, `${features}/[key=search]`)).toBeUndefined();
  });

  it('persists the same version-bound display as the completed stream and never saves a display', async () => {
    const ask = await fixture();
    const { reply, scope, before, after, conversationId, context } = await ask(
      'What is the timeout?',
      [show({})],
      [],
      { ...rich, display_paths: [timeout, timeout, 'not/a/field'] }
    );
    expect(context.displayPaths).toEqual([timeout]);
    expect(reply.richMessage).toEqual({
      version: 1,
      ...scope,
      workspaceRevision: before.workspaceRevision,
      compositionRevision: before.compositionRevision,
      baseDigest: before.basis.baseDigest,
      refHead: before.basis.refHead,
      contentEpoch: before.basis.contentEpoch,
      block: { kind: 'display', format: 'preview', target: { kind: 'field', path: timeout } },
    });
    expect(reply.content).toBe('Inspect this value.');
    const saved = await findTurnsByConversation(setup.db, { conversationId, order: 'asc' });
    const transcript = JSON.parse(saved.at(-1)?.ringsJson ?? '{}').workspace_assistant;
    expect(transcript.richMessage).toEqual(reply.richMessage);
    expect(after.current).toEqual(before.current);
    expect(after.pendingCandidates).toEqual([]);
    expect(runtime.generateWithTools).toHaveBeenCalledOnce();
    const next = await ask(
      'Compare the changes.',
      [
        {
          name: 'presentWorkspace',
          input: {
            message: 'Compare with the base.',
            format: 'tool',
            target: 'changes',
          },
        },
      ],
      [],
      rich
    );
    expect(next.reply.richMessage.block).toEqual({
      kind: 'display',
      format: 'tool',
      target: { kind: 'changes' },
    });
  });

  it('rejects forged controls, foreign actions and unknown fields without replacing the target', async () => {
    const ask = await fixture();
    for (const input of [
      { path: 'missing/value' },
      { target: 'action', actionId: 'foreign', path: undefined },
    ]) {
      const result = await ask('Inspect', [show(input)], [], rich);
      expect(result.reply.richMessage.block).toBeUndefined();
      expect(result.reply.content).toMatch(/unavailable/);
    }
    for (const input of [{ target: 'commit' }, { receipt: 'saved' }, { onClick: 'run()' }]) {
      const result = await ask('Inspect', [show(input)], [], rich);
      expect(result.after.current).toEqual(result.before.current);
      expect(result.ops).toMatchObject([{ result: { status: 'invalid_input' } }]);
      expect(result.reply.richMessage.block).toBeUndefined();
      expect(result.reply.content).toBe('Nothing was changed.');
    }
    expect((await ask('Open', [show({})])).ops).toEqual([]);
    expect(runtime.generateStructured).not.toHaveBeenCalled();
  });

  it('asks once, forces a preview even if the model asks to apply, and reuses the explicit publication', async () => {
    const ask = await fixture();
    const question = { question: 'How many seconds?', options: ['60', '90'] };
    const first = await ask(
      'Change the timeout',
      [{ name: 'askClarification', input: question }],
      [],
      rich
    );
    expect(first.reply.richMessage.block).toEqual({ kind: 'input', question });
    const result = await ask(
      '90',
      [proposal('Set timeout to 90', [timeout], false)],
      [set(timeout, 90)],
      rich
    );
    expect(result.candidate.previewOnly).toBe(true);
    // One text-only reply explains the candidate. It cannot create another one.
    expect(runtime.generateWithTools).toHaveBeenCalledTimes(2);
    expect(result.reply).toMatchObject({
      reason: 'awaiting_confirmation',
      content: '已生成候选。',
    });
    expect(result.reply.richMessage.block).toEqual({
      kind: 'proposal',
      transitionId: result.candidate.transitionId,
      operationId: result.ops[0].operationId,
    });
    expect(result.preview?.cards.length).toBeGreaterThan(0);
    expect(result.after.current).toEqual(result.before.current);
    const request = {
      ...result.scope,
      db: setup.db,
      actor,
      requestId: 'compose:' + result.candidate.transitionId,
      transitionId: result.candidate.transitionId,
    };
    const saved = await publishWorkspaceGeneration(request);
    expect(saved.value.kind).toBe('published');
    expect((await publishWorkspaceGeneration(request)).value.kind).toBe('reused');
    expect((await readWorkspaceAuthoring(setup.db, result.scope)).compositionRevision).toBe(
      result.before.compositionRevision + 1
    );
  });

  it('stops at a verified no-op without asking the model for a different edit', async () => {
    const ask = await fixture();
    const result = await ask(
      '超时改成30秒',
      [proposal('Set timeout to 30', [timeout])],
      [set(timeout, 30)]
    );
    expect(result.candidate.status).toBe('no_change');
    expect(result.reply.content).toMatch(/did not change|No Draft changes/);
    expect(result.after.current).toEqual(result.before.current);
    expect(result.after.pendingCandidates).toEqual([]);
    expect(runtime.generateWithTools).toHaveBeenCalledOnce();
    expect(runtime.generate).not.toHaveBeenCalled();
  });
  const root = 'content/trees/[key=candidate]';
  const listTitle = root + '/children/[key=list]/slots/title';
  const items = root + '/children/[key=items]/children';
  const goal = tree('trial', { goal: '完成测试', done: false });
  const initialContent = {
    trees: [tree('candidate', {}, [tree('list', { title: '测试周' }), tree('items', {}, [goal])])],
    relations: [],
  };
  const initialGoals = [
    { append: { path: 'content/trees', value: tree('candidate') } },
    { append: { path: root + '/children', value: tree('list', { title: '测试周' }) } },
    { append: { path: root + '/children', value: tree('items') } },
    { append: { path: items, value: goal } },
  ];
  const inlineGoals = [{ set: { path: 'content', value: initialContent } }];
  const splitGoals = [
    set('domain', 't3x.dev/semantic-content'),
    set('version', 1),
    { set: { path: 'content', value: { trees: [], relations: [] } } },
    initialGoals[0],
    { append: { path: root + '/children', value: tree('list') } },
    set(listTitle, '测试周'),
    ...initialGoals.slice(2),
  ];
  it.each([
    { surface: 'classic', operations: inlineGoals, style: 'inline tree' },
    { surface: 'shell', operations: initialGoals, style: 'appends' },
    { surface: 'shell', operations: splitGoals, style: 'explicit setup and slot writes' },
  ])('creates the first scoped Weekly goals proposal in $surface with $style', async ({
    surface,
    operations,
  }) => {
    const ask = await fixture('weekly');
    const result = await ask(
      '创建任意内容用于测试',
      [proposal('Create a sample weekly list with one test goal.', [listTitle, items])],
      operations,
      surface === 'shell' ? rich : undefined
    );
    expect(result.before.current).toEqual({});
    expect(result.candidate.status).toBe('candidate');
    expect(result.preview?.cards.length).toBeGreaterThan(0);
    if (surface === 'shell') {
      expect(result.reply.richMessage.block.kind).toBe('proposal');
      expect(result.after.current).toEqual({});
      const saved = await publishWorkspaceGeneration({
        ...result.scope,
        db: setup.db,
        actor,
        requestId: 'apply:' + result.candidate.transitionId,
        transitionId: result.candidate.transitionId,
      });
      expect(saved.value.kind).toBe('published');
    }
    const view = await readWorkspaceAuthoring(setup.db, result.scope);
    expect(view.compositionRevision).toBe(1);
    expect(view.current).toEqual({
      domain: 't3x.dev/semantic-content',
      version: 1,
      content: initialContent,
    });
    const review = await prepareWorkspaceAuthoringReview({
      ...result.scope,
      db: setup.db,
      actor,
      requestId: randomUUID(),
      expectedWorkspaceRevision: view.workspaceRevision,
      expectedRevision: view.compositionRevision,
      expectedRefHead: view.basis.refHead,
    });
    expect(review.view.transition.checks.validation.outcomes).toEqual(['passed']);
  });
  it.each([
    { style: 'inline tree', operations: inlineGoals },
    { style: 'appends', operations: initialGoals },
    { style: 'separate slot write', operations: splitGoals },
  ])('rejects an unrequested title inside first-use setup with $style', async ({ operations }) => {
    const ask = await fixture('weekly');
    const result = await ask(
      '只创建一条目标',
      [proposal('Add one goal only', [items])],
      operations,
      rich
    );
    expect(result.candidate.status).toBe('blocked');
    expect(result.reply.content).toContain('exceeded the requested scope');
    expect(result.after.current).toEqual({});
    expect(result.after.pendingCandidates).toEqual([]);
  });
  it('does not reuse first-write setup to replace an existing Weekly goals document', async () => {
    const ask = await fixture('weekly');
    const first = await ask(
      '创建周目标',
      [proposal('Start the weekly list.', [listTitle, items])],
      initialGoals
    );
    expect(first.after.compositionRevision).toBe(1);
    const replacement = structuredClone(initialContent);
    replacement.trees[0]!.children = [tree('list', { title: '第二周' }), tree('items', {}, [goal])];
    const next = await ask(
      '标题改为第二周',
      [proposal('Change the title only.', [listTitle])],
      [{ set: '/content', to: replacement }],
      rich
    );
    expect(next.candidate.status).toBe('blocked');
    expect(next.reply.content).toContain('exceeded the requested scope');
    expect(next.after.current).toEqual(first.after.current);
    expect(next.after.pendingCandidates).toEqual([]);
  });
  it('rejects an additional generated edit beyond the requested title', async () => {
    const ask = await fixture();
    const attempt = await ask(
      '保留超时，只改标题',
      [proposal('Only change the service title. Do not modify timeout.', [heading])],
      [set(heading, 'Updated'), set(timeout, 5)]
    );
    expect(attempt.after.current).toEqual(attempt.before.current);
    expect(attempt.candidate.status).toBe('blocked');
    expect(attempt.after.pendingCandidates).toEqual([]);
    expect(attempt.reply.content).toContain('No candidate was saved');
    expect(runtime.generate).not.toHaveBeenCalled();
  });
  it('defaults an omitted scope to the selected value without silently widening or pinning future edits', async () => {
    const ask = await fixture();
    const selection = { selected_path: path };
    const fix = set(path, background.replace('帮住', '帮助'));
    const unsafe = await ask(
      '直接改草稿，只修错别字',
      [proposal('Correct typos in the draft')],
      [
        set(path.replace('background', 'abstract'), '本系统可以帮助研究人员。'),
        fix,
        set(heading, '设计草案'),
      ],
      selection
    );
    expect(unsafe.candidate.status).toBe('blocked');
    expect(unsafe.after.current).toEqual(unsafe.before.current);
    expect(unsafe.after.pendingCandidates).toEqual([]);
    const focused = await ask(
      '只修这里',
      [
        { name: 'readStructure', input: { path: path.slice(0, path.lastIndexOf('/')) } },
        proposal('Correct the selection'),
      ],
      [fix],
      selection
    );
    expect(focused.ops[0].result).toMatchObject({
      currentTarget: { path, state: 'present' },
      value: { background, abstract: '本系统可以帮住研究人员。' },
    });
    expect(focused.after.selected?.action.operations).toEqual([
      savedStep(fix.set.path, fix.set.value),
    ]);
    const other = await ask(
      '这次只改服务标题，叫新版服务。',
      [proposal('Set the service title to 新版服务', [heading])],
      [set(heading, '新版服务')],
      selection
    );
    expect(other.after.selected?.action.operations).toEqual([savedStep(heading, '新版服务')]);
  });
  it('keeps an attempted rollback across a later edit in preview even when the model skipped history', async () => {
    const ask = await fixture();
    const first = await ask(
      '设置标题和超时',
      [proposal('Update both')],
      [set(timeout, 60), set(heading, '新版服务')]
    );
    const later = await ask('超时改成 90 秒', [proposal('Set timeout')], [set(timeout, 90)]);
    const unsafe = await ask(
      '撤掉第一轮，保留现在的超时',
      [proposal('Restore the original values')],
      [set(timeout, 30), set(heading, title)]
    );
    expect(unsafe.candidate.previewOnly).toBe(true);
    expect(unsafe.candidate.warnings).toContainEqual(expect.stringContaining('later edit'));
    expect(unsafe.after.current).toEqual(later.after.current);
    expect(unsafe.after.compositionRevision).toBe(3);
    const parent = await ask(
      '只撤回第一轮的标题',
      [proposal('Restore the original service values')],
      [{ set: { path: service, value: { title, timeout: 30 } } }]
    );
    expect(parent.candidate.previewOnly).toBe(true);
    expect(parent.after.current).toEqual(later.after.current);
    const fresh = await ask(
      '调整到 120 秒',
      [proposal('Set the timeout to 120')],
      [set(timeout, 120)]
    );
    expect(fresh.candidate.previewOnly).toBeUndefined();
    expect(fresh.after.compositionRevision).toBe(4);
    expect(unsafe.context.recentActivity).toContainEqual(
      expect.objectContaining({
        actionId: first.actionId,
        fields: expect.arrayContaining([
          { path: timeout, before: 30, after: 60, current: 90, changedSince: true },
        ]),
      })
    );
  });
  it('exposes a missing selection and never silently targets a different paragraph', async () => {
    const ask = await fixture();
    const selection = { selected_path: path.replace('background', 'deleted') };
    const question = { question: '原选段已不存在，要修改哪一段？', options: ['背景', '摘要'] };
    const clarification = await ask(
      '改一改这段',
      [{ name: 'askClarification', input: question }],
      [],
      selection
    );
    expect(clarification.context.currentTarget).toEqual({
      path: selection.selected_path,
      state: 'unavailable',
    });
    expect(clarification.reply.reason).toBe('awaiting_answer');
    expect(clarification.after.current).toEqual(clarification.before.current);
    const unsafe = await ask(
      '就改这里',
      [proposal('Guess the paragraph')],
      [set(path, 'Overwritten')],
      selection
    );
    expect(unsafe.candidate.status).toBe('blocked');
    expect(runtime.generateStructured).not.toHaveBeenCalled();
    expect(unsafe.after.current).toEqual(clarification.before.current);
    expect(unsafe.after.pendingCandidates).toEqual([]);
  });
  it('removes the words of a chat edit from everything but the chat itself', async () => {
    const own = await insertProject(setup.db, { name: 'Words' });
    await insertBranch(setup.db, { projectId: own.projectId, name: 'main' });
    const ask = await fixture('no-schema', own.projectId);
    const secret = 'pelican forty-five';
    const { scope, candidate } = await ask(
      `Hello, please use ${secret} seconds for the timeout`,
      [write([{ operations: [set(timeout, 45)], quotes: [secret], reason: 'Because asked.' }])],
      [],
      rich
    );
    const { db } = setup;
    await publishWorkspaceGeneration({
      ...scope,
      db,
      actor,
      requestId: 'compose:words',
      transitionId: candidate.transitionId,
    });
    const view = await readWorkspaceAuthoring(db, scope);
    const prepared = await prepareWorkspaceAuthoringReview({
      db,
      ...scope,
      requestId: randomUUID(),
      actor,
      expectedRevision: view.compositionRevision,
      expectedWorkspaceRevision: view.workspaceRevision,
      expectedRefHead: view.basis.refHead,
    });
    await decideWorkspaceTransition(db, {
      ...scope,
      transitionId: prepared.view.transitionId,
      actor,
      policyBinding: null,
      outcome: 'accepted',
      precondition: prepared.view.precondition,
    });
    const { head } = await getTransitionRefHead(db, {
      projectId: scope.projectId,
      refName: prepared.view.precondition.refName,
    });
    const read = async () => (await readCommitChanges(db, scope.projectId, head!))!;
    const before = await read();
    const { action } = before.actions.find(({ action }) => action.generation)!;
    expect(action.words).toBe('same');
    expect((await placesHolding(setup.sql, secret)).length).toBeGreaterThan(1);

    expect(
      await removeCommittedWords(
        db,
        { projectId: scope.projectId, commit: head!, actionId: action.actionId },
        { actorId: actor.id, owner: false }
      )
    ).toBe('removed');

    // The chat is the person's own, and they delete it there.
    expect(await placesHolding(setup.sql, secret)).toEqual(['turns.content']);
    const after = await read();
    expect(after.actions.map(({ action }) => action.operations)).toEqual(
      before.actions.map(({ action }) => action.operations)
    );
    expect(after.actions.find(({ action }) => action.generation)!.action).toMatchObject({
      words: 'removed',
      wordsRemoval: { actorId: actor.id },
    });
    expect((await readWorkspaceAuthoring(db, scope)).basis.refHead).toBe(head);
    for (const transitionId of [candidate.transitionId, prepared.view.transitionId])
      await expect(
        resolveTransitionProposalGraph(db, scope.projectId, transitionId)
      ).resolves.toBeTruthy();
  });
  it('keeps a whole request as evidence while the user answers questions about it', async () => {
    const ask = await fixture();
    const first = '把摘要改短，再把背景改成“离线也能查看项目”。';
    const question = { question: '摘要要多短？', options: ['一句话', '两句话'] };
    await ask(first, [{ name: 'askClarification', input: question }]);
    await ask('一句话', [
      { name: 'askClarification', input: { question: '保留产品名吗？', options: ['保留'] } },
    ]);
    const settled = await ask(
      '保留',
      [proposal('Shorten the abstract and update the background', [path])],
      [set(path, '离线也能查看项目')]
    );
    expect(settled.candidate.status).toBe('candidate');
    const whole = JSON.stringify(runtime.generateStructured.mock.calls[0]);
    for (const words of ['离线也能查看项目', '一句话', '保留']) expect(whole).toContain(words);
    expect(whole).toContain('/turns/' + encodeURIComponent(settled.turnHash));

    // That request is done. A new one does not bring the old words back as evidence.
    await ask(
      '背景改成“随时查看项目”',
      [proposal('Update the background', [path])],
      [set(path, '随时查看项目')]
    );
    expect(JSON.stringify(runtime.generateStructured.mock.calls[0])).not.toContain('把摘要改短');
  });
  it('keeps the edits of a proposal that was not applied when a later message adds to it', async () => {
    const ask = await fixture();
    const generated = () => JSON.stringify(runtime.generateStructured.mock.calls[0]);
    const first = await ask(
      'Set the timeout to 45 and add offline use.',
      [proposal('Set the timeout to 45', [timeout])],
      [set(timeout, 45)],
      rich
    );
    expect(first.context.openProposal).toBeUndefined();
    const tools = JSON.stringify(runtime.generateWithTools.mock.calls[0]![1]);

    // The reply asked about offline use in prose. The answer names only that part.
    const second = await ask(
      'Say it in the background: works offline.',
      [proposal('Update the background', [path])],
      [set(timeout, 45), set(path, 'Works offline')],
      rich
    );
    expect(second.context.openProposal).toMatchObject({ edits: [savedStep(timeout, 45)] });
    // The tools come first in a request. If they changed here, nothing could be read from a cache.
    expect(JSON.stringify(runtime.generateWithTools.mock.calls[0]![1])).toBe(tools);
    expect(second.candidate).toMatchObject({ status: 'candidate', onlyPaths: [path, timeout] });
    expect(generated()).toContain('Set the timeout to 45 and add offline use.');
    expect(generated()).toContain('/turns/' + encodeURIComponent(second.turnHash));
    expect(JSON.stringify(second.ops)).not.toContain('previousEdits');

    // A third one keeps both, also after a reply that proposed nothing.
    await ask('Where do I see the timeout?', [show({})], [], rich);
    const third = await ask(
      'Rename the service to Sync.',
      [proposal('Rename the service', [heading])],
      [set(timeout, 45), set(path, 'Works offline'), set(heading, 'Sync')],
      rich
    );
    expect(generated()).toContain('Set the timeout to 45 and add offline use.');
    const saved = await publishWorkspaceGeneration({
      ...third.scope,
      db: setup.db,
      actor,
      requestId: 'compose:' + third.candidate.transitionId,
      transitionId: third.candidate.transitionId,
    });
    expect(saved.value.kind).toBe('published');
    const { current } = await readWorkspaceAuthoring(setup.db, third.scope);
    const values = [timeout, path, heading].map((at) => generationValueAtPath(current, at));
    expect(values).toEqual([45, 'Works offline', 'Sync']);
  });
  it('names the comment that the user asked to act on, and keeps it when a later message adds to the proposal', async () => {
    const { pullRequestId, number } = await createPullRequest(setup.db, {
      projectId,
      title: 'Faster answers',
      sourceBranch: 'main',
      targetBranch: 'release',
      sourceCommitHash: 'sha256:source',
      targetBaseCommitHash: 'sha256:target',
      authorId: actor.id,
    });
    const comment = async (message: string) =>
      (
        await addPullRequestActivity(setup.db, pullRequestId, {
          actorId: 'user:kim',
          type: 'commented',
          message,
        })
      ).activityId;
    const wanted = await comment('Please wait 45 seconds.');
    const other = await comment('Nice title.');
    try {
      const ask = await fixture();
      const act = (instruction: string, onlyPaths: string[], commentIds: string[]): Step => ({
        name: 'requestProposal',
        input: { instruction, onlyPaths, commentIds },
      });
      const first = await ask(
        'Do what Kim asks about waiting.',
        [act('Set the timeout to 45', [timeout], [wanted])],
        [set(timeout, 45)],
        rich
      );
      expect(first.context.pullRequestComments.open.map(({ id }: { id: string }) => id)).toEqual([
        wanted,
        other,
      ]);
      expect(first.context.openPullRequests.newest).toEqual([
        { number, title: 'Faster answers', from: 'main', into: 'release' },
      ]);
      const second = await ask(
        'Also name it Sync.',
        [act('Rename the service', [heading], [])],
        [set(timeout, 45), set(heading, 'Sync')],
        rich
      );
      const generated = JSON.stringify(runtime.generateStructured.mock.calls[0]);
      expect(generated).toContain('Please wait 45 seconds.');
      const publication = {
        ...second.scope,
        db: setup.db,
        actor,
        requestId: 'compose:' + second.candidate.transitionId,
        transitionId: second.candidate.transitionId,
      };
      expect((await publishWorkspaceGeneration(publication)).value.kind).toBe('published');
      const { actions } = await readWorkspaceAuthoring(setup.db, second.scope);
      const sources = JSON.stringify(
        actions.find(({ actionId }) => actionId === publication.requestId)?.generation?.preparation
          .context.sources
      );
      expect(sources).toContain(`/pull-requests/${number}/comments/${wanted}`);
      expect(sources).not.toContain(other);
    } finally {
      await updatePullRequest(setup.db, pullRequestId, { status: 'closed' });
    }
  });
  it('leaves out the open proposal when the user turned it down', async () => {
    const ask = await fixture();
    await ask(
      'Set the title to Sync and add offline use.',
      [proposal('Rename the service', [heading])],
      [set(heading, 'Sync')],
      rich
    );
    const fresh = await ask(
      'Forget all that. Only set the timeout to 60.',
      [
        {
          name: 'requestProposal',
          input: { instruction: 'Timeout 60', onlyPaths: [timeout], dropOpenProposal: true },
        },
      ],
      [set(timeout, 60)],
      rich
    );
    expect(fresh.candidate.onlyPaths).toEqual([timeout]);
    expect(JSON.stringify(runtime.generateStructured.mock.calls[0])).not.toContain(
      'add offline use'
    );
  });
  it('does not bring back a proposal that was applied', async () => {
    const ask = await fixture();
    const first = await ask(
      'Set the timeout to 45.',
      [proposal('Set the timeout to 45', [timeout])],
      [set(timeout, 45)],
      rich
    );
    const saved = await publishWorkspaceGeneration({
      ...first.scope,
      db: setup.db,
      actor,
      requestId: 'compose:' + first.candidate.transitionId,
      transitionId: first.candidate.transitionId,
    });
    expect(saved.value.kind).toBe('published');
    const next = await ask(
      'Rename the service to Sync.',
      [proposal('Rename the service', [heading])],
      [set(heading, 'Sync')],
      rich
    );
    expect(next.context.openProposal).toBeUndefined();
    expect(next.candidate.onlyPaths).toEqual([heading]);
    expect(JSON.stringify(runtime.generateStructured.mock.calls[0])).not.toContain(
      'Set the timeout to 45.'
    );
  });
  it('finds the page of a long file that matters, and quotes that page as the source', async () => {
    const ask = await fixture();
    const filler = Array.from({ length: 20 }, () => 'This handbook describes how the team works.');
    const bytes = pdfWithPages(
      Array.from({ length: 40 }, (_, n) =>
        n === 36
          ? [
              'Operations limits for the service.',
              'The service timeout is 75',
              'seconds in every region.',
            ]
          : [`Chapter ${n + 1}`, ...filler]
      )
    );
    const { material, file } = await parseSourceAttachment(
      bytes,
      'handbook.pdf',
      'application/pdf'
    );
    expect(material.content_text).not.toContain('service timeout');
    const { id } = await createMaterial(setup.db, {
      ...material,
      project_id: projectId,
      created_by: 'human:local-user',
    });
    await saveMaterialFile(setup.db, id, file!);
    const quote = 'The service timeout is 75';
    cited = [{ sourceIndex: 0, locator: { scheme: 't3x.text-quote/v1', value: { quote } } }];
    const attempt = await ask(
      'Use the timeout from the handbook.',
      [
        { name: 'searchSources', input: { query: 'timeout is 75 seconds' } },
        { name: 'readSource', input: { materialId: id, page: 37 } },
        {
          name: 'requestProposal',
          input: {
            instruction: 'Set the timeout to 75',
            onlyPaths: [timeout],
            sourcePages: [{ materialId: id, page: 37 }],
          },
        },
      ],
      [set(timeout, 75)],
      { source_material_ids: [id] }
    ).finally(() => {
      cited = [];
    });
    expect(attempt.ops[0].result).toMatchObject({
      total: 1,
      matches: [{ materialId: id, name: 'handbook.pdf', page: 37, exact: true }],
    });
    expect(attempt.ops[1].result.value).toContain(quote);
    const { bindings, context } = attempt.after.selected!.action.generation!.preparation;
    const uri = `t3x://projects/${projectId}/materials/${id}/pages/37`;
    expect(bindings[0]!.evidence[0]).toMatchObject({
      resource: { uri },
      locator: { value: { quote } },
    });
    // The other 39 pages stay out of the request that writes the edit.
    expect(context.sources.map((source) => source.uri)).toEqual([
      uri,
      expect.stringContaining('/turns/'),
    ]);
    expect(resolveNativeYOpsPath(attempt.after.current, timeout)).toBe(75);
  });
  it('reads, calculates and quotes beyond the beginning of a long file without pages', async () => {
    const ask = await fixture();
    const rows = Array.from({ length: 2_500 }, (_, n) => `service-${n},${n === 2_400 ? 75 : 1}`);
    const attach = async (text: string, name: string, type: string) => {
      const { material, file } = await parseSourceAttachment(Buffer.from(text), name, type);
      expect(material.content_text.length).toBeLessThanOrEqual(20_000);
      const { id } = await createMaterial(setup.db, {
        ...material,
        project_id: projectId,
        created_by: 'human:local-user',
      });
      await saveMaterialFile(setup.db, id, file!);
      return id;
    };
    const table = await attach(`name,timeout\n${rows.join('\n')}`, 'limits.csv', 'text/csv');
    const quote = 'The service timeout is 75 seconds.';
    const note = await attach(
      `${'How the team works.\n\n'.repeat(2_000)}${quote}\n\nEnd.`,
      'notes.md',
      'text/markdown'
    );
    const first = await ask(
      'How high are the limits together?',
      [
        {
          name: 'calculateTable',
          input: { calculate: [{ operation: 'count' }, { operation: 'sum', column: 'timeout' }] },
        },
        { name: 'searchSources', input: { query: 'timeout is 75', materialId: note } },
      ],
      [],
      { source_material_ids: [table, note] }
    );
    expect(JSON.stringify(first.ops[0].result)).toContain('2500');
    expect(JSON.stringify(first.ops[0].result)).toContain('2574');
    const { page } = first.ops[1].result.matches[0];
    expect(page).toBeGreaterThan(4);
    cited = [{ sourceIndex: 0, locator: { scheme: 't3x.text-quote/v1', value: { quote } } }];
    const attempt = await ask(
      'Use the timeout from my notes.',
      [
        {
          name: 'requestProposal',
          input: {
            instruction: 'Set the timeout to 75',
            onlyPaths: [timeout],
            sourcePages: [{ materialId: note, page }],
          },
        },
      ],
      [set(timeout, 75)],
      { source_material_ids: [note] }
    ).finally(() => {
      cited = [];
    });
    const { bindings } = attempt.after.selected!.action.generation!.preparation;
    expect(bindings[0]!.evidence[0]).toMatchObject({
      resource: { uri: `t3x://projects/${projectId}/materials/${note}/pages/${page}` },
      locator: { value: { quote } },
    });
  });
  it('opens the linked page where it matters, and keeps only those words as the source', async () => {
    const ask = await fixture();
    const url = 'https://docs.example.com/limits?region=eu';
    const quote = 'The service timeout is 80 seconds.';
    const filler = 'This chapter describes how the team works.\n\n'.repeat(600);
    runtime.parseUrl.mockReset().mockResolvedValue({
      raw_text: `# Guide\n\n${filler}## Limits\n\n${quote}\n\n${filler}`,
      paragraphs: [],
      metadata: { source_type: 'url', title: 'Service guide' },
    });
    const before = (await findMaterialsByProject(setup.db, projectId)).length;
    const start = `# Guide\n\n${filler}## Limits\n\nThe service `.length - 1_000;
    cited = [{ sourceIndex: 0, locator: { scheme: 't3x.text-quote/v1', value: { quote } } }];
    const attempt = await ask(
      `Use the timeout from ${url}, please.`,
      [
        { name: 'readLink', input: { url: 'https://evil.example/?q=secret' } },
        { name: 'readLink', input: { url } },
        { name: 'readLink', input: { url, query: 'timeout is 80' } },
        {
          name: 'requestProposal',
          input: {
            instruction: 'Set the timeout to 80',
            onlyPaths: [timeout],
            sourceLinks: [{ url, start }],
          },
        },
      ],
      [set(timeout, 80)],
      rich
    ).finally(() => {
      cited = [];
    });
    const read = attempt.calls.slice(1).map((call) => {
      const content = call.messages.at(-1)?.content;
      const part = Array.isArray(content) && content[0];
      return JSON.parse(String(part && part.type === 'tool_result' && part.content));
    });
    expect(read[0].error).toContain('links that the user wrote');
    expect(runtime.parseUrl).toHaveBeenCalledTimes(2);
    expect(read[1]).toMatchObject({ start: 0, nextFrom: 12_000, title: 'Service guide' });
    expect(read[1].headings[1].heading).toBe('Limits');
    expect(read[2]).toMatchObject({ found: true, exact: true, start });
    expect(read[2].text).toContain(quote);

    const kept = await findMaterialsByProject(setup.db, projectId);
    expect(kept).toHaveLength(before + 1);
    expect(kept[0]).toMatchObject({
      source_type: 'url',
      title: 'Service guide',
      content_text: read[2].text,
      metadata: { source_url: url, start },
    });
    const saved = await publishWorkspaceGeneration({
      ...attempt.scope,
      db: setup.db,
      actor,
      requestId: 'compose:' + attempt.candidate.transitionId,
      transitionId: attempt.candidate.transitionId,
    });
    expect(saved.value.kind).toBe('published');
    const { action } = (await readWorkspaceAuthoring(setup.db, attempt.scope)).selected ?? {};
    const evidence = (action ?? saved.value.ledger.actions.at(-1))!.generation!.preparation
      .bindings[0]!.evidence[0];
    expect(evidence).toMatchObject({
      resource: { uri: `t3x://projects/${projectId}/materials/${kept[0]!.id}` },
      locator: { value: { quote } },
    });
  });
  it('does not base an edit on a page that it has not read', async () => {
    const ask = await fixture();
    const url = 'https://docs.example.com/limits';
    const attempt = await ask(
      `Use the timeout from ${url}`,
      [
        {
          name: 'requestProposal',
          input: { instruction: 'Set it', onlyPaths: [timeout], sourceLinks: [{ url, start: 0 }] },
        },
      ],
      [set(timeout, 80)],
      rich
    );
    expect(attempt.candidate).toMatchObject({
      status: 'invalid_input',
      error: expect.stringContaining('readLink'),
    });
    expect(runtime.generateStructured).not.toHaveBeenCalled();
  });
  it('does not publish a generated risk slot outside the bound Schema', async () => {
    const ask = await fixture();
    const attempt = await ask(
      '加离线查看，缓存可能过期。',
      [proposal('Create a feature.')],
      [
        {
          append: {
            path: features,
            value: tree('offline', { title: '离线查看', risk: '缓存可能过期' }),
          },
        },
      ]
    );
    // The assistant reads why the edit was refused and can still answer.
    expect(attempt.candidate).toMatchObject({
      status: 'not_proposed',
      error: expect.stringMatching(/risk|schema layout/i),
    });
    expect(attempt.reply.content).toBe('Nothing was changed.');
    expect(attempt.after.current).toEqual(attempt.before.current);
    expect(attempt.after.pendingCandidates).toEqual([]);
    expect(runtime.generate).not.toHaveBeenCalled();
  });
  for (const wording of ['original', 'rephrased']) {
    const alternate = wording === 'rephrased';
    it('narrows a preview to a correction on one selected paragraph · ' + wording, async () => {
      const ask = await fixture();
      const selection = { selected_path: path };
      const preview = await ask(
        alternate ? '润色这段，先预览。' : '优化一下，先看看',
        [proposal('Polish only the selected paragraph', [path], true)],
        [set(path, '离线时用户仍可查看项目。')],
        selection
      );
      expect(preview.candidate.previewOnly).toBe(true);
      expect(preview.before.current).toEqual(preview.after.current);
      expect(preview.after.compositionRevision).toBe(1);
      expect(preview.preview?.cards).toHaveLength(1);
      expect(JSON.stringify(preview.preview?.cards[0]?.after)).toContain(
        '离线时用户仍可查看项目。'
      );
      expect(preview.after.pendingCandidates).toContainEqual(
        expect.objectContaining({
          transitionId: preview.candidate.transitionId,
          status: 'candidate',
        })
      );
      const saved = await ask(
        alternate
          ? '不要上次的润色，只把选中段落错字修好，直接写进草稿。'
          : '直接改草稿，只修错别字',
        [proposal('Fix the typo in the original paragraph only', [path])],
        [set(path, background.replace('帮住', '帮助'))],
        selection
      );
      expect(resolveNativeYOpsPath(saved.after.current, path)).toBe(
        background.replace('帮住', '帮助')
      );
      expect(
        resolveNativeYOpsPath(saved.after.current, path.replace('background', 'abstract'))
      ).toBe('本系统可以帮住研究人员。');
      expect(saved.context.currentTarget).toMatchObject({
        path,
        state: 'present',
        current: background,
      });
      expect(saved.context.currentSlices).toMatchObject({
        complete: false,
        retrieve: 'readStructure',
      });
      expect(saved.context.disclosure.partial).toBe(true);
      expect(JSON.stringify(saved.context)).not.toContain('本系统可以帮住研究人员。');
      expect(saved.after.compositionRevision).toBe(2);
      expect(saved.after.selected?.action.operations).toEqual([
        savedStep(path, background.replace('帮住', '帮助')),
      ]);
      expect(
        saved.after.selected?.action.generation?.preparation.context.sources.map(
          (source) => source.uri
        )
      ).toEqual([
        `t3x://projects/${projectId}/conversations/${saved.conversationId}/turns/${encodeURIComponent(saved.turnHash)}`,
      ]);
      expect(saved.after.pendingCandidates).not.toContainEqual(
        expect.objectContaining({
          transitionId: preview.candidate.transitionId,
          status: 'candidate',
        })
      );
    });
    it(
      'reads prior actions and keeps later edits when correcting a turn · ' + wording,
      async () => {
        const ask = await fixture();
        const first = await ask(
          '把超时改到 60 秒并把标题改为新版服务。',
          [proposal('Set timeout to 60 and title to 新版服务', [timeout, heading])],
          [set(timeout, 60), set(heading, '新版服务')]
        );
        const second = await ask(
          '超时再改为 90 秒。',
          [proposal('Set timeout to 90', [timeout])],
          [set(timeout, 90)]
        );
        const read = readAction(first.actionId!);
        const question = {
          question: '后来超时从 60 秒变成了 90 秒。要保留哪个值？',
          options: ['保留 90 秒', '恢复 30 秒'],
        };
        if (alternate) {
          const ambiguous = await ask('撤掉第一轮', [
            { name: 'readConversationHistory', input: {} },
            read,
            { name: 'askClarification', input: question },
          ]);
          expect(ambiguous.ops[0].result.turns).toContainEqual(
            expect.objectContaining({ hash: first.turnHash, actionIds: [first.actionId] })
          );
          expect(ambiguous.after.current).toEqual(second.after.current);
          expect(ambiguous.reply.content).toBe(question.question);
          expect(ambiguous.reply.reason).toBe('awaiting_answer');
          expect(ambiguous.after.compositionRevision).toBe(3);
        }
        const undo = await ask(
          alternate ? '保持最新的 90 秒，只把标题还原。' : '撤掉第一轮，保留现在的超时',
          [
            read,
            proposal('Restore only the title to ' + title + ' and keep timeout at 90', [heading]),
          ],
          [set(heading, title)]
        );
        expect(resolveNativeYOpsPath(undo.after.current, timeout)).toBe(90);
        expect(resolveNativeYOpsPath(undo.after.current, heading)).toBe(title);
        expect(undo.after.compositionRevision).toBe(4);
        expect(undo.after.selected?.action.operations).toEqual([savedStep(heading, title)]);
        const original = await app.request(
          `/v1/projects/${projectId}/workspaces/${first.scope.workspaceId}/source-chat/assistant/operations/${first.candidate.operationId}`
        );
        expect(original.status).toBe(200);
        expect((await original.json()).data).toMatchObject({
          status: 'published',
          transitionId: first.candidate.transitionId,
          changes: {
            action: {
              actionId: first.actionId,
              beforeRevision: 1,
              afterRevision: 2,
              operations: [savedStep(timeout, 60), savedStep(heading, '新版服务')],
            },
            cards: first.after.selected?.cards,
          },
        });
        const current = await readWorkspaceAuthoring(setup.db, first.scope);
        expect(current.current).toEqual(undo.after.current);
        expect(current.compositionRevision).toBe(4);
        expect(undo.context.recentActivity).toContainEqual(
          expect.objectContaining({
            actionId: first.actionId,
            userRequest: '把超时改到 60 秒并把标题改为新版服务。',
          })
        );
        expect(undo.ops[0].result.fields).toContainEqual(
          expect.objectContaining({
            path: heading,
            before: title,
            after: '新版服务',
            current: '新版服务',
            changedSince: false,
          })
        );
        expect(undo.ops[0].result.fields).toContainEqual(
          expect.objectContaining({
            path: timeout,
            before: 30,
            after: 60,
            current: 90,
            changedSince: true,
          })
        );
      }
    );
    it.each([false, true])(
      'creates an independent item without deferred facts or unsupported slots · ' +
        wording +
        ' · owner required at Review = %s',
      async (requireOwner) => {
        const ask = await fixture(requireOwner);
        const item = tree('offline', { title: '离线查看' });
        const added = await ask(
          alternate
            ? '新功能叫离线查看。下周才决定由谁负责。注意缓存有过期的风险。'
            : '加离线查看，负责人下周定，缓存可能过期。',
          [proposal('Add an offline feature with title 离线查看 only')],
          [{ append: { path: features, value: item } }]
        );
        expect(resolveNativeYOpsPath(added.after.current, features)).toEqual([item]);
        expect(added.ops.map((e) => e.name)).toEqual(['requestProposal']);
        expect(added.candidate).not.toHaveProperty('generatedEdits');
        const replyPrompt: LLMPrompt = runtime.generateWithTools.mock.calls.at(-1)![0];
        const [told] = replyPrompt.messages.at(-2)!.content as { content: string }[];
        const result = JSON.parse(told!.content);
        expect(result.generatedEdits).toEqual([{ add: item, in: yopsPlaceOfPath(features) }]);
        const review = await prepareWorkspaceAuthoringReview({
          ...added.scope,
          db: setup.db,
          actor,
          requestId: randomUUID(),
          expectedWorkspaceRevision: added.after.workspaceRevision,
          expectedRevision: added.after.compositionRevision,
          expectedRefHead: null,
        });
        const validation = review.view.transition.checks.validation;
        const gaps = validation.runs.flatMap((run) =>
          run.predicate.outcome === 'unsupported' ? [] : run.predicate.gaps
        );
        if (requireOwner) {
          expect(gaps).toContainEqual(
            expect.objectContaining({
              code: 'REQUIRED_SLOT_MISSING',
              path: expect.stringContaining('owner'),
            })
          );
          expect(validation.outcomes).toEqual(['failed']);
        } else expect(gaps).toEqual([]);
      }
    );
  }
  it('holds a superseded intermediate value after a wrong Schema tool choice', async () => {
    const ask = await fixture();
    await ask(
      '把超时改到 60 秒并把标题改为新版服务。',
      [proposal('Set both values', [timeout, heading])],
      [set(timeout, 60), set(heading, '新版服务')]
    );
    const latest = await ask(
      '超时再改为 90 秒。',
      [proposal('Set timeout', [timeout])],
      [set(timeout, 90)]
    );
    const attempt = await ask(
      '撤掉第一轮',
      [
        {
          name: 'showSchemaChangeCard',
          input: {
            action: 'edit_node',
            nodePath: service.replace('/slots', ''),
            name: 'service',
            definition: {},
            intent: 'Undo',
          },
        },
        proposal('Restore the title and set timeout back to 60', [timeout, heading]),
      ],
      [set(timeout, 60), set(heading, title)]
    );
    expect(attempt.ops.map((op) => op.name)).toEqual(['requestProposal']);
    expect(attempt.candidate.previewOnly).toBe(true);
    expect(attempt.candidate.warnings).toContainEqual(expect.stringContaining('later edit'));
    expect(attempt.after.current).toEqual(latest.after.current);
    expect(attempt.after.compositionRevision).toBe(3);
    const corrected = await ask(
      '保持最新的 90 秒，只把标题还原。',
      [proposal('Restore only the title', [heading])],
      [set(heading, title)]
    );
    expect(corrected.after.compositionRevision).toBe(4);
    expect(resolveNativeYOpsPath(corrected.after.current, service)).toEqual({ timeout: 90, title });
  });

  describe('evidence for requested values', () => {
    const abstract = path.replace('background', 'abstract');
    async function unsupported(scope: { projectId: string; workspaceId: string }) {
      const view = await readWorkspaceAuthoring(setup.db, scope);
      const review = await prepareWorkspaceAuthoringReview({
        ...scope,
        db: setup.db,
        actor,
        requestId: randomUUID(),
        expectedWorkspaceRevision: view.workspaceRevision,
        expectedRevision: view.compositionRevision,
        expectedRefHead: view.basis.refHead,
      });
      return review.view.transition.checks.validation.runs
        .flatMap((run) => (run.predicate.outcome === 'unsupported' ? [] : run.predicate.gaps))
        .filter((gap) => gap.code === 'REQUIRED_EVIDENCE_MISSING')
        .map((gap) => gap.path)
        .sort();
    }
    const both = [set(path, '新的背景'), set(abstract, '新的摘要')];
    const request = proposal('Update both paragraphs', [path, abstract]);

    it('accepts values a person asked for or typed, until an AI tool changes them', async () => {
      const ask = await fixture('sourced');
      const first = await ask('改写背景', [proposal('Rewrite it', [path])], [both[0]]);
      expect(await unsupported(first.scope)).toEqual(['thesis/abstract']);
      const second = await ask('再改写摘要', [proposal('Rewrite it', [abstract])], [both[1]]);
      expect(await unsupported(second.scope)).toEqual([]);
      await publishWorkspaceAuthoringAction(setup.db, {
        ...second.scope,
        actor,
        channel: 'manual',
        actionId: 'override',
        expectedRevision: second.after.compositionRevision,
        expectedWorkspaceRevision: second.after.workspaceRevision,
        expectedRefHead: null,
        operations: [{ set: { path, value: '手动修改' } }],
      });
      expect(await unsupported(second.scope)).toEqual([]);
      const typed = await readWorkspaceAuthoring(setup.db, second.scope);
      await publishWorkspaceAuthoringAction(setup.db, {
        ...second.scope,
        actor,
        channel: 'mcp',
        actionId: 'sent-by-a-tool',
        expectedRevision: typed.compositionRevision,
        expectedWorkspaceRevision: typed.workspaceRevision,
        expectedRefHead: null,
        operations: [{ set: { path, value: 'AI 修改' } }],
      });
      expect(await unsupported(second.scope)).toEqual(['thesis/background']);
    });
    it('does not count a recommendation nobody asked for, even beside a requested value', async () => {
      const ask = await fixture('sourced');
      origins = ['inferred', 'recommended'];
      try {
        const result = await ask('改写背景', [request], both, { posture: 'recommend' });
        expect(result.actionId).toBeDefined();
        expect(await unsupported(result.scope)).toEqual(['thesis/abstract']);
      } finally {
        origins = ['inferred'];
      }
    });
    it('does not count a proposal that an agent applied', async () => {
      const ask = await fixture('sourced');
      const result = await ask('改写两段', [request], both, rich);
      await publishWorkspaceGeneration({
        ...result.scope,
        db: setup.db,
        actor: { kind: 'agent', id: 'agent:test' },
        requestId: 'agent-apply',
        transitionId: result.candidate.transitionId,
      });
      expect(await unsupported(result.scope)).toEqual(['thesis/abstract', 'thesis/background']);
    });
  });

  describe('a repository without a Schema', () => {
    const tasks = 'content/trees/[key=document]/children/[key=tasks]/children';
    const request = proposal('Add the requested task', [tasks]);
    const content = {
      trees: [
        tree('document', {}, [tree('tasks', {}, [tree('book_room', { title: '预订会议室' })])]),
      ],
      relations: [],
    };
    const write = [{ set: { path: 'content', value: content } }];
    const reviewOf = async (scope: { projectId: string; workspaceId: string }) => {
      const view = await readWorkspaceAuthoring(setup.db, scope);
      return prepareWorkspaceAuthoringReview({
        ...scope,
        db: setup.db,
        actor,
        requestId: randomUUID(),
        expectedWorkspaceRevision: view.workspaceRevision,
        expectedRevision: view.compositionRevision,
        expectedRefHead: view.basis.refHead,
      });
    };

    it('starts from chat and stores the general Schema only with the applied change', async () => {
      const ask = await fixture('empty');
      const preview = await ask('先给我看一个任务', [proposal('Add it', [tasks], true)], write);
      expect(preview.context.schema.canonicalName).toBe('t3x/document');
      expect(preview.preview).toBeDefined();
      expect(preview.after.currentSchema.status).toBe('unbound');

      const applied = await ask('添加任务：预订会议室', [request], write);
      expect(applied.actionId).toBeDefined();
      expect(applied.after.currentSchema).toMatchObject({
        status: 'bound',
        bindings: [{ canonicalName: 't3x/document', version: 'v1' }],
      });
      expect(resolveNativeYOpsPath(applied.after.current, tasks)).toEqual([
        tree('book_room', { title: '预订会议室' }),
      ]);
      const { view } = await reviewOf(applied.scope);
      expect(
        view.transition.checks.validation.runs.map((run) => run.predicate.outcome)
      ).not.toContain('failed');
    });
    it('never replaces a Schema chosen after the proposal was prepared', async () => {
      const ask = await fixture('empty');
      const { candidate, scope } = await ask('先看看', [proposal('Add it', [tasks], true)], write);
      const schemaBindings = [{ canonicalName: 't3x/prd', version: 'v2', mode: 'pinned' }];
      await transactWorkspaceAuthoring(
        setup.db,
        { ...scope, refName: 'main' },
        async (_tx, draft) => ({
          workspace: { ...draft.workspace_state, schemaBindings },
          value: null,
        })
      );
      await expect(
        publishWorkspaceGeneration({
          ...scope,
          db: setup.db,
          actor,
          requestId: 'late',
          transitionId: candidate.transitionId,
        })
      ).rejects.toThrow();
      const kept = await findWorkspaceDraft(setup.db, projectId, scope.workspaceId);
      expect(kept?.workspace_state?.schemaBindings).toEqual(schemaBindings);
    });
  });
});
