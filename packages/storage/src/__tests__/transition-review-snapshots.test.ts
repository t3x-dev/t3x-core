import {
  describeTransitionObject,
  type Effect,
  type ProposalStatement,
  type State,
} from '@t3x-dev/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import { listProjectCheckRecords } from '../queries/project-check-records';
import {
  createTransitionProposalMembership,
  digestTransitionPreparationCanonicalJson,
  digestTransitionRequestCanonicalJson,
} from '../queries/transition-memberships';
import {
  getLatestTransitionReviewSnapshot,
  getTransitionReviewSnapshot,
  saveTransitionReviewSnapshot,
  TransitionReviewSnapshotConflictError,
} from '../queries/transition-review-snapshots';
import { createTestDB } from './setup';

const ACTOR = { kind: 'agent' as const, id: 'agent:review-snapshot-test' };
const POLICY_DIGEST = `sha256:${'f'.repeat(64)}`;
const REVIEW_DIGEST = `sha256:${'9'.repeat(64)}`;

function digest(seed: string): string {
  return `sha256:${seed.repeat(64).slice(0, 64)}`;
}

function transitionGraph(suffix: string) {
  const base: State = {
    schema: 't3x/state/v1',
    codec: { mediaType: 'application/yaml', version: '1' },
    value: { value: `before-${suffix}` },
  };
  const result: State = {
    schema: 't3x/state/v1',
    codec: { mediaType: 'application/yaml', version: '1' },
    value: { value: suffix },
  };
  const effect: Effect = {
    schema: 't3x/effect/v1',
    base: describeTransitionObject(base),
    driver: {
      protocol: 't3x.dev/test-driver',
      protocolVersion: '1',
      specDigest: digest('a'),
    },
    operations: [{ op: 'set', path: '/value', value: suffix }],
    inputs: [],
    result: describeTransitionObject(result),
  };
  const proposal: ProposalStatement = {
    schema: 't3x/statement/v1',
    subjects: [describeTransitionObject(effect)],
    actor: ACTOR,
    predicateType: 't3x.proposal/v1',
    predicate: {
      intent: { mode: 'inferred', value: `Set value to ${suffix}`, evidence: [] },
      rationale: { mode: 'authored', value: `Exercise ${suffix}`, evidence: [] },
    },
  };
  return { base, result, effect, proposal };
}

async function transitionMembership(projectId: string, suffix: string, preparation?: object) {
  const graph = transitionGraph(suffix);
  const requestCanonicalJson = JSON.stringify({
    kind: 'structured_yops',
    workspace_id: `ws_review_${suffix}`,
  });
  return createTransitionProposalMembership(db, {
    projectId,
    workspaceId: `ws_review_${suffix}`,
    workspaceRevision: 1,
    refName: 'main',
    refHead: null,
    ...(preparation
      ? {
          preparationCanonicalJson: JSON.stringify(preparation),
          preparationDigest: digestTransitionPreparationCanonicalJson(JSON.stringify(preparation)),
        }
      : {}),
    requestKind: 'structured_yops',
    requestCanonicalJson,
    requestDigest: digestTransitionRequestCanonicalJson(requestCanonicalJson),
    requestId: `request:${suffix}`,
    actor: ACTOR,
    ...graph,
  });
}

function snapshot(input: {
  projectId: string;
  workspaceId: string;
  transitionId: string;
  suffix: string;
  createdAt?: string;
}) {
  const snapshotDigest = digest(input.suffix);
  const snapshotId = `rvs_${input.suffix.repeat(32).slice(0, 32)}`;
  const createdAt = input.createdAt ?? `2026-08-17T00:00:0${input.suffix.length}.000Z`;
  const review = {
    digest: REVIEW_DIGEST,
    precondition: {
      workspaceRevision: 1,
      refName: 'main',
      refHead: null,
      effectDigest: digest('1'),
      proposalDigest: digest('2'),
      statementDigests: [digest('3')],
      policyDigest: POLICY_DIGEST,
    },
  };
  const objects = {
    base: { kind: 'state', schema: 't3x/state/v1', digest: digest('4') },
    result: { kind: 'state', schema: 't3x/state/v1', digest: digest('5') },
    effect: { kind: 'effect', schema: 't3x/effect/v1', digest: digest('1') },
    proposal: { kind: 'statement', schema: 't3x/statement/v1', digest: digest('2') },
    statements: [],
  };
  const reviewSnapshot = {
    schema: 't3x.application/review-snapshot/v1',
    version: 1,
    snapshotId,
    snapshotDigest,
    createdAt,
    projectId: input.projectId,
    workspaceId: input.workspaceId,
    transitionId: input.transitionId,
    request: {
      kind: 'structured_yops',
      id: `request:${input.suffix}`,
      createdAt: '2026-08-17T00:00:00.000Z',
    },
    review,
    objects,
    transition: { schema: 't3x.dev/test-transition-view/v1' },
  };
  return {
    reviewSnapshot,
    changeProjection: {
      schema: 't3x.application/change-projection/v1',
      version: 1,
      authoritative: false,
      source: {
        kind: 'review_snapshot',
        snapshotId,
        snapshotDigest,
        snapshotCreatedAt: createdAt,
      },
      projectId: input.projectId,
      workspaceId: input.workspaceId,
      transitionId: input.transitionId,
      title: `Snapshot ${input.suffix}`,
      status: 'reviewing',
      review: {
        digest: REVIEW_DIGEST,
        refName: 'main',
        refHead: null,
        workspaceRevision: 1,
        policyDigest: POLICY_DIGEST,
      },
      objects,
      checks: {},
      actions: {},
    },
  };
}

let db: AnyDB;
let sql: Awaited<ReturnType<typeof createTestDB>>['sql'];
let cleanup: () => Promise<void>;

beforeAll(async () => {
  const setup = await createTestDB();
  db = setup.db;
  sql = setup.sql;
  cleanup = setup.cleanup;
  await sql.unsafe(`
    INSERT INTO projects (project_id, name, created_at)
    VALUES ('proj_review_snapshots', 'Review snapshot tests', NOW())
  `);
});

afterAll(async () => cleanup());

describe('Transition review snapshots', () => {
  it.each([
    undefined,
    { schemaReview: { contentValidation: 'not_applicable' } },
  ])('reads applicability from the exact frozen preparation %j', async (preparation) => {
    const created = await transitionMembership(
      'proj_review_snapshots',
      preparation ? 'applicable' : 'legacy',
      preparation
    );
    const artifacts = snapshot({
      projectId: 'proj_review_snapshots',
      workspaceId: created.membership.workspaceId,
      transitionId: created.membership.transitionId,
      suffix: preparation ? 'c' : 'd',
    });
    await saveTransitionReviewSnapshot(db, {
      projectId: 'proj_review_snapshots',
      workspaceId: created.membership.workspaceId,
      transitionId: created.membership.transitionId,
      snapshot: artifacts.reviewSnapshot,
      changeProjection: artifacts.changeProjection,
    });
    const input = {
      projectId: 'proj_review_snapshots',
      id: `review:${artifacts.reviewSnapshot.snapshotId}`,
      limit: 1,
    };
    const [record] = await listProjectCheckRecords(db, input);
    expect(record.payload.content_validation).toBe(preparation ? 'not_applicable' : null);
    expect(await listProjectCheckRecords(db, { ...input, projectId: 'other' })).toEqual([]);
  });

  it('projects only the frozen operation name, path and count for Run headings', async () => {
    const projectId = 'proj_review_snapshots';
    const {
      membership: { workspaceId, transitionId },
    } = await transitionMembership(projectId, 'heading');
    const scope = { projectId, workspaceId, transitionId };
    const driver = { protocol: 't3x.dev/yops', protocolVersion: '1' };
    async function read(suffix: string, change: object) {
      const { reviewSnapshot, changeProjection } = snapshot({ ...scope, suffix });
      await saveTransitionReviewSnapshot(db, {
        ...scope,
        changeProjection,
        snapshot: { ...reviewSnapshot, transition: { ...reviewSnapshot.transition, change } },
      });
      const input = { projectId, id: 'review:' + reviewSnapshot.snapshotId, limit: 1 };
      const [summary] = await listProjectCheckRecords(db, { ...input, summary: true });
      const [detail] = await listProjectCheckRecords(db, input);
      expect(summary.payload.review_digest).toBe(REVIEW_DIGEST);
      expect(JSON.stringify(summary.payload)).not.toContain('private value');
      expect(summary.payload.operation_preview).toEqual(detail.payload.operation_preview);
      return summary.payload.operation_preview;
    }
    const path =
      'content/trees/[key=candidate]/children/[key=items]/children/[key=slots]/slots/title';
    const operations = [
      { set: { path, value: 'private value' } },
      { unset: { path: 'list/tags' } },
    ];
    expect(await read('e', { driver, operations })).toEqual({
      name: 'set',
      path,
      location: 'items/slots/title',
      total: 2,
    });
    const search = (q: string) =>
      listProjectCheckRecords(db, {
        projectId,
        workspace: workspaceId,
        summary: true,
        q,
        limit: 10,
      });
    const children = 'content/trees/[key=candidate]/children/[key=items]/children';
    expect(await read('b', { driver, operations: [{ assert: { path: children } }] })).toMatchObject(
      {
        location: 'items/children',
      }
    );
    const quoted = 'content/trees/[key=candidate]/children/[key="a/b"]/slots/name';
    expect(await read('a', { driver, operations: [{ set: { path: quoted } }] })).toMatchObject({
      location: quoted,
    });
    expect(await read('f', { driver, operations: [] })).toBeNull();
    expect(await read('9', { driver: { ...driver, protocol: 'other' }, operations })).toBeNull();
    expect(
      await read('0', { driver, operations: [{ set: { path: 'a'.repeat(321) } }] })
    ).toBeNull();
    // The five words of version 2 hold their place in the word itself.
    const words = { ...driver, protocolVersion: '2' };
    const place = path.replace('title', 'name');
    const step = (suffix: string, operation: object, used = words) =>
      read(suffix, { driver: used, operations: [operation] });
    expect(await step('a1', { set: `/${place}`, to: 'private value' })).toEqual({
      name: 'set',
      path: place,
      location: 'items/slots/name',
      total: 1,
    });
    expect(await step('a2', { add: 'private value', in: '/trip', name: 'hotel' })).toMatchObject({
      name: 'add',
      path: 'trip/hotel',
    });
    expect(await step('a3', { add: 'private value', in: '/tags' })).toMatchObject({
      name: 'add',
      path: 'tags',
    });
    expect(await step('a4', { move: '/trip/hotel', in: '/old' })).toMatchObject({
      name: 'move',
      path: 'trip/hotel',
    });
    expect(await step('a5', { set: '/a', to: 1 }, driver)).toBeNull();
    expect(await step('a6', { set: { path: 'a', value: 1 } })).toBeNull();
    expect(await search('Set items/slots/title +1 more')).toHaveLength(1);
    expect(await search('items/children')).toHaveLength(1);
    expect(await search(path)).toHaveLength(1);
    expect(await search('private value')).toHaveLength(0);
    expect(await search('list/tags')).toHaveLength(0);
  });

  it('only identifies an unambiguous pre-decision review for the exact History commit', async () => {
    const projectId = 'proj_review_snapshots';
    const {
      membership: { workspaceId, transitionId },
    } = await transitionMembership(projectId, 'history');
    const scope = { projectId, workspaceId, transitionId };
    const commit = digest('a');
    async function add(suffix: string, status: 'review' | 'mismatch' | 'receipt') {
      const { reviewSnapshot: fixed, changeProjection } = snapshot({ ...scope, suffix });
      const receipt = status === 'receipt';
      if (status === 'mismatch') fixed.review.precondition.workspaceRevision += 1;
      if (receipt) Object.assign(fixed.objects, { commit: { digest: commit } });
      await saveTransitionReviewSnapshot(db, {
        ...scope,
        changeProjection,
        snapshot: {
          ...fixed,
          transition: {
            decision: receipt
              ? { observation: 'supplied', outcome: 'accepted' }
              : { observation: 'not_supplied' },
          },
        },
      });
      return fixed.snapshotId;
    }
    const lookup = async () =>
      (
        await listProjectCheckRecords(db, {
          projectId,
          kind: 'review',
          commit,
          summary: true,
          limit: 2,
        })
      )[0].payload;
    const resultId = await add('1', 'receipt');
    await add('2', 'mismatch');
    expect(await lookup()).toMatchObject({ snapshot_id: resultId, original_review: null });
    const originalId = await add('3', 'review');
    expect(await lookup()).toMatchObject({
      snapshot_id: resultId,
      original_review: { snapshot_id: originalId },
    });
    expect(
      await listProjectCheckRecords(db, {
        projectId,
        kind: 'review',
        commit: digest('b'),
        summary: true,
        limit: 2,
      })
    ).toEqual([]);
    await add('4', 'review');
    expect(await lookup()).toMatchObject({ snapshot_id: resultId, original_review: null });
    const [detail] = await listProjectCheckRecords(db, {
      projectId,
      id: 'review:' + resultId,
      limit: 1,
    });
    expect(detail.payload).not.toHaveProperty('original_review');
  });

  it('stores immutable review snapshots idempotently', async () => {
    const created = await transitionMembership('proj_review_snapshots', 'a');
    const artifacts = snapshot({
      projectId: 'proj_review_snapshots',
      workspaceId: created.membership.workspaceId,
      transitionId: created.membership.transitionId,
      suffix: '8',
    });

    const first = await saveTransitionReviewSnapshot(db, {
      projectId: 'proj_review_snapshots',
      workspaceId: created.membership.workspaceId,
      transitionId: created.membership.transitionId,
      snapshot: artifacts.reviewSnapshot,
      changeProjection: artifacts.changeProjection,
    });
    const second = await saveTransitionReviewSnapshot(db, {
      projectId: 'proj_review_snapshots',
      workspaceId: created.membership.workspaceId,
      transitionId: created.membership.transitionId,
      snapshot: artifacts.reviewSnapshot,
      changeProjection: artifacts.changeProjection,
    });

    expect(first.reused).toBe(false);
    expect(second.reused).toBe(true);
    await expect(
      getTransitionReviewSnapshot(db, {
        projectId: 'proj_review_snapshots',
        snapshotId: artifacts.reviewSnapshot.snapshotId,
      })
    ).resolves.toMatchObject({
      snapshotDigest: artifacts.reviewSnapshot.snapshotDigest,
      reviewDigest: REVIEW_DIGEST,
      changeProjection: expect.objectContaining({
        schema: 't3x.application/change-projection/v1',
      }),
    });
  });

  it('returns the latest snapshot for a workspace or transition', async () => {
    const created = await transitionMembership('proj_review_snapshots', 'b');
    const older = snapshot({
      projectId: 'proj_review_snapshots',
      workspaceId: created.membership.workspaceId,
      transitionId: created.membership.transitionId,
      suffix: '6',
      createdAt: '2026-08-17T00:00:00.000Z',
    });
    const newer = snapshot({
      projectId: 'proj_review_snapshots',
      workspaceId: created.membership.workspaceId,
      transitionId: created.membership.transitionId,
      suffix: '7',
      createdAt: '2026-08-17T00:00:01.000Z',
    });
    for (const artifacts of [older, newer]) {
      await saveTransitionReviewSnapshot(db, {
        projectId: 'proj_review_snapshots',
        workspaceId: created.membership.workspaceId,
        transitionId: created.membership.transitionId,
        snapshot: artifacts.reviewSnapshot,
        changeProjection: artifacts.changeProjection,
      });
    }

    await expect(
      getLatestTransitionReviewSnapshot(db, {
        projectId: 'proj_review_snapshots',
        workspaceId: created.membership.workspaceId,
      })
    ).resolves.toMatchObject({ snapshotId: newer.reviewSnapshot.snapshotId });
    await expect(
      getLatestTransitionReviewSnapshot(db, {
        projectId: 'proj_review_snapshots',
        transitionId: created.membership.transitionId,
      })
    ).resolves.toMatchObject({ snapshotId: newer.reviewSnapshot.snapshotId });
  });

  it('rejects conflicting content for an existing snapshot id', async () => {
    const created = await transitionMembership('proj_review_snapshots', 'c');
    const artifacts = snapshot({
      projectId: 'proj_review_snapshots',
      workspaceId: created.membership.workspaceId,
      transitionId: created.membership.transitionId,
      suffix: '5',
    });
    await saveTransitionReviewSnapshot(db, {
      projectId: 'proj_review_snapshots',
      workspaceId: created.membership.workspaceId,
      transitionId: created.membership.transitionId,
      snapshot: artifacts.reviewSnapshot,
      changeProjection: artifacts.changeProjection,
    });

    await expect(
      saveTransitionReviewSnapshot(db, {
        projectId: 'proj_review_snapshots',
        workspaceId: created.membership.workspaceId,
        transitionId: created.membership.transitionId,
        snapshot: { ...artifacts.reviewSnapshot, snapshotDigest: digest('4') },
        changeProjection: {
          ...artifacts.changeProjection,
          source: { ...artifacts.changeProjection.source, snapshotDigest: digest('4') },
        },
      })
    ).rejects.toBeInstanceOf(TransitionReviewSnapshotConflictError);
  });
});
