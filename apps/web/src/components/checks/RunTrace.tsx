'use client';

import { ChevronDown, ChevronRight, CornerDownRight } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { JsonBlock } from '@/components/shared/JsonView';
import { object, textValue } from '@/domain/project/checks';
import { type orderedSteps, stepSummary, type validationTrace } from '@/domain/project/runTrace';
import styles from './RunTrace.module.css';

export function TraceRows<T extends { step_id?: unknown }>({
  trace,
  selected,
  onSelect,
  details,
}: {
  trace: ReturnType<typeof orderedSteps<T>>;
  selected?: string | null;
  onSelect?: (value: string | null) => void;
  details: (step: T) => ReactNode;
}) {
  const { entries, order } = trace;
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  if (!entries.length)
    return (
      <p className={styles.empty}>
        No execution steps recorded here. Check results alone do not show the order of execution.
      </p>
    );
  const allOpen = entries.every((row) => expanded.has(row.position));
  const longest = entries.reduce((max, { step }) => {
    const p = object(step);
    const ms = p.latency_ms ?? p.duration_ms;
    return typeof ms === 'number' && Number.isFinite(ms) ? Math.max(max, ms) : max;
  }, 0);
  return (
    <section className={styles.trace} aria-label="Execution steps">
      <header>
        <span>
          {entries.length} {entries.length === 1 ? 'step' : 'steps'} · {order}
        </span>
        {!onSelect ? (
          <button
            type="button"
            onClick={() =>
              setExpanded(allOpen ? new Set() : new Set(entries.map((row) => row.position)))
            }
          >
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        ) : null}
        <span className={styles.durationLabel}>Duration</span>
      </header>
      <ol>
        {entries.map(({ step, position, parentId, parent, depth }) => {
          const raw = object(step);
          const id = textValue(raw.id);
          const { name, status, duration, category } = stepSummary(raw);
          const open = onSelect && id ? selected === id : expanded.has(position);
          const failed = [
            'error',
            'failed',
            'blocked',
            'timed_out',
            'environment_required',
          ].includes(status);
          const Icon = open ? ChevronDown : ChevronRight;
          const latency = raw.latency_ms ?? raw.duration_ms;
          const tokens = object(object(raw.llm).tokens).total;
          return (
            <li key={position} data-open={open}>
              <button
                type="button"
                aria-expanded={open}
                className={styles.row}
                onClick={() => {
                  if (onSelect && id) onSelect(open ? null : id);
                  else
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (open) next.delete(position);
                      else next.add(position);
                      return next;
                    });
                }}
              >
                <span className={styles.position}>{position + 1}</span>
                <span
                  className={styles.name}
                  style={{ paddingInlineStart: Math.min(depth, 5) * 16 }}
                >
                  {parentId ? <CornerDownRight size={14} aria-hidden="true" /> : null}
                  <Icon size={15} aria-hidden="true" />
                  <strong>{name}</strong>
                  {parentId ? (
                    <span className={styles.parent} title={parentId}>
                      {parent != null
                        ? `From step ${parent + 1}`
                        : `Parent unavailable · ${parentId}`}
                    </span>
                  ) : null}
                </span>
                <span>
                  {[
                    raw.span_kind === 'llm' ? 'LLM' : textValue(raw.span_kind) || category,
                    typeof tokens === 'number' ? `${tokens.toLocaleString()} tokens` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <span className={failed ? styles.failed : styles.status}>
                  {status === 'ok' ? 'OK' : status.replaceAll('_', ' ') || 'Unknown'}
                </span>
                <span className={styles.time}>
                  {longest > 0 && typeof latency === 'number' && latency >= 0 ? (
                    <span className={styles.scale} title="Relative to the longest step">
                      <span style={{ width: `${(100 * latency) / longest}%` }} />
                    </span>
                  ) : null}
                  <span>{duration ?? 'No duration'}</span>
                </span>
              </button>
              {open ? <div className={styles.details}>{details(step)}</div> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function RunTrace({
  logFor,
  trace,
  selected,
  onSelect,
}: {
  logFor?: (id: string) => (() => void) | undefined;
  trace: ReturnType<typeof validationTrace>;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  return (
    <TraceRows
      trace={trace}
      selected={selected}
      onSelect={onSelect}
      details={(step) => {
        const { error, input, output } = stepSummary(step);
        const summary = textValue(step.summary);
        const onLog = logFor?.(textValue(step.id));
        return (
          <>
            {summary ? <p>{summary}</p> : null}
            {textValue(step.started_at) ? (
              <time dateTime={textValue(step.started_at)}>
                Started {textValue(step.started_at)}
              </time>
            ) : null}
            {error || typeof step.exit_code === 'number' ? (
              <p>
                <span className={styles.failed}>{error}</span>
                {typeof step.exit_code === 'number' ? ` Exit code ${step.exit_code}` : null}
              </p>
            ) : null}
            <div className={styles.data}>
              <Value label="Input" value={input} />
              <Value label="Output" value={output} />
            </div>
            {onLog ? (
              <button type="button" className={styles.log} onClick={onLog}>
                View in Logs{step.log_truncated ? ' · Truncated excerpt' : ''} →
              </button>
            ) : textValue(step.log_excerpt) ? (
              <details>
                <summary>{step.log_truncated ? 'Log excerpt · truncated' : 'Log excerpt'}</summary>
                <pre>{textValue(step.log_excerpt)}</pre>
              </details>
            ) : null}
          </>
        );
      }}
    />
  );
}

function Value({ label, value }: { label: string; value: unknown }) {
  return (
    <div>
      <h3>{label}</h3>
      {value === undefined ? (
        'Not recorded'
      ) : typeof value === 'string' ? (
        <pre>{value}</pre>
      ) : (
        <JsonBlock value={value} />
      )}
    </div>
  );
}
