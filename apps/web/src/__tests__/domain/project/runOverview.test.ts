import { describe, expect, it } from 'vitest';
import { type CheckRecord, checkRecordView } from '@/domain/project/checks';
import { elapsedTime, initialCheck, runDuration, runOverview } from '@/domain/project/runOverview';

const record: CheckRecord = {
  kind: 'validation',
  id: 'validation:v',
  created_at: '2026-12-16T10:20:30Z',
  payload: {
    workspace_id: 'workspace_branch:main',
    workflow_name: 'Compile',
    status: 'failed',
    gate_status: 'stale',
    subject_hash: 'sha256:6000701',
    input_hash: 'sha256:7000101',
    result_json: { draft_revision: { workspace_revision: 30, composition_revision: 12 } },
    started_at: '2026-12-16T10:20:31Z',
    finished_at: '2026-12-16T10:20:32.500Z',
  },
};
describe('Run overview', () => {
  it('keeps an older failure and the exact saved input separate from a decision', () => {
    expect(runOverview(record)).toMatchObject({
      duration: '1.5 s',
      identity: 'sha256:7000101',
      subject: 'main · r30 · Content r12',
      applicability: 'Stale',
      execution: 'Finished',
      result: 'failed',
      disposition: 'Tracked separately',
    });
  });
  it('retains an explicit override, the negative outcome and reason together', () => {
    const snapshot = {
      transition: {
        decision: {
          outcome: 'overridden',
          rationale: { mode: 'authored', value: 'Offline review complete' },
        },
        checks: { validation: { observation: 'observed', outcomes: ['failed'] } },
      },
      objects: { commit: { digest: 'sha256:001a' } },
    };
    const review = { ...record, kind: 'review' as const, payload: { snapshot } };
    expect(runOverview(review)).toMatchObject({
      execution: 'Snapshot saved',
      result: 'failed',
      disposition: 'Overridden',
      rationale: 'Offline review complete',
      applicability: 'This snapshot only',
    });
    expect(initialCheck(checkRecordView(review), null)?.id).toBe('validation');
    expect(initialCheck(checkRecordView(review), 'replay')?.id).toBe('replay');
  });
  it('separates queued or blocked execution from a recorded negative observation', () => {
    for (const status of ['running', 'pending', 'environment_required']) {
      expect(runOverview({ ...record, payload: { status } }).result).toBe('not_observed');
    }
    expect(runOverview({ ...record, payload: { status: 'timed_out' } })).toMatchObject({
      execution: 'Timed out',
      result: 'no_conclusion',
    });
    expect(
      runOverview({
        ...record,
        payload: { status: 'stale', details: { steps: [{ id: 'build', status: 'failed' }] } },
      })
    ).toMatchObject({ applicability: 'Stale', result: 'failed' });
  });
  it('does not treat a PR lifecycle or unverified constraint as a passed check', () => {
    const pr = {
      ...record,
      kind: 'pull-request' as const,
      payload: {
        number: 1,
        status: 'merged',
        source_branch: 'test',
        target_branch: 'main',
        checks: [{ status: 'passed', message: 'No nodes to verify' }],
      },
    };
    expect(runOverview(pr)).toMatchObject({
      subject: 'test → main',
      execution: 'Saved summary',
      applicability: 'Recorded PR only',
      archived: true,
      result: 'not_verified',
      disposition: 'merged',
    });
    expect(runOverview({ ...pr, payload: { checks: [] } }).result).toBe('not_observed');
  });
  it('does not manufacture durations from missing or reversed clocks', () => {
    expect(runDuration({ created_at: record.created_at })).toBeUndefined();
    expect(
      runDuration({ started_at: '2026-12-16T10:20:31Z', finished_at: record.created_at })
    ).toBeUndefined();
    expect(elapsedTime(0)).toBe('0 ms');
    expect(elapsedTime(62512)).toBe('1 min 2 s');
  });
});
