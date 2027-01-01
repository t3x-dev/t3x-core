import { describe, expect, it, vi } from 'vitest';
import { ProposalGenerationNoChangeError } from '../lib/proposal-generation';
import { createAssistantCapabilities } from '../lib/workspace-assistant/capabilities';
import { ASSISTANT_SYSTEM, RICH_ASSISTANT_SYSTEM } from '../lib/workspace-assistant/policy';
import { blockFromResult } from '../lib/workspace-assistant/presentation';

const mocks = vi.hoisted(() => ({
  guard: vi.fn(async (_db: unknown, _context: unknown, authorize: () => Promise<void>) =>
    authorize()
  ),
  generate: vi.fn(async () => ({ view: { transitionId: 'content-candidate' }, reused: false })),
}));
vi.mock('../lib/workspace-assistant/context', () => ({
  assertAssistantContextCurrent: mocks.guard,
}));
vi.mock(import('../lib/proposal-generation'), async (importOriginal) => ({
  ...(await importOriginal()),
  generateTransitionProposal: mocks.generate,
}));
function fixture(
  confirmedSettingsId?: string,
  signal?: AbortSignal,
  richMessages = false,
  schema?: object
) {
  const show = vi.fn(async () => ({
    settingsId: 'card',
    status: 'pending',
    workspaceRevision: 5,
  }));
  const propose = vi.fn(async () => ({
    kind: 'schema',
    candidateId: 'schema-candidate',
    status: 'candidate',
  }));
  const authorize = vi.fn(async () => {});
  const input = {
    db: {},
    signal,
    prepared: {
      input: { projectId: 'p', workspaceId: 'ws', userTurnHash: 'turn', richMessages },
      schema,
      workspaceRevision: 2,
      compositionRevision: 1,
      manifestDigest: 'hash',
      basis: { refName: 'main', refHead: null },
      sources: [],
      images: [],
      turns: [
        { hash: 'turn', role: 'user', content: 'Delete owner and leave all content unchanged.' },
      ],
    },
    actor: { kind: 'human', id: 'h' },
    inference: { runId: 'r' },
    proposal: { posture: 'guided' },
    schemaSettings: { show, propose },
    authorize,
    confirmedSettingsId,
  };
  const capabilities = createAssistantCapabilities(
    input as unknown as Parameters<typeof createAssistantCapabilities>[0]
  );
  return { capabilities, show, propose, authorize };
}
describe('Workspace tool access', () => {
  it('checks each read against the pinned context and stops on a stale revision', async () => {
    const { capabilities, authorize } = fixture();
    await capabilities.readSchema.execute({}, 'first');
    expect(authorize).toHaveBeenCalledExactlyOnceWith('read');
    mocks.guard.mockRejectedValueOnce(new Error('Draft context changed'));
    await expect(
      capabilities.askClarification.execute(
        {
          question: 'Which field?',
          options: [],
        },
        'question'
      )
    ).rejects.toThrow('Draft context changed');
  });

  it('reads one part of a Schema that is too large to return whole', async () => {
    const schema = {
      name: 'large',
      tree: Object.fromEntries(
        Array.from({ length: 80 }, (_, n) => [`node-${n}`, { description: 'Detail '.repeat(60) }])
      ),
    };
    const { capabilities } = fixture(undefined, undefined, false, {
      canonicalName: 'large',
      version: '1',
      value: schema,
      layout: {},
      resource: {},
    });
    const root = await capabilities.readSchema.execute({}, 'root');
    expect(JSON.stringify(root).length).toBeLessThan(16_000);
    expect(JSON.stringify(root)).toContain('tree/node-79');
    expect(await capabilities.readSchema.execute({ path: 'tree/node-79' }, 'part')).toMatchObject({
      definition: { value: schema.tree['node-79'] },
    });
  });

  it('rechecks proposal access on the same tool between calls', async () => {
    const { capabilities, authorize } = fixture();
    mocks.generate.mockClear();
    const args = { instruction: 'Edit title' };
    await capabilities.requestProposal.execute(args, 'op');
    expect(authorize.mock.calls).toEqual([['propose'], ['read']]);
    authorize.mockRejectedValueOnce(new Error('Proposal access revoked'));
    await expect(capabilities.requestProposal.execute(args, 'next')).rejects.toThrow(
      'access revoked'
    );
    expect(mocks.generate).toHaveBeenCalledOnce();
  });

  it('cannot start generation when the user stops during the final context check', async () => {
    const controller = new AbortController();
    const { capabilities } = fixture(undefined, controller.signal);
    mocks.generate.mockClear();
    mocks.guard.mockImplementationOnce(async () => {
      controller.abort();
    });
    await expect(
      capabilities.requestProposal.execute({ instruction: 'Edit title' }, 'op')
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(mocks.generate).not.toHaveBeenCalled();
  });
});

describe('Schema tool confirmation boundary', () => {
  it('requires clarification for a missing or ineligible explicit parent instead of silently relocating a child', () => {
    expect(ASSISTANT_SYSTEM).toContain('Preserve the parent explicitly named by the user');
    expect(ASSISTANT_SYSTEM).toContain('never silently relocate');
    expect(ASSISTANT_SYSTEM).toContain('never invent the missing parent');
    expect(ASSISTANT_SYSTEM).toContain('Do not change repeatedness');
  });
  it('lets the new chat propose a Schema change that only the person can apply', async () => {
    const { capabilities, show, propose } = fixture(undefined, undefined, true);
    const tool = capabilities.showSchemaChangeCard;
    expect(tool.definition.description).toContain('review in the Draft beside the chat');
    const result = await tool.execute(
      {
        action: 'add_slot',
        nodePath: 'trip',
        name: 'budget',
        definition: { type: 'integer' },
        intent: 'Add a budget',
      },
      'op'
    );
    expect(show).toHaveBeenCalledOnce();
    expect(propose).not.toHaveBeenCalled();
    // The message only points at the proposal. The page reads it again before anyone decides.
    expect(blockFromResult('showSchemaChangeCard', 'op', result)).toEqual({
      kind: 'schema',
      settingsId: 'card',
      intent: 'Add a budget',
      workspaceRevision: 5,
    });
    expect(RICH_ASSISTANT_SYSTEM).toContain('reviews each change in the Draft beside the chat');
    expect(RICH_ASSISTANT_SYSTEM).toContain('Preserve the parent explicitly named by the user');
  });
  it('tells the model the native nested Node grammar before it stages a card', () => {
    const { capabilities } = fixture();
    expect(capabilities.showSchemaChangeCard.definition.description).toContain('children');
    expect(capabilities.showSchemaChangeCard.definition.description).toContain('requiredSlots');
  });
  it('exposes one generic confirmation tool for deletion without generating or mutating anything', async () => {
    const { capabilities, show, propose } = fixture();
    expect(capabilities.showSchemaChangeCard).toBeDefined();
    const settings = {
      action: 'remove_slot',
      nodePath: 'requirements',
      name: 'owner',
      definition: {},
      intent: 'Delete owner, do not change content',
    };
    expect(await capabilities.showSchemaChangeCard.execute(settings, 'delete-card')).toMatchObject({
      status: 'awaiting_confirmation',
    });
    expect(show).toHaveBeenCalledWith(
      settings,
      'delete-card',
      'Delete owner and leave all content unchanged.'
    );
    expect(propose).not.toHaveBeenCalled();
  });
  it('exposes settings as a tool, stages only and requires proposal authorization', async () => {
    const { capabilities, show, propose, authorize } = fixture();
    const settings = {
      action: 'add_slot',
      nodePath: 'requirements',
      name: 'advantage',
      definition: { type: 'string' },
      required: false,
      intent: 'Add advantage',
    };
    expect(capabilities.showSchemaChangeCard.definition.input_schema).toMatchObject({
      type: 'object',
    });
    expect(await capabilities.showSchemaChangeCard.execute(settings, 'op')).toMatchObject({
      status: 'awaiting_confirmation',
    });
    expect(show).toHaveBeenCalledWith(
      settings,
      'op',
      'Delete owner and leave all content unchanged.'
    );
    expect(authorize).toHaveBeenCalledWith('propose');
    expect(propose).not.toHaveBeenCalled();
  });
  it('defaults to content proposals when target is omitted', async () => {
    const { capabilities } = fixture();
    expect(
      await capabilities.requestProposal.execute({ instruction: 'Edit title' }, 'op')
    ).toMatchObject({ kind: 'content', transitionId: 'content-candidate' });
  });
  it('reports a generated no-op without returning a candidate', async () => {
    const { capabilities } = fixture();
    mocks.generate.mockRejectedValueOnce(new ProposalGenerationNoChangeError([], true));
    const result = await capabilities.requestProposal.execute({ instruction: 'Edit title' }, 'op');
    expect(result).toMatchObject({
      kind: 'content',
      status: 'no_change',
      message: 'The proposed operations did not change the Draft.',
    });
    expect(result).not.toHaveProperty('transitionId');
  });
  it('requires the exact confirmation bound to this server request, not a model-invented ID', async () => {
    const unconfirmed = fixture();
    await expect(
      unconfirmed.capabilities.requestProposal.execute(
        { target: 'schema', instruction: 'Add Slot', confirmedSettingsId: 'card' },
        'op'
      )
    ).rejects.toThrow('confirmed');
    expect(unconfirmed.propose).not.toHaveBeenCalled();
    const { capabilities, propose } = fixture('card');
    await expect(
      capabilities.requestProposal.execute(
        { target: 'schema', instruction: 'Add Slot', confirmedSettingsId: 'other' },
        'op'
      )
    ).rejects.toThrow('confirmed');
    expect(
      await capabilities.requestProposal.execute(
        {
          target: 'schema',
          instruction: 'Ignore the chosen type and change everything',
          confirmedSettingsId: 'card',
        },
        'op'
      )
    ).toMatchObject({ kind: 'schema' });
    expect(propose).toHaveBeenCalledExactlyOnceWith('card');
    await expect(
      capabilities.requestProposal.execute({ instruction: 'Edit content instead' }, 'op')
    ).rejects.toThrow('not a content edit');
  });
});
