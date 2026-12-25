import { type checkRecordView, object, textValue } from './checks';
import type { LocatedFinding } from './runFindings';
import type { validationTrace } from './runTrace';

export type LogSource = {
  id: string;
  name: string;
  body: string;
  truncated?: boolean;
  stepId?: string;
};

// Only explicit level prefixes count. A path, diagnostic or sentence mentioning
// "error" is not necessarily an error-level log record.
// Ignore terminal color escapes for detection only. Keep the original bytes for export.
const ansiColor = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const prefix =
  /^\s*(?:(?:\[?(?:\d{4}-\d\d-\d\d[T ])?\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?\]?)\s*)?(?:\[(trace|debug|info|warn|warning|error|fatal|critical)\]|(trace|debug|info|warn|warning|error|fatal|critical)(?=\s|:|$))/i;
export function logLines(body: string) {
  const lines = body.split(/\r\n|\r|\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines.map((text, i) => {
    const match = prefix.exec(text.replace(ansiColor, ''));
    const level = (match?.[1] ?? match?.[2] ?? '').toLowerCase();
    return {
      number: i + 1,
      text,
      level: level === 'warning' ? 'warn' : level,
      isError: ['error', 'fatal', 'critical'].includes(level),
    };
  });
}

export function runLogs(
  view: ReturnType<typeof checkRecordView>,
  trace: ReturnType<typeof validationTrace>,
  findings: LocatedFinding[]
) {
  const sources: LogSource[] = [];
  const forCheck = new Map<string, LogSource>();
  const forFinding = new Map<string, LogSource>();
  let unavailable = 0;
  for (const { step, position } of trace.entries) {
    const id = textValue(step.id);
    const body = textValue(step.log_excerpt);
    if (!body) {
      if (step.log_artifact_id || step.log_truncated) unavailable++;
      continue;
    }
    const source = {
      id: `step:${id}`,
      name: `Step ${position + 1} · ${textValue(step.name) || textValue(step.step_id) || 'Unnamed step'}`,
      body,
      truncated: step.log_truncated === true,
      stepId: id,
    };
    sources.push(source);
    forCheck.set(id, source);
  }
  for (const { finding, checkId, id, check } of findings) {
    const step = checkId ? forCheck.get(checkId) : undefined;
    if (step && (!finding.log || step.body === finding.log)) {
      forFinding.set(id, step);
    } else if (finding.log) {
      const source = {
        id: `finding:${id}`,
        name: `Finding · ${finding.code || check}`,
        body: finding.log,
      };
      sources.push(source);
      forFinding.set(id, source);
    }
  }
  // A runner Statement can carry a resource reference without a readable body.
  for (const item of view.items) {
    if (item.id !== 'runner') continue;
    const runs = object(item.evidence).runs;
    if (!Array.isArray(runs)) continue;
    for (const run of runs) {
      const logs = object(object(run).predicate).logs;
      if (Array.isArray(logs)) unavailable += logs.length;
    }
  }
  return { sources, forCheck, forFinding, unavailable };
}

export function logTarget(source: LogSource) {
  const firstError = logLines(source.body).find((row) => row.isError);
  return { panel: 'logs', log: source.id, line: String(firstError?.number ?? 1), logLevel: null };
}

export function filterLog(
  body: string,
  query: string,
  level: string | null,
  selected: string | null
) {
  const lines = logLines(body);
  const levels = [...new Set(lines.map((row) => row.level).filter(Boolean))];
  const active = level && levels.includes(level) ? level : '';
  const needle = query.trim().toLowerCase();
  const matches = lines.filter(
    (row) =>
      (!active || active === row.level) && (!needle || row.text.toLowerCase().includes(needle))
  );
  const errors = matches.filter((row) => row.isError);
  const current = matches.find((row) => String(row.number) === selected);
  const nextError = errors.find((row) => row.number > (current?.number ?? 0)) ?? errors[0];
  return {
    lines,
    levels,
    active,
    matches,
    current,
    nextError: nextError === current ? undefined : nextError,
  };
}

export function excerptFilename(recordId: string, source: LogSource) {
  const name = `${recordId}-${source.id}`.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 132);
  return `${name}-excerpt${source.truncated ? '-truncated' : ''}.txt`;
}
