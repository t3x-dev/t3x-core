import { operationCrumbs } from '@/domain/changes/changePresentation';
import { shortHash } from '@/domain/format/formatters';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { DRAFT_YOP_NAMES } from '@/domain/workspaces/draftStructure';
import {
  CHECK_KIND_LABELS,
  type CheckRecord,
  checkRecordView,
  checksRan,
  object,
  passedCheckCount,
  textValue,
} from './checks';

export const RUN_RESULTS = {
  passed: 'Passed',
  failed: 'Failed',
  running: 'Running',
  pending: 'Pending',
  not_observed: 'Not observed',
  no_conclusion: 'Inconclusive',
  stale: 'Stale',
  timed_out: 'Timed out',
  environment_required: 'Environment required',
  not_verified: 'Not checked',
} as const;

export function resultLabel(status: string) {
  if (Object.hasOwn(RUN_RESULTS, status)) return RUN_RESULTS[status as keyof typeof RUN_RESULTS];
  const label = status.replaceAll('_', ' ');
  return label ? label[0].toUpperCase() + label.slice(1) : 'Unknown';
}

export function reviewTarget(record: CheckRecord) {
  if (record.kind !== 'review') return;
  const workspace = textValue(record.payload.workspace_id);
  const precondition = object(object(object(record.payload.snapshot).review).precondition);
  const revision = precondition.workspaceRevision;
  if (!workspace || typeof revision !== 'number' || !Number.isSafeInteger(revision)) return;
  const branch = textValue(precondition.refName);
  return {
    workspace,
    revision,
    name: workspace === `workspace_branch:${branch}` ? branch : workspace,
  };
}

// Display matching, adjacent observations together. Never infer a predecessor or
// transfer a decision to another snapshot. Filtered results stay individually addressable.
function sameReviewEvidence(receipt: CheckRecord, earlier: CheckRecord) {
  const a = reviewTarget(receipt);
  const b = reviewTarget(earlier);
  if (!a || !b || a.workspace !== b.workspace || a.revision !== b.revision) return false;
  const id = textValue(receipt.payload.transition_id);
  if (!id || id !== earlier.payload.transition_id || !snapshotDecision(receipt)) return false;
  const digest = textValue(receipt.payload.review_digest);
  if (!digest || digest !== earlier.payload.review_digest) return false;
  const previous = receipt.payload.supersedes_snapshot_id;
  if (
    previous &&
    (previous !== earlier.payload.snapshot_id ||
      !receipt.payload.supersedes_snapshot_digest ||
      receipt.payload.supersedes_snapshot_digest !== earlier.payload.snapshot_digest)
  )
    return false;
  const first = object(receipt.payload.snapshot);
  const second = object(earlier.payload.snapshot);
  if (snapshotDecision(earlier) || object(object(second.objects).commit).digest) return false;
  const result = textValue(object(object(first.objects).result).digest);
  if (!result || result !== object(object(second.objects).result).digest) return false;
  if (object(object(second.transition).decision).observation !== 'not_supplied') return false;
  const precondition = object(object(first.review).precondition);
  const checks = object(first.transition).checks;
  return (
    !!precondition.proposalDigest &&
    Array.isArray(precondition.statementDigests) &&
    precondition.statementDigests.length > 0 &&
    JSON.stringify(precondition) === JSON.stringify(object(second.review).precondition) &&
    !!checks &&
    JSON.stringify(checks) === JSON.stringify(object(second.transition).checks) &&
    JSON.stringify(receipt.payload.operation_preview) ===
      JSON.stringify(earlier.payload.operation_preview) &&
    receipt.payload.content_validation === earlier.payload.content_validation
  );
}

export function recordGroups(records: CheckRecord[], filtered = false) {
  const rows: { record: CheckRecord; earlier?: CheckRecord }[] = [];
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    const next = records[index + 1];
    if (!filtered && next && sameReviewEvidence(record, next)) {
      rows.push({ record, earlier: next });
      index++;
    } else rows.push({ record });
  }
  return rows;
}

export function recordLabel(record: CheckRecord) {
  const kind =
    record.kind === 'review'
      ? 'Review'
      : record.kind === 'pull-request'
        ? 'PR'
        : record.kind === 'schema'
          ? 'Schema'
          : 'Validation';
  const number = record.address?.match(/^(?:review|pr|schema|validation)-([1-9]\d*)$/)?.[1];
  if (number) return `${kind} #${number}`;
  if (record.kind === 'review') {
    const id = textValue(record.payload.snapshot_id) || record.id.replace(/^review:/, '');
    return `Snapshot ${id.replace(/^rvs_/, '').slice(0, 8)}`;
  }
  return record.address || CHECK_KIND_LABELS[record.kind];
}

/** Name a Review by its first recorded operation. */
export function operationHeading(preview: unknown) {
  const { name, path, location, total } = object(preview);
  if (
    typeof name !== 'string' ||
    ![...DRAFT_YOP_NAMES, 'add', 'remove'].some((op) => op === name) ||
    typeof path !== 'string' ||
    !path ||
    typeof total !== 'number' ||
    !Number.isSafeInteger(total) ||
    total < 1
  )
    return;
  const field = typeof location === 'string' && location ? location : path;
  const crumbs = operationCrumbs(field);
  const owner = crumbs.at(-2);
  const place = owner ? `${crumbs.at(-1)} in ${owner}` : crumbs.at(-1);
  return `${name[0].toUpperCase() + name.slice(1)} ${place}${total > 1 ? ` +${total - 1} more` : ''}`;
}

export function runTitle(record: CheckRecord) {
  const p = record.payload;
  if (record.kind === 'review')
    return operationHeading(record.payload.operation_preview) ?? recordLabel(record);
  if (record.kind === 'pull-request')
    return [`PR #${p.number}`, textValue(p.title)].filter(Boolean).join(' · ');
  if (record.kind === 'validation') return textValue(p.workflow_name) || 'Content validation';
  return textValue(p.schema_name) ? `${p.schema_name} validation` : 'Schema validation';
}

function validationVersion(record: CheckRecord) {
  return object(record.payload.draft_revision ?? object(record.payload.result_json).draft_revision);
}

export function isStaleRun(record: CheckRecord) {
  return (
    record.payload.status === 'stale' ||
    record.payload.gate_status === 'stale' ||
    record.payload.readiness_current === false
  );
}

export function runSubject(record: CheckRecord, view: ReturnType<typeof checkRecordView>) {
  const target = reviewTarget(record);
  if (target) return `${target.name} · r${target.revision}`;
  if (record.kind === 'pull-request') return view.target;
  if (record.kind === 'schema')
    return view.commit ? `Commit ${shortHash(view.commit)}` : 'Commit not recorded';
  const workspace = view.workspace.replace(/^workspace_branch:/, '');
  if (record.kind === 'review') return workspace || 'Workspace review';
  const draft = validationVersion(record);
  return (
    [
      workspace,
      Number.isSafeInteger(draft.workspace_revision) ? `r${draft.workspace_revision}` : '',
      Number.isSafeInteger(draft.composition_revision)
        ? `Content r${draft.composition_revision}`
        : '',
    ]
      .filter(Boolean)
      .join(' · ') || 'Workspace version: none'
  );
}

/** What one row in the list says: the result in words, one block per check, and one status. */
export function runResult(record: CheckRecord, view = checkRecordView(record)) {
  const checks = view.items.filter((item) => item.status !== 'not_applicable');
  const failed = checks.filter(({ status }) => status === 'failed' || status === 'blocked');
  const problems = Number(record.payload.error_count ?? 0) + Number(record.payload.gap_count ?? 0);
  const running = ['running', 'pending'].includes(view.status);
  const decision = recordedDecision(record);
  const outcome = running
    ? resultLabel(view.status)
    : checks.length > 1
      ? [
          passedCheckCount(checks),
          failed.length <= 2 && failed.map((item) => item.title).join(', '),
        ]
          .filter(Boolean)
          .join(' · ')
      : record.kind === 'schema' && view.status === 'failed' && problems
        ? `${problems} ${problems === 1 ? 'problem' : 'problems'}`
        : record.kind === 'pull-request' && !checks.length
          ? checksRan(object(record.payload).checks as { status: string }[])
            ? 'Schema not set'
            : 'Not run yet'
          : resultLabel(view.status);
  const value = [
    outcome,
    decision && resultLabel(decision),
    isStaleRun(record) && view.status !== 'stale' && checks.length > 0 && 'out of date',
  ]
    .filter(Boolean)
    .join(', ');
  const pr = record.kind === 'pull-request';
  const over = ['merged', 'closed'].includes(textValue(record.payload.status));
  const status: ItemStatus | undefined =
    (record.kind === 'review' && view.commit) || record.payload.status === 'merged'
      ? 'Done'
      : over || decision === 'rejected' || (isStaleRun(record) && !pr)
        ? undefined
        : failed.length ||
            // A pull request cannot be merged on checks of an older version.
            (isStaleRun(record) && checks.length > 0) ||
            ['failed', 'blocked', 'timed_out', 'environment_required'].includes(view.status)
          ? 'Blocked'
          : view.status !== 'passed' || record.kind === 'review'
            ? undefined
            : record.kind === 'pull-request'
              ? 'Ready'
              : 'Done';
  return { value, status, checks };
}

/** Where a record belongs, without the revision numbers. The record's own page has those. */
export function runPlace(record: CheckRecord, view: ReturnType<typeof checkRecordView>) {
  if (record.kind === 'pull-request' || record.kind === 'schema') return runSubject(record, view);
  return reviewTarget(record)?.name ?? view.workspace.replace(/^workspace_branch:/, '');
}

function snapshotDecision(record: CheckRecord) {
  return textValue(object(object(object(record.payload.snapshot).transition).decision).outcome);
}

/** A Decision made through MCP is recorded beside the fixed snapshot, not inside it. */
export function recordedDecision(record: CheckRecord) {
  if (record.kind !== 'review') return;
  return snapshotDecision(record) || textValue(object(record.payload.recorded_outcome).outcome);
}

/** Keep server-side authorization, exact scope and cursor order. Only the result and
 * Workspace revision are derived from summary payloads, never from current readiness. */
export function runSearch(query: string) {
  const params = new URLSearchParams(query);
  const result = params.get('result');
  params.delete('result');
  const q = params.get('q')?.trim() ?? '';
  const pr = /^pr\s*#?\s*(\d+)$/i.exec(q)?.[1];
  const commit = /^commit\s*#?\s*([1-9]\d{0,17})$/i.exec(q)?.[1];
  const address = /^(review|validation|schema)\s*#\s*([1-9]\d*)$/i.exec(q);
  const snapshot = /^snapshot\s+(\S+)$/i.exec(q);
  const content = /(?:^|\s*·\s*)content\s+r(\d+)$/i.exec(q);
  const version = content ? q.slice(0, content.index) : q;
  const revision = /^(?:(.+?)\s*(?:·|\s)\s*)?(?:r|revision\s+)(\d+)$/i.exec(version);
  const target = (revision ? revision[1] : content ? version : '')?.toLowerCase();
  if (pr || commit || revision || content) params.delete('q');
  if (pr && !params.has('pr')) params.set('pr', pr);
  if (address) params.set('q', `${address[1].toLowerCase()}-${address[2]}`);
  if (snapshot) params.set('q', snapshot[1]);
  if (content && !params.has('kind')) params.set('kind', 'validation');
  if (target) params.set('q', target);
  const match = (record: CheckRecord) => {
    if (result === 'stale' && !isStaleRun(record)) return false;
    if (result && result !== 'stale') {
      const { status } = checkRecordView(record);
      // A blocked pull request check is a failure to the person who looks for one.
      if (status !== result && !(result === 'failed' && status === 'blocked')) return false;
    }
    if (address && record.address !== params.get('q')) return false;
    if (pr && (record.kind !== 'pull-request' || textValue(record.payload.number) !== pr))
      return false;
    if (snapshot && record.kind !== 'review') return false;
    if (!revision && !content) return true;
    if (record.kind === 'validation') {
      const draft = validationVersion(record);
      return (
        (!revision || draft.workspace_revision === Number(revision[2])) &&
        (!content || draft.composition_revision === Number(content[1])) &&
        (!target || textValue(record.payload.workspace_id).toLowerCase().includes(target))
      );
    }
    if (content || !revision) return false;
    const ref = reviewTarget(record);
    return (
      ref?.revision === Number(revision[2]) &&
      (!target ||
        ref.name.toLowerCase().includes(target) ||
        ref.workspace.toLowerCase().includes(target))
    );
  };
  return {
    params,
    commit,
    match,
    needsFilter: Boolean(result || revision || content || address || pr || snapshot),
  };
}
