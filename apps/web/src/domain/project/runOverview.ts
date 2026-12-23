import { type CheckRecord, checkRecordView, object, textValue } from './checks';
import { isStaleRun, recordedDecision, resultLabel, runSubject } from './runRecords';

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
  const subject = runSubject(record, view);
  const status = view.status;
  const stale = isStaleRun(record);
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
      : '';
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
    execution,
    result,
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
