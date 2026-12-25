import type { CheckFinding, checkRecordView } from './checks';
export type LocatedFinding = {
  finding: CheckFinding;
  checkId?: string;
  check: string;
  id: string;
};

function priority({ finding }: LocatedFinding) {
  if (finding.blocking) return 0;
  switch (finding.severity) {
    case 'critical':
    case 'error':
      return 1;
    case 'gap':
      return 2;
    case 'warning':
      return 3;
    default:
      return 4;
  }
}

export function orderedFindings(view: ReturnType<typeof checkRecordView>): LocatedFinding[] {
  const rows: LocatedFinding[] = view.runFindings.map((finding, i) => ({
    id: `record:${i}`,
    check: 'Run',
    finding,
  }));
  for (const item of view.items) {
    item.findings.forEach((finding, i) =>
      rows.push({ finding, checkId: item.id, check: item.title, id: `check:${item.id}:${i}` })
    );
  }
  return rows.sort((a, b) => priority(a) - priority(b));
}
export function findingText(value: unknown) {
  if (value === undefined) return 'Not recorded';
  return typeof value === 'string' && value ? value : JSON.stringify(value, null, 2);
}
