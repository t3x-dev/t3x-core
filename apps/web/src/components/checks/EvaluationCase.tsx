import type { evaluationFor } from '@/domain/project/evaluation';
import { findingText } from '@/domain/project/runFindings';
import s from './EvaluationCase.module.css';

type Report = ReturnType<typeof evaluationFor>;

export function EvaluationSummary({ report }: { report: Report }) {
  if (
    !report.execution &&
    report.outcome === 'Not recorded' &&
    !report.scoreLabel &&
    !report.rules &&
    !report.duration &&
    report.tokens === undefined
  )
    return (
      <p className={s.note}>
        No case execution, rule outcome or usage totals recorded for this run.
      </p>
    );
  return (
    <dl className={s.facts} aria-label="Evaluation summary">
      <div>
        <dt>Case execution</dt>
        <dd>{report.execution || 'Not recorded'}</dd>
      </div>
      <div>
        <dt>Case evaluation</dt>
        <dd data-outcome={report.outcome}>{report.outcome}</dd>
      </div>
      <div>
        <dt>Score</dt>
        <dd>{report.scoreLabel ?? 'Not recorded'}</dd>
      </div>
      <div>
        <dt>Rule version</dt>
        <dd>{report.rules || 'Not recorded'}</dd>
      </div>
      <div>
        <dt>Elapsed time</dt>
        <dd>{report.duration ?? 'Not recorded'}</dd>
      </div>
      <div>
        <dt>Total tokens</dt>
        <dd>{report.tokens?.toLocaleString() ?? 'Not recorded'}</dd>
      </div>
    </dl>
  );
}

function Pair({
  left,
  right,
  values,
}: {
  left: string;
  right: string;
  values: [unknown, unknown];
}) {
  return (
    <div className={s.pair}>
      <div>
        <h3>{left}</h3>
        <pre>{findingText(values[0])}</pre>
      </div>
      <div>
        <h3>{right}</h3>
        <pre>{findingText(values[1])}</pre>
      </div>
    </div>
  );
}

export function EvaluationCase({
  report,
  selected,
  select,
}: {
  report: Report;
  selected: string | null;
  select: (position: number) => void;
}) {
  const { checks, caseName } = report;
  const focus = selected
    ? checks.find((row) => String(row.position) === selected)
    : (checks.find((row) => row.state === 'Failed') ?? checks[0]);
  return (
    <section aria-label="Case report" className={s.report}>
      <header>
        <h2>{caseName ? `Case · ${caseName}` : 'Recorded input and output'}</h2>
        {report.evaluatedAt ? (
          <time dateTime={report.evaluatedAt} title={report.evaluatedAt}>
            Evaluated{' '}
            {Number.isFinite(Date.parse(report.evaluatedAt))
              ? new Date(report.evaluatedAt).toLocaleString()
              : report.evaluatedAt}
          </time>
        ) : null}
      </header>
      {report.failure ? <p data-outcome="Failed">{report.failure}</p> : null}
      {report.summary ? <p>{report.summary}</p> : null}
      <Pair left="Input" right="Output" values={[report.input, report.output]} />
      <header>
        <h2>Rule checks</h2>
        {checks.length ? (
          <span>
            {report.passed} passed · {report.failed} failed · {report.skipped} skipped
          </span>
        ) : null}
      </header>
      {!checks.length ? (
        <p>No individual rule results recorded.</p>
      ) : (
        <div className={s.inspector}>
          <nav aria-label="Rules in this case">
            {checks.map((row) => (
              <button
                key={row.position}
                aria-label={`${row.rule || `Rule ${row.position}`} ${row.state}`}
                type="button"
                aria-current={row === focus ? 'true' : undefined}
                onClick={() => select(row.position)}
              >
                <span>{row.rule || `Rule ${row.position}`}</span>
                <span data-outcome={row.state}>{row.state}</span>
              </button>
            ))}
          </nav>
          {focus ? (
            <section aria-label="Selected rule">
              <div className={s.title}>
                <h3>{focus.rule || `Rule ${focus.position}`}</h3>
                <strong data-outcome={focus.state}>{focus.state}</strong>
              </div>
              {focus.message ? <p>{focus.message}</p> : null}
              {focus.state !== 'Skipped' ||
              focus.expected !== undefined ||
              focus.actual !== undefined ? (
                <Pair left="Expected" right="Actual" values={[focus.expected, focus.actual]} />
              ) : null}
            </section>
          ) : (
            <p>This rule is unavailable in the saved report. Choose a recorded rule.</p>
          )}
        </div>
      )}
    </section>
  );
}

export function AdditionalMetrics({ report }: { report: Report }) {
  if (!report.metrics.length) return null;
  return (
    <section className={s.report}>
      <header>
        <h2>Recorded metrics</h2>
      </header>
      <dl className={s.facts}>
        {report.metrics.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{String(v)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
