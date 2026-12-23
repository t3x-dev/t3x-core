import { describe, expect, it } from 'vitest';
import type { CheckRecord } from '@/domain/project/checks';
import { recordGroups, recordLabel, reviewTarget, runSearch } from '@/domain/project/runRecords';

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
  it('uses workspace and revision together and never groups missing versions', () => {
    const rows = [
      review(20),
      review(19, 31, 'ws:a'),
      review(18, 30),
      review(17),
      review(16, null),
      review(15, null),
    ];
    expect(
      [...recordGroups(rows).values()].map((g) => g.records.map((row) => row.address))
    ).toEqual([
      ['review-20', 'review-17'],
      ['review-19'],
      ['review-18'],
      ['review-16'],
      ['review-15'],
    ]);
    expect(reviewTarget(rows[0])?.name).toBe('main');
    expect(runSearch('q=main+%C2%B7+r31&result=failed').match(rows[1])).toBe(false);
    expect(rows.filter(runSearch('q=main+%C2%B7+r31&result=failed').match)).toEqual([
      rows[0],
      rows[3],
    ]);
    expect(runSearch('q=revision+31').match(rows[1])).toBe(true);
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
    expect(runSearch('q=PR+%237&result=current_summary').match(pr)).toBe(true);
    expect(runSearch('q=PR+%2377').match(pr)).toBe(false);
  });
});
