import type { TransitionViewV1 } from '@t3x-dev/core';
import { type CheckRecord, checkRecordView } from './checks';
import { recordedDecision } from './runRecords';

export type SchemaCheckStatus =
  | 'passed'
  | 'failed'
  | 'running'
  | 'inconclusive'
  | 'not_applicable'
  | 'not_checked';

export interface SchemaCheck {
  status: SchemaCheckStatus;
  /** The saved record behind the result. Absent when nothing was recorded. */
  record?: CheckRecord;
  /** When it was checked, for a result that is saved with the commit itself. */
  checkedAt?: string;
  checkId?: string;
  problems: { path: string; message: string }[];
  overridden: boolean;
}

function schemaItem(record: CheckRecord) {
  const id =
    record.kind === 'review' ? 'validation' : record.kind === 'schema' ? 'schema' : undefined;
  return id ? checkRecordView(record).items.find((item) => item.id === id) : undefined;
}

function schemaStatus(status: string): SchemaCheckStatus {
  if (status === 'passed' || status === 'failed' || status === 'not_applicable') return status;
  if (status === 'running' || status === 'pending') return 'running';
  return status === 'not_observed' ? 'not_checked' : 'inconclusive';
}

/** The newest recorded Schema check for one exact version. Never infer a pass from missing evidence. */
export function schemaCheck(records: readonly CheckRecord[], commit: string): SchemaCheck {
  for (const record of records) {
    if (checkRecordView(record).commit !== commit) continue;
    const item = schemaItem(record);
    if (!item) continue;
    const status = schemaStatus(item.status);
    if (status === 'not_checked') continue;
    return {
      status,
      record,
      checkId: item.id,
      problems: item.findings
        .filter((finding) => finding.severity !== 'warning')
        .map(({ path, message }) => ({ path, message })),
      overridden: recordedDecision(record) === 'overridden',
    };
  }
  return { status: 'not_checked', problems: [], overridden: false };
}

/** A merge saves its Schema check with the commit, not as a review. */
export function committedSchemaCheck(view: TransitionViewV1, commit: string): SchemaCheck {
  const payload = { snapshot: { objects: { commit: { digest: commit } }, transition: view } };
  const { record, checkId, ...check } = schemaCheck(
    [{ id: commit, address: commit, kind: 'review', created_at: '', payload }],
    commit
  );
  if (!record || view.mode !== 'transition') return check;
  return { ...check, checkedAt: view.checks.validation.runs.at(-1)?.predicate.run.recordedAt };
}

export const SCHEMA_CHECK_LABELS: Record<SchemaCheckStatus, string> = {
  passed: 'Passed',
  failed: 'Failed',
  running: 'Running',
  inconclusive: 'Inconclusive',
  not_applicable: 'Not applicable',
  not_checked: 'Not checked',
};

/** What the tag beside the name does not say yet. */
export function schemaCheckDetail(check: SchemaCheck): string {
  if (check.status !== 'failed') return '';
  return [
    check.problems.length > 0 && `Problems: ${check.problems.length}`,
    check.overridden && 'Overridden',
  ]
    .filter(Boolean)
    .join(' · ');
}
