import { CHECK_KIND_LABELS, type CheckRecord, checkRecordView, object, textValue } from './checks';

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
  current_summary: 'Current PR summary',
} as const;

export function resultLabel(status: string) {
  return Object.hasOwn(RUN_RESULTS, status)
    ? RUN_RESULTS[status as keyof typeof RUN_RESULTS]
    : status.replaceAll('_', ' ') || 'Unknown';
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

export function recordGroups(records: CheckRecord[]) {
  const groups = new Map<string, { heading?: string; records: CheckRecord[] }>();
  for (const record of records) {
    const target = reviewTarget(record);
    if (!target) {
      groups.set(record.id, { records: [record] });
      continue;
    }
    const key = JSON.stringify([target.workspace, target.revision]);
    const group = groups.get(key);
    if (group) group.records.push(record);
    else groups.set(key, { heading: `${target.name} · r${target.revision}`, records: [record] });
  }
  return groups;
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
  return number ? `${kind} #${number}` : record.address || CHECK_KIND_LABELS[record.kind];
}

export function recordedDecision(record: CheckRecord) {
  if (record.kind !== 'review') return;
  return textValue(object(object(object(record.payload.snapshot).transition).decision).outcome);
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
  const revision = /^(?:(.+?)\s*(?:·|\s)\s*)?(?:r|revision\s+)(\d+)$/i.exec(q);
  const target = revision?.[1]?.toLowerCase();
  if (pr || commit || revision) params.delete('q');
  if (pr && !params.has('pr')) params.set('pr', pr);
  if (address) params.set('q', `${address[1].toLowerCase()}-${address[2]}`);
  if (snapshot) params.set('q', snapshot[1]);
  if (revision && !params.has('kind')) params.set('kind', 'review');
  if (target) params.set('q', target);
  const match = (record: CheckRecord) => {
    if (result && checkRecordView(record).status !== result) return false;
    if (address && record.address !== params.get('q')) return false;
    if (pr && (record.kind !== 'pull-request' || textValue(record.payload.number) !== pr))
      return false;
    if (snapshot && record.kind !== 'review') return false;
    if (!revision) return true;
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
    needsFilter: Boolean(result || revision || address || pr || snapshot),
  };
}
