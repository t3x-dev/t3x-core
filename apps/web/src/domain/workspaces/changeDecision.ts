import type { WorkspaceFullSchemaReview } from '@t3x-dev/api-client';
import type { ProjectionCapabilityReason, TransitionGraphViewV1 } from '@t3x-dev/core';
import { composeValuesEqual } from './composeObjectChanges';

export const EMPTY_WORKSPACE_REVIEW =
  'No changes to commit. Content and Schema match the Base. Edit the Draft before preparing Review.';

export function workspaceCommitBlocker(
  review: WorkspaceFullSchemaReview | null | undefined,
  view: TransitionGraphViewV1 | null
): string | undefined {
  const schemaBlocker = workspaceSchemaCommitBlocker(review, view);
  if (schemaBlocker) return schemaBlocker;
  const unchanged = review
    ? review.base.status !== 'unknown' &&
      review.draft.status !== 'unknown' &&
      review.base.status === review.draft.status &&
      review.base.schemaHash === review.draft.schemaHash &&
      composeValuesEqual(review.baseContent, review.draftContent)
    : view?.change?.base?.digest && view.change.base.digest === view.change.result?.digest;
  return unchanged ? EMPTY_WORKSPACE_REVIEW : undefined;
}

/** Old immutable snapshots retain their original policy projection, not permission
 * to skip the bound Workspace contract when making a new Decision. */
export function workspaceSchemaCommitBlocker(
  review: WorkspaceFullSchemaReview | null | undefined,
  view: TransitionGraphViewV1 | null
): string | undefined {
  if (review?.base.status === 'unknown')
    return 'Recover the exact Base Schema before accepting or committing.';
  if (
    review?.draft.status === 'bound' &&
    review.contentValidation !== 'not_applicable' &&
    view &&
    !view.checks.validation.runs.some(
      (run) => run.predicate.schemaResource?.digest === review.draft.schemaHash
    )
  )
    return 'The bound Schema has no conclusive validation result. Prepare a new complete Review before accepting or committing.';
  return undefined;
}

export type ChangeCheckStatus = 'passed' | 'failed' | 'missing' | 'not_applicable';

export interface ChangeCheckFinding {
  code: string;
  message: string;
  count: number;
  path?: string;
}

export interface ChangeCheckRow {
  id: 'integrity' | 'replay' | 'validation' | 'runner' | 'confirmation';
  label: string;
  status: ChangeCheckStatus;
  summary: string;
  findings: ChangeCheckFinding[];
}

export interface ChangeDecisionBlocker {
  code: string;
  title: string;
  detail: string;
}

const POSTURE_TOOL = '@t3x-dev/core/proposal-generation-posture';

export function isGeneratedChange(view: TransitionGraphViewV1): boolean {
  return view.checks.runner.runs.some((run) => run.predicate.tool.name === POSTURE_TOOL);
}

export function changeCheckRows(
  view: TransitionGraphViewV1,
  contentValidation?: 'not_applicable'
): ChangeCheckRow[] {
  const { checks } = view;
  const rows: ChangeCheckRow[] = [
    {
      id: 'integrity',
      label: 'Object integrity',
      status: checks.objectIntegrity === 'verified' ? 'passed' : 'missing',
      summary:
        checks.objectIntegrity === 'verified'
          ? 'State, Effect, Proposal and Statements match their digests.'
          : 'Integrity was not checked.',
      findings: [],
    },
    {
      id: 'replay',
      label: 'Exact replay',
      status: outcomeStatus(checks.replay.observation, checks.replay.outcomes, ['verified']),
      summary: replaySummary(checks.replay),
      findings: [],
    },
    {
      id: 'validation',
      label: contentValidation ? 'Content validation' : 'Schema validation',
      status:
        contentValidation && checks.validation.runs.length === 0
          ? 'not_applicable'
          : outcomeStatus(checks.validation.observation, checks.validation.outcomes, ['passed']),
      summary:
        contentValidation && checks.validation.runs.length === 0
          ? 'Not applicable: no business content is being submitted. Required fields apply when content is added.'
          : validationSummary(view),
      findings: groupFindings(
        checks.validation.runs.flatMap((run) =>
          run.predicate.outcome === 'failed'
            ? [...run.predicate.errors, ...run.predicate.gaps].map((finding) => ({
                code: finding.code,
                message: finding.message,
                path: finding.path,
              }))
            : []
        )
      ),
    },
  ];
  if (checks.runner.observation === 'observed') {
    const generated = isGeneratedChange(view);
    const deletionAuthorization = checks.runner.runs.some((run) =>
      run.predicate.findings.some((finding) => finding.code === 'HUMAN_CONFIRMED_DELETION')
    );
    const status = outcomeStatus(checks.runner.observation, checks.runner.outcomes, ['passed']);
    const errors = checks.runner.runs.flatMap((run) =>
      run.predicate.findings
        .filter((finding) => finding.severity === 'error')
        .map((finding) => ({ code: finding.code, message: finding.message, path: finding.path }))
    );
    rows.push({
      id: 'runner',
      label: generated
        ? deletionAuthorization
          ? 'AI checks & deletion authorization'
          : 'AI source support'
        : 'Runner check',
      status,
      summary:
        status === 'failed' && errors.length > 0
          ? `${errors.length} ${generated && !deletionAuthorization ? 'source-support ' : ''}${errors.length === 1 ? 'issue' : 'issues'} found.`
          : checks.runner.runs.map((run) => run.predicate.summary).join(' ') ||
            'Runner check observed.',
      findings: groupFindings(errors),
    });
  }
  if (checks.humanConfirmation.observation === 'observed') {
    rows.push({
      id: 'confirmation',
      label: 'Human confirmation',
      status: 'passed',
      summary: `${checks.humanConfirmation.runs.length} confirmation recorded.`,
      findings: [],
    });
  }
  return rows;
}

/** Explain why the change cannot be approved, merging accept and override reasons. */
export function changeDecisionBlockers(view: TransitionGraphViewV1): ChangeDecisionBlocker[] {
  if (view.capabilities.accept.disposition === 'allowed') return [];
  const overrideAllowed = view.capabilities.override.disposition === 'allowed';
  const reasons = [...view.capabilities.accept.reasons, ...view.capabilities.override.reasons];
  const seen = new Set<string>();
  const blockers: ChangeDecisionBlocker[] = [];
  for (const reason of reasons) {
    if (seen.has(reason.code) || reason.code === 'OVERRIDE_NOT_REQUIRED') continue;
    seen.add(reason.code);
    blockers.push(explainReason(reason, view, overrideAllowed));
  }
  return blockers;
}

function explainReason(
  reason: ProjectionCapabilityReason,
  view: TransitionGraphViewV1,
  overrideAllowed: boolean
): ChangeDecisionBlocker {
  const generated = isGeneratedChange(view);
  switch (reason.code) {
    case 'SELF_APPROVAL_FORBIDDEN':
      return {
        code: reason.code,
        title: 'Needs another reviewer',
        detail: 'This branch requires review by someone other than the proposer.',
      };
    case 'RUNNER_FAILED':
      if (
        view.checks.runner.runs.some((run) =>
          run.predicate.findings.some(
            (finding) =>
              finding.severity === 'error' && finding.code === 'SOURCE_REPLACEMENT_NOT_ALLOWED'
          )
        )
      )
        return {
          code: reason.code,
          title: 'Trusted content replacement is blocked',
          detail:
            'See Runner in Run for the affected paths. Editing or reverting a Draft value leaves the original generated action subject to verification.',
        };
      return {
        code: reason.code,
        title: generated ? 'AI output is not backed by sources' : 'A required check failed',
        detail: generated
          ? 'Each generated value needs a conclusive source-support assessment before it can be committed.'
          : 'Fix the failing runner check, then prepare the review again.',
      };
    case 'RUNNER_REQUIRED':
      return {
        code: reason.code,
        title: 'A required check has not run',
        detail: 'Run the required check, then prepare the review again.',
      };
    case 'VALIDATION_FAILED':
    case 'VALIDATION_CONFLICT':
      if (
        view.checks.validation.runs.some(
          (run) =>
            run.predicate.outcome === 'failed' &&
            [...run.predicate.errors, ...run.predicate.gaps].some(
              (finding) => finding.code === 'REQUIRED_EVIDENCE_MISSING'
            )
        )
      )
        return {
          code: reason.code,
          title: 'Required source evidence is missing',
          detail:
            'See Schema validation in Run for the fields that need accepted source evidence. Add material under Workspace sources in Compose, then prepare a new Review and check its Schema validation result.' +
            (overrideAllowed
              ? ' The branch also permits a commit with a recorded override reason.'
              : ''),
        };
      return {
        code: reason.code,
        title: 'Schema validation failed',
        detail: overrideAllowed
          ? 'You can still commit by recording why the failing check is acceptable.'
          : 'Fix the reported fields in Compose, then prepare the review again.',
      };
    case 'VALIDATION_REQUIRED':
      return {
        code: reason.code,
        title: 'Schema validation has not run',
        detail: 'Bind a schema and prepare the review again.',
      };
    case 'REPLAY_CLAIM_FALSE':
    case 'REPLAY_NOT_VERIFIED':
      return {
        code: reason.code,
        title: 'The change does not replay exactly',
        detail: 'The draft changed since it was reviewed. Prepare the review again.',
      };
    case 'UNAUTHORIZED_DECISION':
    case 'UNAUTHORIZED_OVERRIDE':
      return {
        code: reason.code,
        title: 'You cannot approve on this branch',
        detail: 'The branch rule limits who can approve changes.',
      };
    case 'HUMAN_CONFIRMATION_REQUIRED':
      return {
        code: reason.code,
        title: 'Purpose needs a human confirmation',
        detail: 'A reviewer must confirm the stated purpose and reason.',
      };
    case 'CLAIM_EVIDENCE_INSUFFICIENT':
    case 'CLAIM_MODE_NOT_ALLOWED':
      return {
        code: reason.code,
        title: 'Purpose or reason is not supported',
        detail: 'The branch rule needs more evidence for the stated purpose or reason.',
      };
    case 'POLICY_CONTEXT_REQUIRED':
      return {
        code: reason.code,
        title: 'No branch rule applies',
        detail: 'Automated actors need an explicit branch rule before they can approve.',
      };
    default:
      return { code: reason.code, title: 'Approval is blocked', detail: reason.message };
  }
}

function outcomeStatus(
  observation: 'observed' | 'no_statement_observed',
  outcomes: readonly string[],
  passing: readonly string[]
): ChangeCheckStatus {
  if (observation !== 'observed' || outcomes.length === 0) return 'missing';
  return outcomes.every((outcome) => passing.includes(outcome)) ? 'passed' : 'failed';
}

function replaySummary(replay: TransitionGraphViewV1['checks']['replay']): string {
  if (replay.observation !== 'observed' || !replay.outcomes.length)
    return 'No replay result was recorded.';
  const outcomes = [...new Set(replay.outcomes)];
  const singleResult = {
    verified: 'Replay reproduced the reviewed result.',
    false: 'Replay did not reproduce the reviewed result.',
    unsupported: 'Replay is unsupported for this change.',
  };
  const summary =
    outcomes.length === 1
      ? singleResult[outcomes[0]]
      : `Replay checks returned mixed results (${outcomes.map((outcome) => (outcome === 'false' ? 'mismatch' : outcome)).join(', ')}).`;
  const reasons = (replay.runs ?? []).flatMap(({ predicate }) =>
    predicate.outcome === 'verified' ? [] : [predicate.reason]
  );
  return [summary, ...new Set(reasons)].join(' ');
}

function validationSummary(view: TransitionGraphViewV1): string {
  const runs = view.checks.validation.runs;
  if (runs.length === 0) return 'Schema validation has not run.';
  const failed = runs.find((run) => run.predicate.outcome === 'failed');
  if (!failed || failed.predicate.outcome !== 'failed') return 'The result matches its schema.';
  const count = failed.predicate.errors.length + failed.predicate.gaps.length;
  return `${count} ${count === 1 ? 'issue' : 'issues'} against the bound schema.`;
}

function groupFindings(
  findings: ReadonlyArray<{ code: string; message: string; path?: string }>
): ChangeCheckFinding[] {
  const grouped = new Map<string, ChangeCheckFinding>();
  for (const finding of findings) {
    const key = `${finding.code}\u0000${finding.path ?? ''}\u0000${finding.message}`;
    const existing = grouped.get(key);
    if (existing) existing.count += 1;
    else
      grouped.set(key, {
        code: finding.code,
        message: finding.message,
        ...(finding.path ? { path: finding.path } : {}),
        count: 1,
      });
  }
  return [...grouped.values()];
}
