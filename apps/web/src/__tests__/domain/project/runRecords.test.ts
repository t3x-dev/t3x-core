import { describe, expect, it } from 'vitest';
import { type CheckRecord, checkRecordView } from '@/domain/project/checks';
import {
  recordedDecision,
  recordGroups,
  recordLabel,
  reviewTarget,
  runSearch,
  runSubject,
  runTitle,
} from '@/domain/project/runRecords';
import { commitReviewTarget } from '@/domain/workspaces/reviewRecord';

function review(
  number: number,
  revision: number | null = 31,
  workspace = 'workspace_branch:main'
): CheckRecord {
  return {
    kind: 'review',
    id: `review:rvs_${number}`,
    address: `review-${number}`,
    created_at: '2026-12-16',
    payload: {
      workspace_id: workspace,
      snapshot: {
        review: { precondition: { refName: 'main', workspaceRevision: revision } },
        transition: { checks: { validation: { observation: 'observed', outcomes: ['failed'] } } },
      },
    },
  };
}
describe('Run list identity and filtering', () => {
  it('keeps exact addresses distinct from prefix and substring hits', () => {
    const search = runSearch('q=Review+%231');
    expect(search.params.get('q')).toBe('review-1');
    expect(search.match(review(1))).toBe(true);
    expect(search.match(review(12))).toBe(false);
    expect(recordLabel(review(12))).toBe('Review #12');
    expect(runSearch('q=PR+%238').params.get('pr')).toBe('8');
    expect(runSearch('q=Commit+%2310').commit).toBe('10');
    expect(runSearch('q=42b5353').params.get('q')).toBe('42b5353');
  });
  it('matches Workspace and revision together without reordering unrelated records', () => {
    const rows = [
      review(20),
      review(19, 31, 'ws:a'),
      review(18, 30),
      review(17),
      review(16, null),
      review(15, null),
    ];
    expect(recordGroups(rows).map(({ record }) => record)).toEqual(rows);
    expect(reviewTarget(rows[0])?.name).toBe('main');
    expect(runSearch('q=main+%C2%B7+r31&result=failed').match(rows[1])).toBe(false);
    expect(rows.filter(runSearch('q=main+%C2%B7+r31&result=failed').match)).toEqual([
      rows[0],
      rows[3],
    ]);
    expect(runSearch('q=revision+31').match(rows[1])).toBe(true);
  });
  it('matches the same Workspace and Content version in a validation summary and detail', () => {
    const draft_revision = { workspace_revision: 30, composition_revision: 12 };
    for (const payload of [{ draft_revision }, { result_json: { draft_revision } }]) {
      const row: CheckRecord = {
        kind: 'validation',
        id: 'validation:v',
        created_at: '2026-12-16',
        payload: { ...payload, workspace_id: 'workspace_branch:main' },
      };
      const subject = runSubject(row, checkRecordView(row));
      expect(subject).toBe('main · r30 · Content r12');
      expect(runSearch(new URLSearchParams({ q: subject }).toString()).match(row)).toBe(true);
      expect(runSearch('q=main+%C2%B7+r30').match(row)).toBe(true);
      expect(runSearch('q=Content+r12').match(row)).toBe(true);
      expect(runSearch('q=Content+r12').match(review(12, 12))).toBe(false);
      expect(runSearch('q=feature+%C2%B7+r30').match(row)).toBe(false);
      expect(runSearch('q=main+%C2%B7+r30+%C2%B7+Content+r11').match(row)).toBe(false);
    }
  });
  it('pairs only adjacent matching evidence and preserves either snapshot as a search result', () => {
    function observation(number: number, decided = false) {
      const row = review(number);
      row.payload.transition_id = 'trn_same';
      row.payload.review_digest = 'fixed';
      row.payload.snapshot_id = 'rvs_' + number;
      const snapshot = row.payload.snapshot as {
        review: { precondition: object };
        transition: object;
      };
      Object.assign(snapshot.review.precondition, {
        proposalDigest: 'proposal',
        statementDigests: ['replay', 'validation'],
      });
      Object.assign(snapshot, { objects: { result: { digest: 'sha256:result' } } });
      Object.assign(snapshot.transition, {
        decision: decided ? { outcome: 'overridden' } : { observation: 'not_supplied' },
      });
      return row;
    }
    const receipt = observation(20, true);
    const first = observation(19);
    const rows = [receipt, first];
    expect(recordGroups(rows)).toEqual([{ record: receipt, earlier: first }]);
    expect(recordGroups(rows, true)).toEqual([{ record: receipt }, { record: first }]);
    expect(recordGroups([first, receipt])).toHaveLength(2);
    expect(recordGroups([receipt, review(18), first])).toHaveLength(3);
    for (const other of [
      { transition_id: 'another' },
      { review_digest: 'different' },
      { review_digest: undefined },
      { workspace_id: 'ws:other' },
      { content_validation: 'not_applicable' },
      { transition_id: undefined },
    ]) {
      expect(
        recordGroups([receipt, { ...first, payload: { ...first.payload, ...other } }])
      ).toHaveLength(2);
    }
    expect(recordGroups([receipt, observation(19, true)])).toHaveLength(2);
    const linked = observation(20, true);
    linked.payload.supersedes_snapshot_id = 'rvs_13';
    expect(recordGroups([linked, first])).toHaveLength(2);
    linked.payload.supersedes_snapshot_id = first.payload.snapshot_id;
    linked.payload.supersedes_snapshot_digest = 'sha256:earlier';
    first.payload.snapshot_digest = 'sha256:other';
    expect(recordGroups([linked, first])).toHaveLength(2);
    first.payload.snapshot_digest = 'sha256:earlier';
    expect(recordGroups([linked, first])).toHaveLength(1);
    const otherResult = observation(19);
    Object.assign(otherResult.payload.snapshot as object, {
      objects: { result: { digest: 'other' } },
    });
    expect(recordGroups([receipt, otherResult])).toHaveLength(2);
    for (const changes of [
      { workspaceRevision: 32 },
      { statementDigests: ['another'] },
      { proposalDigest: 'other' },
    ]) {
      const different = observation(18);
      const snapshot = different.payload.snapshot as { review: { precondition: object } };
      Object.assign(snapshot.review.precondition, changes);
      expect(recordGroups([receipt, different])).toHaveLength(2);
    }
    const changed = observation(17);
    Object.assign((changed.payload.snapshot as { transition: object }).transition, { checks: {} });
    expect(recordGroups([receipt, changed])).toHaveLength(2);
  });
  it('reads a decision recorded beside the snapshot and links its commit to that review', () => {
    const hash = `sha256:${'c'.repeat(64)}`;
    const id = `rvs_${'a'.repeat(32)}`;
    const record: CheckRecord = {
      id: `review:${id}`,
      address: 'review-3',
      kind: 'review',
      created_at: '2026-12-28T01:00:00.000Z',
      payload: {
        snapshot_id: id,
        workspace_id: 'ws',
        transition_id: 'trn',
        snapshot: { transition: { decision: { observation: 'not_supplied' } } },
        recorded_outcome: { outcome: 'accepted', commit_digest: hash },
      },
    };
    expect(recordedDecision(record)).toBe('accepted');
    expect(checkRecordView(record).commit).toBe(hash);
    expect(commitReviewTarget(record, hash)).toMatchObject({
      original: true,
      snapshotId: id,
      snapshotNumber: '3',
    });
    expect(commitReviewTarget(record, `sha256:${'d'.repeat(64)}`)).toBeNull();
  });

  it('uses the operation name and the field it changes without inventing a title for an unsupported shape', () => {
    const row = review(16);
    const preview = {
      name: 'set',
      path: 'content/trees/[key=candidate]/children/[key=items]/children/[key=setup]/slots/done',
      location: 'items/setup/done',
      total: 2,
    };
    row.payload.operation_preview = preview;
    expect(runTitle(row)).toBe('Set Done in Setup +1 more');
    preview.path = 'content/trees/[key=candidate]/children/[key="x/y"]/slots/done';
    preview.location = preview.path;
    expect(runTitle(row)).toBe('Set Done in x/y +1 more');
    preview.name = 'other';
    expect(runTitle(row)).toBe('Review #16');
    delete row.payload.operation_preview;
    expect(runTitle(row)).toBe('Review #16');
  });
  it('filters by recorded outcome independently from commit and PR freshness', () => {
    const receipt = review(6);
    Object.assign(receipt.payload.snapshot as object, {
      objects: { commit: { digest: 'sha256:receipt' } },
    });
    expect(runSearch('result=failed').match(receipt)).toBe(true);
    expect(runSearch('result=passed').match(receipt)).toBe(false);
    const pr: CheckRecord = {
      kind: 'pull-request',
      id: 'pull-request:p',
      created_at: '2026-12-16',
      payload: { status: 'passed', number: 7 },
    };
    expect(runSearch('result=passed').match(pr)).toBe(false);
    const blocked = {
      ...pr,
      payload: { number: 7, checks: [{ checkId: 'c', status: 'blocked' }] },
    };
    expect(runSearch('q=PR+%237&result=failed').match(blocked)).toBe(true);
    expect(runSearch('result=passed').match(blocked)).toBe(false);
    expect(runSearch('q=PR+%2377').match(pr)).toBe(false);
  });
});
