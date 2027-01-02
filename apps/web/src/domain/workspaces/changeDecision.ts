import type {
  WorkspaceFullSchemaReview,
  WorkspaceTransitionReviewSnapshotEnvelope,
} from '@t3x-dev/api-client';
import type { ProjectionCapabilityReason, TransitionGraphViewV1 } from '@t3x-dev/core';
import { isMissingIssue } from '@t3x-dev/yschema';
import { composeValuesEqual } from './composeObjectChanges';

/** Capabilities frozen at preparation are an upper bound. Session permissions can narrow them. */
export function workspaceDecisionView(data: WorkspaceTransitionReviewSnapshotEnvelope | null) {
  const view = data?.snapshot.transition;
  if (!data || view?.mode !== 'transition') return null;
  function restrict(
    capability: TransitionGraphViewV1['capabilities']['accept'],
    allowed?: boolean
  ) {
    if (allowed === true || capability.disposition !== 'allowed') return capability;
    return {
      disposition: 'denied' as const,
      reasons: [
        {
          code: 'REPOSITORY_AUTHORIZATION_REQUIRED' as const,
          message: 'Your current session does not authorize this decision.',
        },
      ],
    };
  }
  return {
    ...view,
    capabilities: {
      ...view.capabilities,
      accept: restrict(view.capabilities.accept, data.can_request_accept),
      reject: restrict(view.capabilities.reject, data.can_request_reject),
      override: restrict(view.capabilities.override, data.can_request_override),
    },
  };
}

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
  if (unchanged) return EMPTY_WORKSPACE_REVIEW;
  if (!view || view.checks.objectIntegrity !== 'verified')
    return 'Object integrity is unconfirmed for this snapshot.';
  if (
    outcomeStatus(view.checks.replay.observation, view.checks.replay.outcomes, ['verified']) !==
    'passed'
  )
    return 'Verified replay is required for this snapshot.';
  return undefined;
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
    (view.checks.validation.observation !== 'observed' ||
      !view.checks.validation.outcomes.length ||
      !view.checks.validation.runs.some(
        (run) =>
          run.predicate.schemaResource?.digest === review.draft.schemaHash &&
          (run.predicate.outcome === 'passed' || run.predicate.outcome === 'failed')
      ))
  )
    return 'The bound Schema has no conclusive validation result. Prepare a new complete Review before accepting or committing.';
  return undefined;
}

export type ChangeCheckStatus = 'passed' | 'failed' | 'missing' | 'inconclusive' | 'not_applicable';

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
  /** Broken rules that only warn. They never stop a commit. */
  warnings?: ChangeCheckFinding[];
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

/** Why the values of a review were not checked, when that is as it should be. */
export type ContentValidation = 'not_applicable' | 'no_schema';

export function contentValidation(
  review: WorkspaceFullSchemaReview | null | undefined,
  recorded?: 'not_applicable'
): ContentValidation | undefined {
  return review?.draft.status === 'unbound' && review.base.status === 'unbound'
    ? 'no_schema'
    : (review?.contentValidation ?? recorded);
}

export function changeCheckRows(
  view: TransitionGraphViewV1,
  contentValidation?: ContentValidation
): ChangeCheckRow[] {
  const { checks } = view;
  const required = new Set(view.capabilities.accept.reasons.map((reason) => reason.code));
  const warnings = ruleWarnings(view);
  const contentExempt =
    contentValidation !== undefined &&
    checks.validation.observation === 'no_statement_observed' &&
    !checks.validation.outcomes.length &&
    !checks.validation.runs.length;
  const validation = outcomeStatus(checks.validation.observation, checks.validation.outcomes, [
    'passed',
  ]);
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
      label: contentExempt ? 'Content validation' : 'Schema validation',
      status: contentExempt ? 'not_applicable' : validation,
      summary: contentExempt
        ? contentValidation === 'no_schema'
          ? 'This project has no schema, so its values are not checked.'
          : 'Content validation does not apply because no business content is being submitted. Required fields apply when content is added.'
        : validation === 'missing' && required.has('VALIDATION_REQUIRED')
          ? 'Required Schema validation has no recorded evidence.'
          : validationSummary(view, validation),
      ...(warnings.length && { warnings }),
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
        status === 'inconclusive'
          ? 'Runner observation recorded without a conclusive outcome.'
          : status === 'failed' && errors.length > 0
            ? `${errors.length} ${generated && !deletionAuthorization ? 'source-support ' : ''}${errors.length === 1 ? 'issue' : 'issues'} found.`
            : checks.runner.runs.map((run) => run.predicate.summary).join(' ') ||
              'Runner check observed.',
      findings: groupFindings(errors),
    });
  }
  if (checks.runner.observation !== 'observed' && required.has('RUNNER_REQUIRED')) {
    rows.push({
      id: 'runner',
      label: 'Runner check',
      status: 'missing',
      summary: 'A required Runner check has no recorded evidence.',
      findings: [],
    });
  }
  if (checks.humanConfirmation.observation === 'observed') {
    rows.push({
      id: 'confirmation',
      label: 'Human confirmation',
      status: checks.humanConfirmation.runs.length ? 'passed' : 'inconclusive',
      summary: checks.humanConfirmation.runs.length
        ? `${checks.humanConfirmation.runs.length} confirmation recorded.`
        : 'No confirmation result was recorded.',
      findings: [],
    });
  }
  if (
    checks.humanConfirmation.observation !== 'observed' &&
    required.has('HUMAN_CONFIRMATION_REQUIRED')
  ) {
    rows.push({
      id: 'confirmation',
      label: 'Human confirmation',
      status: 'missing',
      summary: 'A required human confirmation has no recorded evidence.',
      findings: [],
    });
  }
  return rows;
}

/** Whether the values only have to be completed, and nothing in them is wrong. */
export function onlyMissingContent(view: TransitionGraphViewV1): boolean {
  const findings = view.checks.validation.runs.flatMap((run) =>
    run.predicate.outcome === 'failed' ? [...run.predicate.errors, ...run.predicate.gaps] : []
  );
  return findings.length > 0 && findings.every(isMissingIssue) && !missingEvidence(view);
}

/** Whether a schema asks for evidence that a value in this review does not have yet. */
export function missingEvidence(view: TransitionGraphViewV1): boolean {
  return view.checks.validation.runs.some(
    (run) =>
      run.predicate.outcome === 'failed' &&
      [...run.predicate.errors, ...run.predicate.gaps].some(
        (finding) => finding.code === 'REQUIRED_EVIDENCE_MISSING'
      )
  );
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
    case 'PULL_REQUEST_REQUIRED':
      return {
        code: reason.code,
        title: 'Needs a pull request',
        detail: 'This branch takes changes only through a pull request.',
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
      if (missingEvidence(view))
        return {
          code: reason.code,
          title: 'A value needs a source that a person checked',
          detail:
            'Open the change, check its source and mark it as verified. If it has none, type the value yourself or add the file it comes from. Then review the changes again.' +
            (overrideAllowed ? ' You can also commit it without a source and say why.' : ''),
        };
      return {
        code: reason.code,
        title: 'Schema validation failed',
        detail: overrideAllowed
          ? 'You can still commit by recording why the failing check is acceptable.'
          : 'Fix these values, or change the rule on the Schema page, for example so that it only warns. Then review the changes again.',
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
        title: 'You cannot commit to this branch',
        detail: 'The branch rule limits who can commit.',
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
        detail: 'Automated actors need an explicit branch rule before they can commit.',
      };
    default:
      return { code: reason.code, title: 'This cannot be committed yet', detail: reason.message };
  }
}

function outcomeStatus(
  observation: 'observed' | 'no_statement_observed',
  outcomes: readonly string[],
  passing: readonly string[]
): ChangeCheckStatus {
  if (observation !== 'observed') return 'missing';
  if (outcomes.length === 0) return 'inconclusive';
  return outcomes.every((outcome) => passing.includes(outcome)) ? 'passed' : 'failed';
}

function replaySummary(replay: TransitionGraphViewV1['checks']['replay']): string {
  if (replay.observation !== 'observed') return 'No replay result was recorded.';
  if (!replay.outcomes.length) return 'Replay was observed without a conclusive outcome.';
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

function validationSummary(view: TransitionGraphViewV1, status: ChangeCheckStatus): string {
  if (status === 'missing') return 'No Schema validation was recorded.';
  if (status === 'inconclusive')
    return 'Schema validation was observed without a conclusive outcome.';
  const runs = view.checks.validation.runs;
  const failed = runs.find((run) => run.predicate.outcome === 'failed');
  if (!failed || failed.predicate.outcome !== 'failed')
    return status === 'passed' ? 'The result matches its schema.' : 'Schema validation failed.';
  const count = failed.predicate.errors.length + failed.predicate.gaps.length;
  return `${count} ${count === 1 ? 'issue' : 'issues'} against the bound schema.`;
}

/** What the rules that only warn say. A field that the schema does not name is allowed, so it is
 * no warning. */
function ruleWarnings(view: TransitionGraphViewV1): ChangeCheckFinding[] {
  return groupFindings(
    view.checks.validation.runs.flatMap(({ predicate }) =>
      predicate.outcome === 'passed' || predicate.outcome === 'failed'
        ? (predicate.warnings ?? []).filter(({ code }) => code !== 'UNDECLARED_FIELD')
        : []
    )
  );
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
