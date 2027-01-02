import { type DraftDocument, placeDraftOperations, writtenDocument } from '@t3x-dev/application';
import { applyNativeYOps, createRepositorySemanticState, yvalueToTrees } from '@t3x-dev/core';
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
  lineUpMoves,
  locateEntry,
  movedApart,
  operationMoves,
  reservedFileName,
  traceMoves,
} from '../lib/recorded-moves';
import {
  commitRepositoryYOpsMerge,
  decideRepositoryYOpsMerge,
  RepositoryMergeInvalidError,
  reviewRepositoryYOpsMerge,
} from '../lib/repository-state-transition';
import { proposeTransition } from '../lib/transition-control-plane';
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

type Stored = 'files' | 'trees';
/** The same files, in a project that keeps its content as trees. */
const asTrees = (files: object) =>
  createRepositorySemanticState({ trees: yvalueToTrees({ files } as never), relations: [] }).value;
const contentOf = (graph: { state: { value: unknown } }) =>
  writtenDocument(graph.state.value as DraftDocument);

/** One project with a main branch, and Drafts that commit to a named branch. */
async function project(stored: Stored = 'files') {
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
      placeEdits: true,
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
  const files = {
    cluster: { 'checkout.yaml': START.checkout, 'search.yaml': START.search },
  };
  const start = await change(
    'main',
    stored === 'files'
      ? [{ set: { path: 'files', value: files } }]
      : Object.entries(asTrees(files) as object).map(([path, value]) => ({ set: { path, value } }))
  );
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

  it('writes a move as the five words, with the folders it needs', () => {
    const result = applyMoves({ a: { x: 1, 'b.yaml': 2 } }, [
      { from: ['a', 'x'], to: ['a', 'y'] },
      { from: ['a', 'b.yaml'], to: ['c', 'd/e', 'b.yaml'] },
    ]);
    expect(result.steps).toEqual([
      { rename: '/a/x', to: 'y' },
      { add: {}, in: '', name: 'c' },
      { add: {}, in: '/c', name: 'd/e' },
      { move: '/a/b.yaml', in: '/c/d~1e', name: 'b.yaml' },
    ]);
    expect(result.document).toEqual({ a: { y: 1 }, c: { 'd/e': { 'b.yaml': 2 } } });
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

describe('lining up two branches', () => {
  const move = (from: string, to: string) => ({ from: from.split('/'), to: to.split('/') });
  const base = { a: { x: { n: 1 }, y: 1 }, z: 1 };

  it('moves a folder and what left it, and leaves the side that moved them alone', () => {
    const source = { b: { y: 1 }, c: { n: 1 }, z: 1 };
    const target = { a: { x: { n: 2 }, y: 2 }, z: 1 };
    const lined = lineUpMoves(
      { base, source, target },
      { source: [move('a', 'b'), move('b/x', 'c')], target: [] }
    );
    expect(lined).toEqual({
      stuck: null,
      versions: {
        base: { b: { y: 1 }, c: { n: 1 }, z: 1 },
        source,
        target: { b: { y: 2 }, c: { n: 2 }, z: 1 },
      },
    });
    expect(lined.versions.source).toBe(source);
  });

  it('leaves everything as it is when nobody edited what moved', () => {
    const versions = { base, source: { b: base.a, z: 1 }, target: { ...base, z: 2 } };
    expect(lineUpMoves(versions, { source: [move('a', 'b')], target: [] }).versions).toEqual(
      versions
    );
  });

  it('stops when the new place is taken or also moved', () => {
    const source = { b: base.a, z: 1 };
    const edited = { x: { n: 2 }, y: 1 };
    expect(
      lineUpMoves(
        { base, source, target: { a: edited, b: 'other', z: 1 } },
        { source: [move('a', 'b')], target: [] }
      ).stuck
    ).toEqual({ from: 'a', to: 'b', side: 'source' });
    expect(
      lineUpMoves(
        {
          base: { ...base, d: {} },
          source: { d: { a: base.a }, z: 1 },
          target: { a: edited, e: {}, z: 1 },
        },
        { source: [move('a', 'd/a')], target: [move('d', 'e')] }
      ).stuck
    ).toEqual({ from: 'a', to: 'd/a', side: 'source' });
  });

  it('takes the relations of a moved section along', () => {
    const trees = (key: string, n: number, relations: object[]) =>
      createRepositorySemanticState({
        trees: [{ key, slots: { n }, children: [] }],
        relations: relations as never,
      }).value;
    const ends = (key: string) => [
      { from: key, to: key, type: 'follows' },
      { from: 'a', from_project: 'other', to: key, type: 'follows' },
    ];
    const { versions, stuck } = lineUpMoves(
      {
        base: trees('a', 1, ends('a')),
        source: trees('b', 1, ends('b')),
        target: trees('a', 2, ends('a')),
      },
      { source: [move('a', 'b')], target: [] }
    );
    expect(stuck).toBeNull();
    expect(versions.base).toEqual(versions.source);
    expect(versions.target).toEqual(trees('b', 2, ends('b')));
  });
});

describe.each<Stored>(['files', 'trees'])('recorded moves in a project kept as %s', (stored) => {
  it('keeps a move beside its Commit', async () => {
    const { change, moves } = await project(stored);
    const digest = await change('main', [...MOVE, { set: { path: `${NEW}/replicas`, value: 3 } }]);
    expect(await moves(digest)).toEqual([{ from: OLD.split('/'), to: NEW.split('/') }]);
  });

  const LIMITS = [{ set: { path: `${OLD}/limits`, value: { cpu: 1 } } }];
  it.each([
    ['main moved the file and the branch edited it', MOVE, EDIT, { replicas: 9 }],
    ['the branch moved the file and main edited it', EDIT, MOVE, { replicas: 9 }],
    ['the branch added a section', MOVE, LIMITS, { limits: { cpu: 1 } }],
    ['both moved it and one edited it', MOVE, [...EDIT, ...MOVE], { replicas: 9 }],
  ])('merges by itself when %s', async (_name, onMain, onBranch, edited) => {
    const { projectId, change, graph, moves } = await project(stored);
    const targetDigest = await change('main', onMain);
    const sourceDigest = await change('edit', onBranch);
    const input = { db: setup.db, projectId, sourceDigest, targetDigest };
    const review = await reviewRepositoryYOpsMerge(input);
    expect(review.changes.filter((one) => one.conflict)).toEqual([]);
    const merged = await commitRepositoryYOpsMerge({
      ...input,
      refName: 'main',
      decisions: await decideRepositoryYOpsMerge({ ...input, choices: {} }),
      actor,
      message: 'Merge edit',
    });
    const commit = await graph(merged.commitDigest);
    expect(contentOf(commit)).toEqual({
      files: {
        cluster: { 'search.yaml': START.search },
        apps: { 'checkout.yaml': { ...START.checkout, ...edited } },
      },
    });
    // The commit still starts from what main really holds, and names both real versions.
    expect(commit.effect.base.digest).toBe((await graph(targetDigest)).effect.result.digest);
    expect(commit.effect.inputs[1]!.object.digest).toBe(
      (await graph(sourceDigest)).effect.result.digest
    );
    expect(await moves(merged.commitDigest)).toEqual(
      onBranch.some((operation) => 'move' in operation)
        ? [{ from: OLD.split('/'), to: NEW.split('/') }]
        : []
    );
  });

  it('asks only about the field that both changed in a moved file', async () => {
    const { projectId, change, graph } = await project(stored);
    const targetDigest = await change('main', [
      ...MOVE,
      { set: { path: `${NEW}/replicas`, value: 4 } },
    ]);
    const sourceDigest = await change('edit', EDIT);
    const input = { db: setup.db, projectId, sourceDigest, targetDigest };
    const { changes } = await reviewRepositoryYOpsMerge(input);
    expect(changes).toMatchObject([
      { node: NEW, path: '/replicas', conflict: true, source: 9, target: 4 },
    ]);
    const merged = await commitRepositoryYOpsMerge({
      ...input,
      refName: 'main',
      decisions: await decideRepositoryYOpsMerge({
        ...input,
        choices: { [changes[0]!.id]: 'source' },
      }),
      actor,
      message: 'Merge edit',
    });
    expect(contentOf(await graph(merged.commitDigest))).toMatchObject({
      files: { apps: { 'checkout.yaml': { ...START.checkout, replicas: 9 } } },
    });
  });

  it('keeps links to an older place working after both branches moved a file', async () => {
    const { projectId, change, graph } = await project(stored);
    const targetDigest = await change('main', MOVE);
    const sourceDigest = await change('edit', [...EDIT, ...MOVE]);
    const input = { db: setup.db, projectId, sourceDigest, targetDigest };
    const merged = await commitRepositoryYOpsMerge({
      ...input,
      refName: 'main',
      decisions: await decideRepositoryYOpsMerge({ ...input, choices: {} }),
      actor,
      message: 'Merge edit',
    });
    for (const [commit, path] of [
      [(await graph(targetDigest)).commit.parents[0]!.digest, OLD],
      [sourceDigest, NEW],
    ] as const)
      expect(
        await locateEntry(setup.db, { projectId, refHead: merged.commitDigest, path, commit })
      ).toMatchObject({ path: NEW });
  });

  it('tells a pull request what the branch moved in total', async () => {
    const { projectId, change, head } = await project(stored);
    const targetDigest = await head('main');
    const away = 'files/other/search.yaml';
    await change('edit', [{ move: { from: OLD, to: 'files/other/checkout.yaml' } }]);
    await change('edit', [
      { move: { from: 'files/cluster/search.yaml', to: away } },
      { set: { path: 'files/other/checkout.yaml/replicas', value: 9 } },
    ]);
    const sourceDigest = await change('edit', [
      { move: { from: 'files/other/checkout.yaml', to: NEW } },
      { move: { from: away, to: 'files/cluster/search.yaml' } },
    ]);
    const input = { db: setup.db, projectId, sourceDigest, targetDigest };
    // The file that went back did not move.
    expect((await reviewRepositoryYOpsMerge(input)).moves).toEqual([{ from: OLD, to: NEW }]);
  });

  it('stops when the file was moved to two places', async () => {
    const { projectId, change } = await project(stored);
    const targetDigest = await change('main', MOVE);
    const sourceDigest = await change('edit', [
      { move: { from: OLD, to: 'files/other/checkout.yaml' } },
    ]);
    await expect(
      reviewRepositoryYOpsMerge({ db: setup.db, projectId, sourceDigest, targetDigest })
    ).rejects.toThrow(RepositoryMergeInvalidError);
  });

  it('merges as usual when nobody edited the moved file', async () => {
    const { projectId, change } = await project(stored);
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
    const { projectId, open, edit, commit, change, expected, graph, head, moves } =
      await project(stored);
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
    expect(contentOf(await graph(digest))).toEqual({
      files: {
        cluster: { 'search.yaml': START.search },
        apps: { 'checkout.yaml': { ...START.checkout, replicas: 9 } },
      },
    });
    expect(await moves(digest)).toEqual(recorded);
  });

  it('keeps a file name for its file after a move', async () => {
    const { open, edit, change } = await project(stored);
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

  describe('a new file with a name that another file left', () => {
    const NOTE = 'files/cluster/plan.yaml';
    const KEPT = 'files/cluster/kept.yaml';
    const add = (owner: string) => [{ set: { path: NOTE, value: { owner } } }];
    const taken = `The name "${NOTE}" belongs to the file that moved to "${KEPT}".`;
    /** main adds a file and moves it. The other branch or Draft never sees that. */
    const onMain = async (change: Awaited<ReturnType<typeof project>>['change']) => {
      await change('main', add('main'));
      return change('main', [{ move: { from: NOTE, to: KEPT } }]);
    };

    it('stops a merge until the new file has its own name', async () => {
      const { projectId, change, graph } = await project(stored);
      const targetDigest = await onMain(change);
      const added = await change('edit', add('edit'));
      const merge = (sourceDigest: string) => ({
        db: setup.db,
        projectId,
        sourceDigest,
        targetDigest,
      });
      await expect(reviewRepositoryYOpsMerge(merge(added))).rejects.toThrow(
        `The new file "${NOTE}" on the source branch uses the name of the file that moved to "${KEPT}"`
      );
      await expect(
        reviewRepositoryYOpsMerge({
          db: setup.db,
          projectId,
          sourceDigest: targetDigest,
          targetDigest: added,
        })
      ).rejects.toThrow('on the target branch');

      const own = 'files/cluster/own.yaml';
      const renamed = await change('edit', [{ move: { from: NOTE, to: own } }]);
      const merged = await commitRepositoryYOpsMerge({
        ...merge(renamed),
        refName: 'main',
        decisions: keepAll(await reviewRepositoryYOpsMerge(merge(renamed))),
        actor,
        message: 'Merge edit',
      });
      expect(contentOf(await graph(merged.commitDigest))).toMatchObject({
        files: { cluster: { 'kept.yaml': { owner: 'main' }, 'own.yaml': { owner: 'edit' } } },
      });
      // Each link still opens its own file, although both files once had the same name.
      const locate = (commit: string, path: string) =>
        locateEntry(setup.db, { projectId, refHead: merged.commitDigest, path, commit });
      expect(await locate(added, NOTE)).toMatchObject({ path: own, value: { owner: 'edit' } });
      expect(await locate(targetDigest, KEPT)).toMatchObject({ path: KEPT });
      expect(await locate(added, OLD)).toMatchObject({ path: OLD });
    });

    // Files added to one folder on both sides already need a choice in a project kept as trees.
    it.skipIf(stored === 'trees')(
      'stops a synced Draft at Review and accepts a new name',
      async () => {
        const { projectId, open, edit, commit, change, expected, graph, head } =
          await project(stored);
        const workspaceId = await open('main');
        await edit(workspaceId, add('draft'));
        const latest = await onMain(change);
        await reconcileWorkspaceAuthoring(setup.db, {
          projectId,
          workspaceId,
          requestId: `sync:${sequence++}`,
          actor,
          expectedWorkspaceRevision: (await expected(workspaceId)).expectedWorkspaceRevision,
          expectedRefHead: latest,
        });
        await expect(commit(workspaceId)).rejects.toThrow(taken);
        await edit(workspaceId, [{ move: { from: NOTE, to: 'files/cluster/own.yaml' } }]);
        await commit(workspaceId);
        expect((await graph(await head('main'))).state.value).toMatchObject({
          files: { cluster: { 'kept.yaml': { owner: 'main' }, 'own.yaml': { owner: 'draft' } } },
        });
      }
    );

    it('stops a Proposal from an agent, but lets the same file go back', async () => {
      const { projectId, change, graph } = await project(stored);
      const refHead = await onMain(change);
      const document = (await graph(refHead)).state.value;
      const check = (operations: never[]) => {
        const placed = placeDraftOperations(document as DraftDocument, operations);
        const result = applyNativeYOps(document as never, placed);
        return reservedFileName(setup.db, {
          projectId,
          refHead,
          before: document,
          after: result.doc,
          draftMoves: operationMoves(operations),
        });
      };
      expect(await check(add('agent') as never)).toEqual({ name: NOTE, owner: KEPT });
      expect(await check([{ move: { from: KEPT, to: NOTE } }] as never)).toBeNull();
      const { workspaceId } = { workspaceId: `agent-${sequence++}` };
      const draft = await upsertWorkspaceDraft(setup.db, {
        project_id: projectId,
        workspace_id: workspaceId,
        title: workspaceId,
        target_branch: 'main',
        workspace_state: { targetBranch: 'main' },
      });
      await expect(
        proposeTransition({
          db: setup.db,
          projectId,
          requestId: `propose:${sequence++}`,
          actor,
          request: {
            kind: 'structured_yops',
            workspaceId,
            why: 'Add a plan',
            ifRevision: draft.revision,
            operations: add('agent'),
          } as never,
        })
      ).rejects.toThrow(taken);
    });
  });

  it('brings a removed file back under its own name', async () => {
    const { open, edit, change } = await project(stored);
    await change('main', [{ unset: { path: OLD } }]);
    const workspaceId = await open('main');
    await edit(workspaceId, [{ set: { path: OLD, value: { replicas: 1 } } }]);
  });

  it('refuses an edit at the old path and names the new one', async () => {
    const { open, edit, change } = await project(stored);
    await change('main', MOVE);
    const workspaceId = await open('main');
    await expect(edit(workspaceId, EDIT)).rejects.toThrow(
      `"${OLD}" was moved to "${NEW}". Make this edit at the new path.`
    );
  });
});

describe.each<Stored>(['files', 'trees'])('file addresses in a project kept as %s', (stored) => {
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

  it('does not open another file that was moved to the name of a removed one', async () => {
    const { projectId, change, head } = await project(stored);
    const commit = await head('main');
    await change('main', [{ unset: { path: OLD } }]);
    await change('main', [move('files/cluster/search.yaml', OLD)]);
    const refHead = await head('main');
    const at = (path: string) => locateEntry(setup.db, { projectId, refHead, path, commit });
    expect(await at(OLD)).toMatchObject({ path: null });
    expect(await at('files/cluster/search.yaml')).toMatchObject({ path: OLD, moved: true });
  });

  it('keeps pointing at one file when it moves twice and is then removed', async () => {
    const { projectId, change, head } = await project(stored);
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
