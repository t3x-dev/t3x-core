import { shortHash } from '@/domain/format/formatters';
import { type CheckRecord, checkRecordView, object, textValue } from './checks';
import { recordedDecision, resultLabel, reviewTarget } from './runRecords';

export function elapsedTime(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  if (value < 1000) return `${Math.round(value)} ms`;
  if (value < 60_000) return `${Number((value / 1000).toFixed(2))} s`;
  const seconds = Math.floor(value / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

export function runDuration(payload: Record<string, unknown>) {
  const start = Date.parse(textValue(payload.started_at));
  const end = Date.parse(textValue(payload.finished_at));
  return elapsedTime(payload.duration_ms) ?? elapsedTime(end - start);
}

export function initialCheck(view: ReturnType<typeof checkRecordView>, selected: string | null) {
  return (
    view.items.find((item) => item.id === selected) ??
    view.items.find((item) =>
      ['failed', 'blocked', 'timed_out', 'environment_required'].includes(item.status)
    ) ??
    view.items.find((item) => !['passed', 'skipped', 'not_applicable'].includes(item.status)) ??
    view.items[0]
  );
}

function prOutcome(items: ReturnType<typeof checkRecordView>['items']) {
  if (!items.length) return 'not_observed';
  if (items.some((item) => item.status === 'failed')) return 'failed';
  if (items.some((item) => item.status === 'blocked')) return 'blocked';
  if (items.some((item) => ['pending', 'running'].includes(item.status))) return 'pending';
  if (items.every((item) => item.status === 'passed')) return 'passed';
  if (items.some((item) => item.status === 'not_verified')) return 'not_verified';
  if (items.some((item) => item.status === 'warning')) return 'warning';
  return 'no_conclusion';
}

/** A saved snapshot, an execution and replaceable PR checks have different lifetimes. */
export function runOverview(record: CheckRecord, view = checkRecordView(record)) {
  const p = record.payload;
  const review = record.kind === 'review';
  const pr = record.kind === 'pull-request';
  const archived = pr && (record.payload.status === 'merged' || record.payload.status === 'closed');
  const schema = record.kind === 'schema';
  const target = reviewTarget(record);
  const draft = object(object(p.result_json).draft_revision);
  const workspace = view.workspace.replace(/^workspace_branch:/, '');
  const subject = review
    ? target
      ? `${target.name} · r${target.revision}`
      : workspace || 'Workspace review'
    : pr
      ? view.target
      : schema
        ? view.commit
          ? `Commit ${shortHash(view.commit)}`
          : 'Commit not recorded'
        : [
            workspace,
            Number.isSafeInteger(draft.workspace_revision) ? `r${draft.workspace_revision}` : '',
            Number.isSafeInteger(draft.composition_revision)
              ? `Content r${draft.composition_revision}`
              : '',
          ]
            .filter(Boolean)
            .join(' · ') || 'Workspace version not recorded';
  const scope = review
    ? 'Review snapshot'
    : pr
      ? textValue(p.title) || 'Current PR checks'
      : schema
        ? [textValue(p.schema_name) || 'Schema', textValue(p.schema_version)]
            .filter(Boolean)
            .join(' · ')
        : view.title || 'Content validation';
  const status = view.status;
  const stale = status === 'stale' || p.gate_status === 'stale';
  const execution = review
    ? 'Snapshot saved'
    : pr
      ? archived
        ? 'Saved summary'
        : 'Current summary'
      : status === 'timed_out'
        ? 'Timed out'
        : status === 'environment_required'
          ? 'Environment required'
          : ['pending', 'running'].includes(status)
            ? resultLabel(status)
            : p.finished_at || status === 'passed' || status === 'failed'
              ? 'Finished'
              : 'Not recorded';
  const inProgress = ['running', 'pending'].includes(status);
  const result = pr
    ? prOutcome(view.items)
    : review
      ? view.status
      : ['passed', 'failed'].includes(status)
        ? status
        : status === 'stale' && view.items.some((step) => step.status === 'failed')
          ? 'failed'
          : status === 'timed_out'
            ? 'no_conclusion'
            : 'not_observed';
  const reason = view.items
    .filter((item) => ['failed', 'blocked'].includes(item.status))
    .map((item) => item.title)
    .filter(Boolean);
  const checkDetail = reason.length
    ? reason.join(', ')
    : view.items.length
      ? `${view.items.length} ${view.items.length === 1 ? 'check' : 'checks'}`
      : 'No checks recorded';
  const applicability = stale
    ? 'Stale'
    : review
      ? 'This snapshot only'
      : pr
        ? archived
          ? 'Recorded PR only'
          : 'Current PR only'
        : schema
          ? 'Recorded commit only'
          : 'Recorded input only';
  const note = stale
    ? 'This evidence is stale. Check the current version before continuing.'
    : pr
      ? archived
        ? 'Only the last recorded checks are available. Earlier executions are not retained.'
        : view.notice
      : review
        ? 'Check the current Workspace separately.'
        : schema
          ? 'New commits need their own checks.'
          : 'Current draft not verified here.';
  const decision = recordedDecision(record);
  const disposition = decision
    ? decision[0].toUpperCase() + decision.slice(1)
    : review
      ? 'No decision recorded'
      : pr
        ? textValue(p.status) || 'Not recorded'
        : 'Tracked separately';
  const explanation = object(object(object(p.snapshot).transition).decision).rationale;
  const rationale = textValue(object(explanation).value) || textValue(explanation);
  return {
    subject,
    archived,
    scope,
    execution,
    result,
    checkDetail,
    applicability,
    note,
    stale,
    disposition,
    rationale,
    duration: runDuration(p),
    inProgress,
    identity: review
      ? view.snapshot
      : pr
        ? textValue(p.source_commit_hash)
        : schema
          ? view.commit
          : textValue(p.input_hash),
  };
}
