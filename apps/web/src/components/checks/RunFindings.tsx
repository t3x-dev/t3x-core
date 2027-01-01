import { ArrowRight, Braces, FileText } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import type { CheckFinding } from '@/domain/project/checks';
import type { LocatedFinding } from '@/domain/project/runFindings';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { FindingValue } from './FindingValue';
import s from './RunFindings.module.css';

function severityOf(finding: CheckFinding) {
  return finding.blocking ? 'blocking' : finding.severity || 'unspecified';
}
function label(value: string) {
  return value === 'unspecified'
    ? 'Severity not recorded'
    : value[0].toUpperCase() + value.slice(1);
}

export function FindingDetails({
  finding,
  fieldHref,
  source,
  onInspect,
  selected,
  onLog,
}: {
  finding: CheckFinding;
  fieldHref?: string;
  source?: string;
  onInspect?: () => void;
  selected?: boolean;
  onLog?: () => void;
}) {
  const severity = severityOf(finding);
  const required =
    finding.path &&
    [
      `${finding.path} is required before commit.`,
      `${finding.path.split('/').at(-1)} is required.`,
    ].includes(finding.message);
  const missingField =
    required && !source && severity === 'gap' && finding.code === 'REQUIRED_SLOT_MISSING';
  const message = missingField ? '' : required ? 'Required before commit.' : finding.message;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (source && selected) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [source, selected]);

  return (
    <article
      ref={ref}
      className={s.finding}
      data-severity={severity}
      aria-current={selected || undefined}
    >
      <header>
        <strong>{missingField ? 'Missing required field' : label(severity)}</strong>
        {selected ? <span className={s.selected}>Selected finding</span> : null}
        {fieldHref ? (
          <Link
            className={s.field}
            prefetch={false}
            href={fieldHref}
            title="Open this field in the checked State"
          >
            <Braces size={13} aria-hidden="true" /> <code>{finding.path}</code> in State{' '}
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        ) : finding.path ? (
          <span className={s.field}>
            <Braces size={13} aria-hidden="true" /> <code>{finding.path}</code>
          </span>
        ) : null}
        {finding.code && !missingField ? <code className={s.code}>{finding.code}</code> : null}
        {source &&
          (onInspect ? (
            <button type="button" onClick={onInspect} title="View this check in Overview">
              View check · {source} <ArrowRight size={13} aria-hidden="true" />
            </button>
          ) : (
            <span>Run-level finding</span>
          ))}
      </header>
      {message ? <p>{message}</p> : null}
      {finding.reason && finding.reason !== finding.message ? (
        <p className={s.reason}>{finding.reason}</p>
      ) : null}
      {finding.file || finding.line ? (
        <div className={s.location}>
          {finding.file ? (
            <span>
              <FileText size={13} aria-hidden="true" />
              File{' '}
              <code>
                {finding.file}
                {finding.line ? `:${finding.line}` : ''}
              </code>
            </span>
          ) : finding.line ? (
            <span>Line {finding.line}</span>
          ) : null}
        </div>
      ) : null}
      {finding.expected !== undefined || finding.actual !== undefined ? (
        <dl className={s.assertion}>
          <div>
            <dt>Expected</dt>
            <dd>
              <FindingValue value={finding.expected} />
            </dd>
          </div>
          <div>
            <dt>Actual</dt>
            <dd>
              <FindingValue value={finding.actual} />
            </dd>
          </div>
        </dl>
      ) : null}
      {onLog ? (
        <button type="button" className={s.logLink} onClick={onLog}>
          View in Logs <ArrowRight size={13} />
        </button>
      ) : null}
      {finding.log ? (
        <details>
          <summary>Finding log excerpt</summary>
          <pre>{finding.log}</pre>
        </details>
      ) : null}
    </article>
  );
}

export function RunFindings({
  projectId,
  rows,
  fieldHref,
  selectedId,
  severity,
  openCheck,
  logFor,
  update,
}: {
  projectId: string;
  rows: LocatedFinding[];
  fieldHref: (path: string, id: string) => string | undefined;
  selectedId: string | null;
  severity: string | null;
  logFor?: (id: string) => (() => void) | undefined;
  openCheck: (id: string, finding: string) => void;
  update: (values: Record<string, string | null>) => void;
}) {
  const levels = [...new Set(rows.map(({ finding }) => severityOf(finding)))];
  const preference = useViewPreference({
    key: 't3x.run.severity',
    scope: { projectId },
    options: ['', ...levels],
    defaultValue: '',
  });
  const level = severity ?? (selectedId ? '' : preference.value);
  const selected = levels.includes(level) ? level : '';
  const filtered = rows.filter(({ finding }) => !selected || severityOf(finding) === selected);
  if (!rows.length)
    return (
      <section className={s.empty}>
        <h2>No findings recorded</h2>
        <p>See Overview for the result and scope of each check.</p>
      </section>
    );
  return (
    <div className={s.list}>
      <div className={s.header}>
        <label>
          Severity
          <select
            value={selected}
            onChange={(e) => {
              preference.select(e.target.value);
              update({ severity: e.target.value });
            }}
          >
            <option value="">All severities</option>
            {levels.map((level) => (
              <option key={level} value={level}>
                {label(level)}
              </option>
            ))}
          </select>
        </label>
        {filtered.length < rows.length ? (
          <output>
            {filtered.length} of {rows.length} findings
          </output>
        ) : null}
      </div>
      {filtered.map((row) => {
        const id = row.checkId;
        return (
          <FindingDetails
            key={row.id}
            finding={row.finding}
            source={row.check}
            fieldHref={fieldHref(row.finding.path, row.id)}
            selected={row.id === selectedId}
            onLog={logFor?.(row.id)}
            onInspect={id ? () => openCheck(id, row.id) : undefined}
          />
        );
      })}
    </div>
  );
}
