import { describe, expect, it } from 'vitest';
import {
  atPullRequestRun,
  checkItems,
  checkRecordView,
  checksHref,
  checksRan,
  checksReturnTo,
  contentChecks,
  orderedPrChecks,
} from '@/domain/project/checks';
import {
  isSupportedRepositorySuffix,
  repositoryLocation,
} from '@/domain/project/repositoryLocation';

describe('Checks identity and navigation', () => {
  it('orders readiness by status then name without reordering the recorded evidence', () => {
    const raw = [
      { status: 'passed', title: 'Target', id: 't' },
      { status: 'warning', title: 'Evidence', id: 'e' },
      { status: 'blocked', title: 'Conflict', id: 'c' },
      { status: 'passed', title: 'Source', id: 's' },
    ];
    const ids = (items: typeof raw) =>
      orderedPrChecks(items, (item) => item.title).map((item) => item.id);
    expect(ids(raw)).toEqual(['c', 'e', 's', 't']);
    expect(ids([...raw].reverse())).toEqual(ids(raw));
    expect(raw[0].id).toBe('t');
  });
  it('treats a recorded branch tip as a dated observation while preserving raw evidence', () => {
    const message = 'sha256:' + 'a'.repeat(64) + ' is the current head of topic/test.';
    const [record] = checkItems({
      id: 'pull-request:p',
      kind: 'pull-request',
      created_at: '',
      payload: {
        checks: [{ checkId: 'source', title: 'Source commit', status: 'passed', message }],
      },
    });
    expect(record.summary).toBe('aaaaaaa was the head of topic/test when checked.');
    expect(record.evidence).toMatchObject({ message });
  });
  it('preserves encoded snapshot identity and return context through canonical routing', () => {
    const url = new URL(
      checksHref('p', {
        recordId: 'review:sha256:abc',
        returnTo: '/owner/repo/workspaces?workspace=ws%3Amain&workspaceMode=review',
      }),
      'http://localhost'
    );
    const suffix = url.pathname.slice('/project/p'.length);
    expect(isSupportedRepositorySuffix(suffix)).toBe(true);
    expect(repositoryLocation('/owner/renamed', suffix, url.search.slice(1))).toContain(
      '/checks/review%3Asha256%3Aabc?'
    );
    expect(checksReturnTo(url.searchParams.get('returnTo'), 'p', '/owner/repo/checks')).toContain(
      'workspace=ws%3Amain'
    );
    expect(repositoryLocation('/owner/repo', '', 'tab=checks&workspace=ws%3Amain')).toBe(
      '/owner/repo/checks?workspace=ws%3Amain'
    );
  });
  it.each([
    'https://example.com',
    '//example.com',
    '/project/other/checks',
    '/owner/repo/../other',
    '/owner/repo/%2e%2e/other',
    '/owner/repo\\evil',
  ])('rejects an unsafe return target %s', (value) => {
    expect(checksReturnTo(value, 'p', '/owner/repo/checks')).toBeNull();
  });
  it.each([
    [
      'not_applicable',
      { observation: 'not_observed', outcomes: [], runs: [] },
      'not_applicable',
      'passed',
    ],
    [
      undefined,
      { observation: 'not_observed', outcomes: [], runs: [] },
      'not_observed',
      'not_observed',
    ],
    [
      'not_applicable',
      { observation: 'observed', outcomes: ['failed'], runs: [{ predicate: {} }] },
      'failed',
      'failed',
    ],
    [
      'not_applicable',
      { observation: 'observed', outcomes: ['failed'], runs: [] },
      'failed',
      'failed',
    ],
    [
      'not_applicable',
      { observation: 'observed', outcomes: ['passed'], runs: [{ predicate: {} }] },
      'passed',
      'passed',
    ],
  ])('preserves applicability %s without hiding observed evidence %j', (applicability, validation, expected, overall) => {
    const view = checkRecordView({
      id: 'review:s',
      kind: 'review',
      created_at: '',
      payload: {
        content_validation: applicability,
        snapshot: {
          transition: {
            checks: {
              objectIntegrity: 'verified',
              replay: { observation: 'observed', outcomes: ['verified'] },
              validation,
            },
          },
        },
      },
    });
    const item = view.items.find((item) => item.id === 'validation')!;
    expect(item.status).toBe(expected);
    expect(view.status).toBe(overall);
    if (expected === 'not_applicable') {
      expect(item.title).toBe('Content validation');
      expect(item.summary).toContain('no business content');
    }
  });

  it.each([
    'unsupported',
    undefined,
  ])('keeps an observed but inconclusive result distinct from missing evidence: %j', (outcome) => {
    const outcomes = outcome ? [outcome] : [];
    const view = checkRecordView({
      id: 'review:inconclusive',
      kind: 'review',
      created_at: '',
      payload: {
        snapshot: {
          transition: {
            checks: {
              objectIntegrity: 'verified',
              replay: { observation: 'observed', outcomes: ['verified'] },
              validation: { observation: 'observed', outcomes, runs: [] },
            },
          },
        },
      },
    });
    expect(view.status).toBe('no_conclusion');
    expect(view.items.find((item) => item.id === 'validation')).toMatchObject({
      status: 'no_conclusion',
      summary: outcome || 'No conclusion recorded.',
    });
  });

  it('preserves validation errors, evidence gaps and runner findings in the recorded scope', () => {
    const error = { code: 'INVALID_TYPE', path: 'service/port', message: 'Expected a number.' };
    const gap = { code: 'EVIDENCE_MISSING', path: 'service/name', message: 'Missing evidence.' };
    const finding = {
      code: 'SOURCE_REPLACEMENT_NOT_ALLOWED',
      path: 'service/port',
      message: 'Replacement was not authorized.',
    };
    const view = checkRecordView({
      id: 'review:failed',
      kind: 'review',
      created_at: '',
      payload: {
        content_validation: 'not_applicable',
        snapshot: {
          transition: {
            checks: {
              objectIntegrity: 'verified',
              replay: { observation: 'observed', outcomes: ['verified'] },
              validation: {
                observation: 'observed',
                outcomes: ['failed'],
                runs: [{ predicate: { errors: [error], gaps: [gap] } }],
              },
              runner: {
                observation: 'observed',
                outcomes: ['failed'],
                runs: [{ predicate: { findings: [finding] } }],
              },
            },
          },
        },
      },
    });
    expect(view.status).toBe('failed');
    expect(view.items.find((item) => item.id === 'validation')?.findings).toEqual([
      { ...error, severity: 'error' },
      { ...gap, severity: 'gap' },
    ]);
    expect(view.items.find((item) => item.id === 'runner')?.findings).toEqual([finding]);
  });

  it('does not turn missing observations or a provider-free PR result into verified success', () => {
    expect(
      checkRecordView({
        id: 'review:s',
        kind: 'review',
        created_at: '',
        payload: { snapshot: { transition: { checks: {} } } },
      }).status
    ).toBe('not_observed');
    const items = checkItems({
      id: 'pull-request:p',
      kind: 'pull-request',
      created_at: '',
      payload: {
        checks: [
          {
            checkId: 'c',
            title: 'Constraints',
            status: 'passed',
            message: 'No CommitV2 Statement constraint provider configured',
          },
          {
            checkId: 'f',
            title: 'Failed check',
            status: 'failed',
            message: 'No CommitV2 Statement constraint provider configured',
          },
        ],
      },
    });
    // The first line never checked anything, so it is not listed.
    expect(items.map(({ id, status }) => [id, status])).toEqual([['f', 'failed']]);
  });
});

describe('the checks of a pull request', () => {
  const branches = [
    { kind: 'source_commit', status: 'passed' },
    { kind: 'merge_simulation', status: 'pending' },
  ];
  it('counts only what checked the content', () => {
    const content = { kind: 'review_requirement', status: 'passed' };
    expect(contentChecks([...branches, content])).toEqual([content]);
  });
  it('knows a draft whose checks nobody started', () => {
    expect(checksRan([])).toBe(false);
    expect(checksRan(branches)).toBe(false);
    expect(checksRan([{ kind: 'merge_simulation', status: 'passed' }])).toBe(true);
  });
});

describe('the runs of a pull request', () => {
  const check = (checkId: string, status: string) => ({
    checkId,
    status,
    kind: 'review_requirement',
    title: 'Merged content against merged Schema',
  });
  const run = (number: number, status: string) => ({
    number,
    source_commit_hash: `source-${number}`,
    target_commit_hash: 'target',
    actor_id: 'user:kim',
    created_at: `2027-01-0${number}T00:00:00.000Z`,
    checks: [check(`c${number}`, status)],
  });
  const record = {
    id: 'pull-request:1',
    kind: 'pull-request' as const,
    created_at: '2027-01-02T00:00:00.000Z',
    payload: {
      number: 4,
      source_commit_hash: 'source-2',
      checks: [check('c2', 'passed')],
      runs: [run(2, 'passed'), run(1, 'blocked')],
    },
  };
  it('shows the newest run without a choice', () => {
    expect(atPullRequestRun(record)).toBe(record);
    expect(atPullRequestRun(record, '2', 'c2')).toBe(record);
    expect(atPullRequestRun(record, '9')).toBe(record);
  });
  it('opens an earlier run by its number, or by a link to one of its results', () => {
    for (const earlier of [atPullRequestRun(record, '1'), atPullRequestRun(record, null, 'c1')]) {
      expect(earlier.payload.source_commit_hash).toBe('source-1');
      expect(checkRecordView(earlier).status).toBe('blocked');
    }
  });
});
