import { createDraftActionLedger, type DraftYOp, publishDraftAction } from '@t3x-dev/application';
import type { AnyDB } from '@t3x-dev/storage';
import { normalizeYSchemaObject, validateTree } from '@t3x-dev/yschema';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ materials: vi.fn(), sources: vi.fn() }));
vi.mock('@t3x-dev/storage', async (original) => ({
  ...(await original<typeof import('@t3x-dev/storage')>()),
  findMaterialsByIds: mocks.materials,
  listChangeSources: mocks.sources,
}));

import { workspaceProvenance } from '../lib/workspace-provenance';

const tree = { product: { title: 'Supported title' } };
const schema = normalizeYSchemaObject({
  yschema: '0.1',
  name: 'Evidence',
  nodes: { product: { slots: { title: { type: 'string', provenanceRequired: true } } } },
});
it('uses the same server-resolved evidence for preparation and complete Review, rejecting foreign or stale materials', async () => {
  const workspace = { sourceBundle: [{ materialId: 'source', contentHash: 'hash' }] };
  mocks.materials.mockResolvedValue([{ id: 'source', project_id: 'target', content_hash: 'hash' }]);
  const evidence = await workspaceProvenance({} as AnyDB, 'target', workspace, tree, {
    workspaceId: 'ws',
  });
  expect(validateTree({ schema, tree, provenanceByPath: evidence }).ready).toBe(true);
  for (const material of [
    { id: 'source', project_id: 'foreign', content_hash: 'hash' },
    { id: 'source', project_id: 'target', content_hash: 'different' },
  ]) {
    mocks.materials.mockResolvedValue([material]);
    const denied = await workspaceProvenance({} as AnyDB, 'target', workspace, tree, {
      workspaceId: 'ws',
    });
    expect(denied).toEqual({});
    expect(validateTree({ schema, tree, provenanceByPath: denied })).toMatchObject({
      ready: false,
      gaps: [expect.objectContaining({ code: 'REQUIRED_EVIDENCE_MISSING' })],
    });
  }
});

beforeEach(() => mocks.sources.mockResolvedValue(new Map()));
const person = { kind: 'human' as const, id: 'user:dana' };
type Edit = [channel: 'manual' | 'mcp' | 'import', operation: DraftYOp];
/** Which values still need a source after these edits, on the values given. */
async function unsupported(edits: Edit[], final: Record<string, unknown>) {
  let ledger = createDraftActionLedger({});
  for (const [index, [channel, operation]] of edits.entries()) {
    const result = publishDraftAction(ledger, {
      actionId: `edit-${index}`,
      actor: person,
      channel,
      operations: [operation],
      expectedRevision: ledger.compositionRevision,
      publishedAt: '2026-12-29T00:00:00.000Z',
    });
    if (result.kind !== 'published') throw new Error(result.kind);
    ledger = result.ledger;
  }
  const rootKey = 'product';
  const evidence = await workspaceProvenance(
    {} as AnyDB,
    'target',
    { authoringLedger: ledger, schemaBindings: [{ rootKey }] },
    final as never,
    { workspaceId: 'ws' }
  );
  return Object.keys(final).filter((path) => !evidence[path]);
}
const set = (path: string, value: string): DraftYOp => ({ set: { path, value } }) as DraftYOp;

it('counts a value that a person typed as from them, but not one an AI tool sent or a copy filled in', async () => {
  expect(
    await unsupported([['manual', set('product/title', 'Typed')]], { title: 'Typed' })
  ).toEqual([]);
  for (const channel of ['mcp', 'import'] as const)
    expect(await unsupported([[channel, set('product/title', 'Sent')]], { title: 'Sent' })).toEqual(
      ['title']
    );
});

it('never turns an AI value into a typed one by undoing, renaming or editing beside it', async () => {
  const sent: Edit = ['mcp', set('product/title', 'Sent')];
  expect(
    await unsupported(
      [sent, ['manual', set('product/title', 'Typed')], ['manual', set('product/title', 'Sent')]],
      { title: 'Sent' }
    )
  ).toEqual(['title']);
  expect(
    await unsupported(
      [sent, ['manual', { rename: { path: 'product/title', to: 'name' } } as DraftYOp]],
      {
        name: 'Sent',
      }
    )
  ).toEqual(['name']);
  expect(
    await unsupported([sent, ['manual', set('product/owner', 'Dana')]], {
      title: 'Sent',
      owner: 'Dana',
    })
  ).toEqual(['title']);
});

it('keeps a typed value typed when it is renamed, and drops it when an AI tool changes it', async () => {
  const typed: Edit = ['manual', set('product/title', 'Typed')];
  expect(
    await unsupported(
      [typed, ['manual', { rename: { path: 'product/title', to: 'name' } } as DraftYOp]],
      {
        name: 'Typed',
      }
    )
  ).toEqual([]);
  expect(
    await unsupported([typed, ['mcp', set('product/title', 'Sent')]], { title: 'Sent' })
  ).toEqual(['title']);
});

it('accepts what an AI tool sent once a person verified its source, until the value changes again', async () => {
  const edits: Edit[] = [['mcp', set('product/title', 'Sent')]];
  const source = { quote: 'Call it Sent', createdAt: '' };
  mocks.sources.mockResolvedValue(new Map([['edit-0', source]]));
  expect(await unsupported(edits, { title: 'Sent' })).toEqual(['title']);
  const confirmation = { actorId: 'user:dana', confirmedAt: '' };
  mocks.sources.mockResolvedValue(new Map([['edit-0', { ...source, confirmation }]]));
  expect(await unsupported(edits, { title: 'Sent' })).toEqual([]);
  edits.push(['mcp', set('product/title', 'Changed')]);
  expect(await unsupported(edits, { title: 'Changed' })).toEqual(['title']);
});
