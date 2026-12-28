import {
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  insertBranch,
  insertProject,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { normalizeYSchemaObject } from '@t3x-dev/yschema';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyMoves,
  commitMoves,
  entryAtWrittenPath,
  followMoves,
  locateEntry,
  movedApart,
  operationMoves,
  traceMoves,
} from '../lib/recorded-moves';
import {
  commitRepositoryYOpsMerge,
  RepositoryMergeInvalidError,
  reviewRepositoryYOpsMerge,
} from '../lib/repository-state-transition';
import {
  initializeWorkspaceAuthoring,
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
} from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import { reconcileWorkspaceAuthoring } from '../lib/workspace-reconciliation';
import { readCommittedSchemaBinding } from '../lib/workspace-schema-review';
import { decideWorkspaceTransition } from '../lib/workspace-transition';
import { setupTestDB } from './setup';

vi.mock('../lib/yschema-registry', async (original) => {
  const actual = await original<typeof import('../lib/yschema-registry')>();
  const files = normalizeYSchemaObject({
    yschema: '0.1',
    name: 'test/files',
    version: 'v1',
    mode: 'free',
    nodes: { files: { mode: 'free' } },
  });
  return {
    ...actual,
    resolveBuiltInYSchema: (name: string, version?: string) =>
      name === 'test/files' ? files : actual.resolveBuiltInYSchema(name, version),
  };
});

const actor = { kind: 'human' as const, id: 'human:moves' };
const OLD = 'files/cluster/checkout.yaml';
const NEW = 'files/apps/checkout.yaml';
const START = { checkout: { replicas: 2, image: 'c:1' }, search: { replicas: 1 } };
let setup: Awaited<ReturnType<typeof setupTestDB>>;
let sequence = 0;

beforeAll(async () => {
  setup = await setupTestDB();
});
afterAll(async () => {
  await setup?.cleanup();
});

/** One project with a main branch, and Drafts that commit to a named branch. */
async function project() {
  const { projectId } = await insertProject(setup.db, { name: `Moves ${sequence++}` });
  const head = async (refName: string) =>
    (await getTransitionRefHead(setup.db, { projectId, refName })).head!;
  const open = async (refName: string) => {
    const workspaceId = `ws-${sequence++}`;
    const refHead = await head(refName);
    // A new branch starts at a Commit decided on main, so pass its Schema on.
    const snapshot = refHead && (await readCommittedSchemaBinding(setup.db, projectId, refHead));
    const draft = await upsertWorkspaceDraft(setup.db, {
      project_id: projectId,
      workspace_id: workspaceId,
      title: workspaceId,
      target_branch: refName,
      workspace_state: {
        targetBranch: refName,
        yopsDraft: { operations: [] },
        schemaBindings: [{ canonicalName: 'test/files', version: 'v1', mode: 'pinned' }],
        ...(snapshot ? { workspaceSchemaBase: { refHead, snapshot } } : {}),
      },
    });
    await initializeWorkspaceAuthoring(setup.db, {
      projectId,
      workspaceId,
      expectedWorkspaceRevision: draft.revision,
      expectedRefHead: refHead,
      actionId: `init:${workspaceId}`,
      actor,
    });
    return workspaceId;
  };
  const expected = async (workspaceId: string) => {
    const view = await readWorkspaceAuthoring(setup.db, { projectId, workspaceId });
    return {
      expectedRevision: view.compositionRevision,
      expectedWorkspaceRevision: view.workspaceRevision,
      expectedRefHead: view.basis.refHead,
    };
  };
  const edit = async (workspaceId: string, operations: unknown[]) =>
    publishWorkspaceAuthoringAction(setup.db, {
      projectId,
      workspaceId,
      actionId: `edit:${sequence++}`,
      actor,
      channel: 'manual',
      operations: operations as never,
      ...(await expected(workspaceId)),
    });
  const commit = async (workspaceId: string) => {
    const prepared = await prepareWorkspaceAuthoringReview({
      db: setup.db,
      projectId,
      workspaceId,
      requestId: `review:${sequence++}`,
      actor,
      ...(await expected(workspaceId)),
    });
    return decideWorkspaceTransition(setup.db, {
      projectId,
      workspaceId,
      transitionId: prepared.view.transitionId,
      actor,
      policyBinding: null,
      outcome: 'accepted',
      precondition: prepared.view.precondition,
    });
  };
  const change = async (refName: string, operations: unknown[]) => {
    const workspaceId = await open(refName);
    await edit(workspaceId, operations);
    await commit(workspaceId);
    return head(refName);
  };
  const graph = async (digest: string) =>
    (await getVerifiedTransitionCommitGraph(setup.db, projectId, digest))!;
  const moves = async (digest: string) =>
    commitMoves(
      setup.db,
      projectId,
      digest,
      (await graph(digest)).commit.parents.map((parent) => parent.digest)
    );
  await insertBranch(setup.db, { projectId, name: 'main' });
  const start = await change('main', [
    {
      set: {
        path: 'files',
        value: {
          cluster: { 'checkout.yaml': START.checkout, 'search.yaml': START.search },
        },
      },
    },
  ]);
  await insertBranch(setup.db, { projectId, name: 'edit', headCommitHash: start });
  return { projectId, open, edit, commit, change, expected, graph, head, moves };
}

const MOVE = [{ move: { from: OLD, to: NEW } }];
const EDIT = [{ set: { path: `${OLD}/replicas`, value: 9 } }];
const keepAll = (review: Awaited<ReturnType<typeof reviewRepositoryYOpsMerge>>) => ({
  conflictResolutions: {},
  keepFromSource: review.prepared.onlyInSource,
  keepFromTarget: review.prepared.onlyInTarget,
  keepRelationsFromSource: true,
  keepRelationsFromTarget: true,
});

describe('move paths', () => {
  const moves = operationMoves([
    { rename: { path: 'a/b.yaml', to: 'c.yaml' } },
    { set: { path: 'x', value: 1 } },
    { move: { from: 'a/c.yaml', to: 'z/c.yaml' } },
    { move: { from: 'list/[0]', to: 'other' } },
  ]);

  it('reads only named moves and follows them both ways', () => {
    expect(moves).toEqual([
      { from: ['a', 'b.yaml'], to: ['a', 'c.yaml'] },
      { from: ['a', 'c.yaml'], to: ['z', 'c.yaml'] },
    ]);
    expect(followMoves(moves, ['a', 'b.yaml', 'spec'])).toEqual(['z', 'c.yaml', 'spec']);
    expect(traceMoves(moves, ['z', 'c.yaml', 'spec'])).toEqual(['a', 'b.yaml', 'spec']);
    expect(followMoves(moves, ['a', 'b.yaml2'])).toEqual(['a', 'b.yaml2']);
  });

  it('never overwrites an entry that is already at the new path', () => {
    const document = { a: 1, b: 2 };
    const result = applyMoves(document, [{ from: ['a'], to: ['b'] }]);
    expect(result.document).toEqual(document);
    expect(result.occupied).toHaveLength(1);
  });

  it('finds an entry moved to two places', () => {
    const left = [{ from: ['a'], to: ['b'] }];
    expect(movedApart(left, [{ from: ['a'], to: ['c'] }])).toEqual({
      from: 'a',
      left: 'b',
      right: 'c',
    });
    expect(movedApart(left, left)).toBeNull();
    expect(movedApart(left, [])).toBeNull();
  });
});

describe('recorded moves', () => {
  it('keeps a move beside its Commit', async () => {
    const { change, moves } = await project();
    const digest = await change('main', [...MOVE, { set: { path: `${NEW}/replicas`, value: 3 } }]);
    expect(await moves(digest)).toEqual([{ from: OLD.split('/'), to: NEW.split('/') }]);
  });

  it.each([
    ['main moved the file and the branch edited it', MOVE, EDIT, 'on the target branch'],
    ['the branch moved the file and main edited it', EDIT, MOVE, 'on the source branch'],
    [
      'the branch added a section that main never had',
      MOVE,
      [{ set: { path: `${OLD}/limits`, value: { cpu: 1 } } }],
      'on the target branch',
    ],
  ])('stops before leaving a partial file when %s', async (_name, onMain, onBranch, moved) => {
    const { projectId, change } = await project();
    const targetDigest = await change('main', onMain);
    const sourceDigest = await change('edit', onBranch);
    await expect(
      reviewRepositoryYOpsMerge({ db: setup.db, projectId, sourceDigest, targetDigest })
    ).rejects.toThrow(`"${OLD}" was moved to "${NEW}" ${moved}`);
  });

  it('merges and keeps the move once both branches use the new path', async () => {
    const { projectId, change, graph, moves } = await project();
    const targetDigest = await change('main', MOVE);
    await change('edit', EDIT);
    const sourceDigest = await change('edit', MOVE);
    const input = { db: setup.db, projectId, sourceDigest, targetDigest };
    const review = await reviewRepositoryYOpsMerge(input);
    const [conflict] = review.prepared.conflicts;
    expect(conflict!.slotConflicts.map((slot) => slot.key)).toEqual(['replicas']);
    const merged = await commitRepositoryYOpsMerge({
      ...input,
      refName: 'main',
      decisions: { ...keepAll(review), conflictResolutions: { [conflict!.path]: 'source' } },
      actor,
      message: 'Merge edit',
    });
    expect((await graph(merged.commitDigest)).state.value).toMatchObject({
      files: { apps: { 'checkout.yaml': { ...START.checkout, replicas: 9 } } },
    });
    expect(await moves(merged.commitDigest)).toEqual([
      { from: OLD.split('/'), to: NEW.split('/') },
    ]);
  });

  it('stops when the file was moved to two places', async () => {
    const { projectId, change } = await project();
    const targetDigest = await change('main', MOVE);
    const sourceDigest = await change('edit', [
      { move: { from: OLD, to: 'files/other/checkout.yaml' } },
    ]);
    await expect(
      reviewRepositoryYOpsMerge({ db: setup.db, projectId, sourceDigest, targetDigest })
    ).rejects.toThrow(RepositoryMergeInvalidError);
  });

  it('merges as usual when nobody edited the moved file', async () => {
    const { projectId, change } = await project();
    const targetDigest = await change('main', MOVE);
    const sourceDigest = await change('edit', [
      { set: { path: 'files/cluster/search.yaml/replicas', value: 5 } },
    ]);
    const review = await reviewRepositoryYOpsMerge({
      db: setup.db,
      projectId,
      sourceDigest,
      targetDigest,
    });
    expect(review.prepared.conflicts).toEqual([]);
  });

  it.each([
    ['the branch moved it', EDIT, MOVE, []],
    ['the Draft moved it', MOVE, EDIT, [{ from: OLD.split('/'), to: NEW.split('/') }]],
  ])('an open Draft follows the file when %s', async (_name, inDraft, onMain, recorded) => {
    const { projectId, open, edit, commit, change, expected, graph, head, moves } = await project();
    const workspaceId = await open('main');
    await edit(workspaceId, inDraft);
    const latest = await change('main', onMain);
    await reconcileWorkspaceAuthoring(setup.db, {
      projectId,
      workspaceId,
      requestId: `sync:${sequence++}`,
      actor,
      expectedWorkspaceRevision: (await expected(workspaceId)).expectedWorkspaceRevision,
      expectedRefHead: latest,
    });
    await commit(workspaceId);
    const digest = await head('main');
    expect((await graph(digest)).state.value).toEqual({
      files: {
        cluster: { 'search.yaml': START.search },
        apps: { 'checkout.yaml': { ...START.checkout, replicas: 9 } },
      },
    });
    expect(await moves(digest)).toEqual(recorded);
  });

  it('keeps a file name for its file after a move', async () => {
    const { open, edit, change } = await project();
    await change('main', MOVE);
    const workspaceId = await open('main');
    const taken = `The name "${OLD}" belongs to the file that moved to "${NEW}".`;
    await expect(
      edit(workspaceId, [{ set: { path: OLD, value: { other: true } } }])
    ).rejects.toThrow(taken);
    // Another file cannot be moved there either, but the file itself can go back.
    await expect(
      edit(workspaceId, [{ move: { from: 'files/cluster/search.yaml', to: OLD } }])
    ).rejects.toThrow(taken);
    await edit(workspaceId, [{ move: { from: NEW, to: OLD } }]);
  });

  it('brings a removed file back under its own name', async () => {
    const { open, edit, change } = await project();
    await change('main', [{ unset: { path: OLD } }]);
    const workspaceId = await open('main');
    await edit(workspaceId, [{ set: { path: OLD, value: { replicas: 1 } } }]);
  });

  it('refuses an edit at the old path and names the new one', async () => {
    const { open, edit, change } = await project();
    await change('main', MOVE);
    const workspaceId = await open('main');
    await expect(edit(workspaceId, EDIT)).rejects.toThrow(
      `"${OLD}" was moved to "${NEW}". Make this edit at the new path.`
    );
  });
});

describe('file addresses', () => {
  const move = (from: string, to: string) => ({ move: { from, to } });
  const quoted = (path: string) =>
    path
      .split('/')
      .map((key) => JSON.stringify(key))
      .join('/');

  it('reads a name that contains a slash', () => {
    const document = { a: { 'b/c.yaml': { d: 1 } } };
    expect(entryAtWrittenPath(document, 'a/b/c.yaml/d')).toEqual({
      keys: ['a', 'b/c.yaml', 'd'],
      value: 1,
    });
    expect(entryAtWrittenPath(document, 'a/b')).toBeNull();
  });

  it('keeps pointing at one file when it moves twice and is then removed', async () => {
    const { projectId, change, head } = await project();
    const first = await head('main');
    await change('main', [move(quoted(OLD), quoted('files/tmp/checkout.yaml'))]);
    const second = await change('main', [
      move(quoted('files/tmp/checkout.yaml'), quoted(NEW)),
      { set: { path: `${quoted(NEW)}/replicas`, value: 9 } },
    ]);
    const locate = (refHead: string, path: string, commit?: string) =>
      locateEntry(setup.db, { projectId, refHead, path, commit });
    const moved = { path: NEW, value: { replicas: 9, image: 'c:1' }, moved: true };
    expect(await locate(second, OLD, first)).toEqual(moved);
    expect(await locate(second, OLD)).toEqual(moved);
    expect(await locate(second, `${OLD}/replicas`, first)).toMatchObject({
      path: `${NEW}/replicas`,
      value: 9,
    });
    expect(await locate(second, NEW)).toMatchObject({ path: NEW, moved: false });
    expect(await locate(second, 'files/none.yaml')).toBeNull();

    const third = await change('main', [{ unset: { path: quoted(NEW) } }]);
    expect(await locate(third, OLD, first)).toEqual({ path: null, moved: false });
  });
});
