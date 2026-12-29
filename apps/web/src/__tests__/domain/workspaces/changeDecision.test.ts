import type { WorkspaceFullSchemaReview } from '@t3x-dev/api-client';
import type { TransitionGraphViewV1 } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import {
  changeCheckRows,
  changeDecisionBlockers,
  workspaceCommitBlocker,
  workspaceDecisionView,
  workspaceSchemaCommitBlocker,
} from '@/domain/workspaces/changeDecision';

const POSTURE_TOOL = '@t3x-dev/core/proposal-generation-posture';

it('blocks a net-zero Review but allows a Schema-only change', () => {
  const ready = view();
  ready.checks.validation.runs = [
    { predicate: { outcome: 'passed', schemaResource: { digest: boundReview.draft.schemaHash } } },
  ] as never;
  expect(workspaceCommitBlocker(boundReview, ready)).toBeUndefined();
  expect(
    workspaceCommitBlocker({ ...boundReview, base: boundReview.draft, actionCount: 2 }, ready)
  ).toContain('No changes to commit');
  expect(
    workspaceCommitBlocker(
      { ...boundReview, base: boundReview.draft, draftContent: { title: 'new' } },
      ready
    )
  ).toBeUndefined();
  ready.change.base = { digest: 'sha256:same' } as never;
  ready.change.result = ready.change.base;
  expect(workspaceCommitBlocker(undefined, ready)).toContain('No changes to commit');
});
const boundReview = {
  schema: 't3x.application/workspace-schema-review/v1',
  base: { status: 'unbound', schemaHash: null, definition: null, bindings: [] },
  draft: {
    status: 'bound',
    schemaHash: `sha256:${'a'.repeat(64)}`,
    definition: { nodes: {} },
    bindings: [],
  },
  changes: [],
  actionCount: 0,
  baseContent: {},
  draftContent: {},
} as WorkspaceFullSchemaReview;

it('shows content validation as not applicable for a server-scoped Schema-only review', () => {
  const ready = view({ accept: { disposition: 'allowed', reasons: [] } });
  ready.checks.validation = { observation: 'no_statement_observed', outcomes: [], runs: [] };
  const review = { ...boundReview, contentValidation: 'not_applicable' as const };
  expect(workspaceCommitBlocker(review, ready)).toBeUndefined();
  expect(
    changeCheckRows(ready, review.contentValidation).find((row) => row.id === 'validation')
  ).toMatchObject({
    label: 'Content validation',
    status: 'not_applicable',
    summary: expect.stringContaining('no business content'),
  });
  ready.checks.validation.observation = 'observed';
  ready.checks.validation.outcomes = ['failed'];
  ready.checks.validation.runs = [
    { predicate: { outcome: 'failed', errors: [], gaps: [] } },
  ] as never;
  expect(
    changeCheckRows(ready, review.contentValidation).find((row) => row.id === 'validation')?.status
  ).toBe('failed');
});

it.each([
  'missing',
  'wrong-schema',
])('blocks a legacy ready snapshot whose bound Schema validation is %s', (kind) => {
  const ready = view({ accept: { disposition: 'allowed', reasons: [] } });
  ready.checks.validation.runs =
    kind === 'missing'
      ? []
      : ([
          {
            predicate: {
              outcome: 'passed',
              schemaResource: { digest: `sha256:${'b'.repeat(64)}` },
            },
          },
        ] as never);
  expect(workspaceSchemaCommitBlocker(boundReview, ready)).toContain(
    'no conclusive validation result'
  );
});
it('allows the exact bound validation and retains the existing unknown-Base blocker', () => {
  const ready = view();
  ready.checks.validation.runs = [
    { predicate: { outcome: 'passed', schemaResource: { digest: boundReview.draft.schemaHash } } },
  ] as never;
  expect(workspaceSchemaCommitBlocker(boundReview, ready)).toBeUndefined();
  expect(
    workspaceSchemaCommitBlocker(
      { ...boundReview, base: { ...boundReview.base, status: 'unknown' } },
      ready
    )
  ).toContain('Recover the exact Base Schema');
});
const SOURCE_SUPPORT = {
  code: 'SOURCE_SUPPORT_REQUIRED',
  message: 'Evidence integrity alone does not prove semantic support.',
  severity: 'error',
};

function view({
  accept = { disposition: 'denied', reasons: [] },
  override = { disposition: 'denied', reasons: [] },
  runnerTool = POSTURE_TOOL,
}: {
  accept?: { disposition: string; reasons: Array<{ code: string; message: string }> };
  override?: { disposition: string; reasons: Array<{ code: string; message: string }> };
  runnerTool?: string;
} = {}): TransitionGraphViewV1 {
  return {
    change: { operations: [{}, {}, {}] },
    checks: {
      objectIntegrity: 'verified',
      replay: { observation: 'observed', outcomes: ['verified'] },
      validation: {
        observation: 'observed',
        outcomes: ['passed'],
        runs: [{ predicate: { outcome: 'passed' } }],
      },
      runner: {
        observation: 'observed',
        outcomes: ['failed'],
        runs: [
          {
            predicate: {
              tool: { name: runnerTool },
              summary: 'Verified 1 generated authoring action(s) at their exact historical inputs.',
              findings: [
                SOURCE_SUPPORT,
                SOURCE_SUPPORT,
                { code: 'NOTE', message: 'Informational.', severity: 'info' },
              ],
            },
          },
        ],
      },
      humanConfirmation: { observation: 'no_statement_observed', runs: [] },
    },
    capabilities: { accept, override, reject: { disposition: 'allowed', reasons: [] } },
  } as unknown as TransitionGraphViewV1;
}

describe('changeCheckRows', () => {
  it('never accepts an unverified replay or a bound observation without an outcome', () => {
    const snapshot = view({ accept: { disposition: 'allowed', reasons: [] } });
    snapshot.checks.validation.runs = [
      {
        predicate: { schemaResource: { digest: boundReview.draft.schemaHash }, outcome: 'passed' },
      },
    ] as never;
    snapshot.checks.replay.outcomes = [];
    expect(workspaceCommitBlocker(boundReview, snapshot)).toContain('Verified replay');
    snapshot.checks.replay.outcomes = ['verified'];
    snapshot.checks.validation.outcomes = [];
    expect(workspaceCommitBlocker(boundReview, snapshot)).toContain('no conclusive');
  });
  it('only labels absent external evidence required when a policy reason identifies it', () => {
    const snapshot = view({
      accept: {
        disposition: 'denied',
        reasons: [
          { code: 'RUNNER_REQUIRED', message: 'Required' },
          { code: 'HUMAN_CONFIRMATION_REQUIRED', message: 'Required' },
        ],
      },
    });
    snapshot.checks.runner = {
      ...snapshot.checks.runner,
      observation: 'no_statement_observed',
      outcomes: [],
      runs: [],
    };
    expect(
      changeCheckRows(snapshot)
        .slice(-2)
        .map((row) => [row.id, row.status])
    ).toEqual([
      ['runner', 'missing'],
      ['confirmation', 'missing'],
    ]);
    snapshot.capabilities.accept.reasons = [];
    expect(changeCheckRows(snapshot).map((row) => row.id)).toEqual([
      'integrity',
      'replay',
      'validation',
    ]);
  });
  it('keeps missing evidence separate from observations without an outcome and scoped exemptions', () => {
    const snapshot = view();
    snapshot.checks.validation = { observation: 'observed', runs: [], outcomes: [] };
    snapshot.checks.replay.outcomes = [];
    snapshot.checks.runner.outcomes = [];
    const rows = changeCheckRows(snapshot, 'not_applicable');
    for (const row of rows.slice(1)) {
      expect(row.status).toBe('inconclusive');
      expect(row.summary).toMatch(/without a conclusive outcome/);
    }
    expect(rows.at(-1)?.findings).toHaveLength(1);
    snapshot.checks.validation.observation = 'no_statement_observed';
    expect(changeCheckRows(snapshot)[2].status).toBe('missing');
    expect(changeCheckRows(snapshot, 'not_applicable')[2].status).toBe('not_applicable');
    expect(changeCheckRows(snapshot, 'not_applicable')[1].status).toBe('inconclusive');
  });
  it.each([
    { outcomes: [], status: 'missing', summary: 'No replay result was recorded.' },
    { outcomes: ['verified'], status: 'passed', summary: 'Replay reproduced the reviewed result.' },
    {
      outcomes: ['false'],
      status: 'failed',
      summary: 'Replay did not reproduce the reviewed result. Result digest differs.',
    },
    {
      outcomes: ['unsupported'],
      status: 'failed',
      summary: 'Replay is unsupported for this change. Codec is unknown.',
    },
    {
      outcomes: ['verified', 'false', 'unsupported'],
      status: 'failed',
      summary:
        'Replay checks returned mixed results (verified, mismatch, unsupported). Result digest differs. Codec is unknown.',
    },
  ] as const)('describes recorded replay outcomes $outcomes and their reasons', ({
    outcomes,
    status,
    summary,
  }) => {
    const current = view();
    current.checks.replay = {
      observation: outcomes.length ? 'observed' : 'no_statement_observed',
      outcomes: [...outcomes],
      runs: outcomes.map((outcome) => ({
        predicate:
          outcome === 'verified'
            ? { outcome }
            : {
                outcome,
                reason: outcome === 'false' ? 'Result digest differs.' : 'Codec is unknown.',
              },
      })) as TransitionGraphViewV1['checks']['replay']['runs'],
      unsupportedProfiles: [],
    };
    expect(changeCheckRows(current).find((row) => row.id === 'replay')).toMatchObject({
      status,
      summary,
    });
  });

  it('summarises a failed AI source-support check by its error findings', () => {
    const rows = changeCheckRows(view());

    expect(rows.map((row) => [row.id, row.status])).toEqual([
      ['integrity', 'passed'],
      ['replay', 'passed'],
      ['validation', 'passed'],
      ['runner', 'failed'],
    ]);
    const runner = rows.find((row) => row.id === 'runner');
    expect(runner?.label).toBe('AI source support');
    expect(runner?.summary).toBe('2 source-support issues found.');
    expect(runner?.findings).toEqual([
      { code: SOURCE_SUPPORT.code, message: SOURCE_SUPPORT.message, count: 2 },
    ]);
  });

  it('labels other runner checks generically', () => {
    const runner = changeCheckRows(view({ runnerTool: 'custom/runner' })).find(
      (row) => row.id === 'runner'
    );

    expect(runner?.label).toBe('Runner check');
    expect(runner?.summary).toBe('2 issues found.');
  });
});

describe('changeDecisionBlockers', () => {
  it('directs trusted replacement failures to Run without promising that a Draft edit clears them', () => {
    const current = view({
      accept: {
        disposition: 'denied',
        reasons: [{ code: 'RUNNER_FAILED', message: 'runner failed' }],
      },
    });
    const changed = {
      ...current,
      checks: {
        ...current.checks,
        runner: {
          ...current.checks.runner,
          runs: current.checks.runner.runs.map((run) => ({
            ...run,
            predicate: {
              ...run.predicate,
              findings: [
                {
                  code: 'SOURCE_REPLACEMENT_NOT_ALLOWED',
                  severity: 'error' as const,
                  message: 'guided cannot replace trusted values',
                  path: 'candidate/phone',
                },
              ],
            },
          })),
        },
      },
    };
    expect(changeDecisionBlockers(changed)[0].title).toBe('Trusted content replacement is blocked');
    expect(changeDecisionBlockers(changed)[0].detail).toContain(
      'leaves the original generated action subject to verification'
    );
    expect(changeCheckRows(changed).find((row) => row.id === 'runner')?.findings[0].path).toBe(
      'candidate/phone'
    );
    expect(changeCheckRows(changed).find((row) => row.id === 'runner')?.label).toBe(
      'AI source support'
    );
  });
  it.each([
    false,
    true,
  ])('explains missing accepted evidence with override allowed=%s', (allowed) => {
    const current = view({
      accept: {
        disposition: 'denied',
        reasons: [{ code: 'VALIDATION_FAILED', message: 'failed' }],
      },
      override: { disposition: allowed ? 'allowed' : 'denied', reasons: [] },
    });
    current.checks.validation.runs = [
      {
        predicate: {
          outcome: 'failed',
          errors: [],
          gaps: [
            { code: 'REQUIRED_EVIDENCE_MISSING', path: 'task/title', message: 'Evidence missing' },
            { code: 'REQUIRED_EVIDENCE_MISSING', path: 'task/owner', message: 'Evidence missing' },
          ],
        },
      },
    ] as never;
    const blocker = changeDecisionBlockers(current)[0];
    expect(blocker.title).toBe('Required source evidence is missing');
    expect(blocker.detail).toContain('accepted source evidence');
    expect(blocker.detail).toContain('Add material under Workspace sources in Compose');
    expect(blocker.detail.includes('override reason')).toBe(allowed);
    expect(changeCheckRows(current).find((row) => row.id === 'validation')?.findings).toHaveLength(
      2
    );
  });
  it('merges accept and override reasons into one plain-language list', () => {
    const blockers = changeDecisionBlockers(
      view({
        accept: {
          disposition: 'denied',
          reasons: [
            { code: 'RUNNER_FAILED', message: 'runner failed' },
            { code: 'SELF_APPROVAL_FORBIDDEN', message: 'self approval' },
          ],
        },
        override: {
          disposition: 'denied',
          reasons: [
            { code: 'SELF_APPROVAL_FORBIDDEN', message: 'self approval' },
            { code: 'SOMETHING_NEW', message: 'Raw policy message.' },
          ],
        },
      })
    );

    expect(blockers.map((blocker) => blocker.title)).toEqual([
      'AI output is not backed by sources',
      'Needs another reviewer',
      'Approval is blocked',
    ]);
    expect(blockers[2]?.detail).toBe('Raw policy message.');
  });

  it('offers an override path for failed validation when the rule allows it', () => {
    const [blocker] = changeDecisionBlockers(
      view({
        accept: {
          disposition: 'denied',
          reasons: [{ code: 'VALIDATION_FAILED', message: 'validation failed' }],
        },
        override: { disposition: 'allowed', reasons: [] },
      })
    );

    expect(blocker?.detail).toBe(
      'You can still commit by recording why the failing check is acceptable.'
    );
  });

  it('has nothing to explain when accept is allowed', () => {
    expect(
      changeDecisionBlockers(view({ accept: { disposition: 'allowed', reasons: [] } }))
    ).toEqual([]);
  });
});

it("lets another person decide where the branch forbids approving one's own change", () => {
  const forbidden = {
    disposition: 'denied',
    reasons: [{ code: 'SELF_APPROVAL_FORBIDDEN', message: '' }],
  };
  const transition = {
    ...view({ accept: forbidden as never }),
    mode: 'transition',
    claims: { actor: { kind: 'human', id: 'user:sam' } },
  };
  const accept = (facts: object, viewer?: string) =>
    workspaceDecisionView(
      { snapshot: { transition }, can_request_accept: true, ...facts } as never,
      viewer
    )?.capabilities.accept.disposition;
  expect(accept({ shared: true }, 'user:maya')).toBe('allowed');
  expect(accept({ shared: true }, 'user:sam')).toBe('denied');
  expect(accept({ shared: true })).toBe('denied');
  expect(accept({}, 'user:maya')).toBe('denied');
  expect(accept({ shared: true, can_request_accept: false }, 'user:maya')).toBe('denied');
});
