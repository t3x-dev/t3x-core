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

export const SCHEMA_CHECK_LABELS: Record<SchemaCheckStatus, string> = {
  passed: 'Passed',
  failed: 'Failed',
  running: 'Running',
  inconclusive: 'Inconclusive',
  not_applicable: 'Not applicable',
  not_checked: 'Not checked',
};

export function schemaCheckDetail(check: SchemaCheck): string {
  if (check.status === 'passed') return 'The content follows its schema.';
  if (check.status === 'failed') {
    const count = check.problems.length;
    const problems = count ? `${count} ${count === 1 ? 'problem' : 'problems'} found.` : '';
    const accepted = check.overridden ? 'Committed anyway with a recorded reason.' : '';
    return [problems || 'The content does not follow its schema.', accepted]
      .filter(Boolean)
      .join(' ');
  }
  if (check.status === 'running') return 'The check has not finished.';
  if (check.status === 'inconclusive') return 'The check ran without a clear answer.';
  if (check.status === 'not_applicable') return 'This version changed only the schema.';
  return 'No schema check is saved for this version.';
}
