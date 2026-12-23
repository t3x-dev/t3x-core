'use client';
import { ArrowRight, Copy, Download, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { excerptFilename, filterLog, type LogSource } from '@/domain/project/runLogs';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { downloadTextFile } from '@/utils/downloadTextFile';
import s from './RunLogs.module.css';

interface Props {
  sources: LogSource[];
  unavailable: number;
  recordId: string;
  params: URLSearchParams;
  update: (changes: Record<string, string | null>) => void;
  query: string;
  setQuery: (query: string) => void;
  preferred?: string;
  onChooseSource?: (id: string) => void;
}
export function RunLogs(props: Props) {
  const { sources, unavailable, params, preferred, update, setQuery } = props;
  const requested = params.get('log');
  const source = requested
    ? sources.find((row) => row.id === requested)
    : (sources.find((row) => row.id === preferred) ?? sources[0]);
  if (!source)
    return (
      <section className={s.empty}>
        <h2>
          {requested
            ? 'Selected excerpt unavailable'
            : unavailable
              ? 'Log referenced but not readable here'
              : 'No log excerpt recorded'}
        </h2>
        {requested && sources.length ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              update({ log: null, logLevel: null, line: null });
            }}
          >
            Show available excerpts
          </button>
        ) : (
          <p>
            {unavailable
              ? 'The record refers to log data without including readable text.'
              : 'This record includes no readable execution output. Its check results remain in Overview.'}
          </p>
        )}
      </section>
    );
  return <LogViewer {...props} source={source} key={source.id} />;
}

function LogViewer({
  onChooseSource,
  sources,
  source,
  unavailable,
  recordId,
  params,
  update,
  query,
  setQuery,
}: Props & { source: LogSource }) {
  const [notice, setNotice] = useState('');
  const focus = useRef<HTMLButtonElement>(null);
  const selected = params.get('line');
  const levelChoice = useViewPreference({
    key: 't3x.run.log-level',
    options: ['', 'trace', 'debug', 'info', 'warn', 'error', 'fatal', 'critical'],
    defaultValue: '',
  });
  const { lines, matches, current, nextError, levels, active } = filterLog(
    source.body,
    query,
    params.get('logLevel') ?? (selected ? null : levelChoice.value),
    selected
  );
  const filtering = !!(query.trim() || active);
  const [context, setContext] = useState(false);
  const showAll = !!(filtering && current && context);
  const visible = showAll ? lines : matches;
  const hits = new Set(matches);
  const setFilters = (level: string | null, nextQuery = query) => {
    setContext(false);
    const line =
      selected && filterLog(source.body, nextQuery, level, selected).current ? selected : null;
    if (line !== selected || level !== active) update({ log: source.id, logLevel: level, line });
  };
  const jump = (line: number) => {
    if (showAll && !matches.some((row) => row.number === line)) {
      setQuery('');
      setContext(false);
      update({ log: source.id, logLevel: null, line: String(line) });
      return;
    }
    setContext(false);
    update({ log: source.id, line: String(line) });
  };
  useEffect(() => {
    if (current?.number) focus.current?.scrollIntoView?.({ block: 'nearest' });
  }, [current?.number, showAll]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(source.body);
      setNotice('Excerpt copied');
    } catch {
      setNotice('Could not copy. Select text in the log to copy it manually.');
    }
  }
  function download() {
    try {
      downloadTextFile(excerptFilename(recordId, source), source.body, 'text/plain;charset=utf-8');
      setNotice('Excerpt download requested');
    } catch {
      setNotice('Could not download this excerpt.');
    }
  }
  return (
    <section className={s.logs} aria-label="Recorded logs">
      <header>
        {sources.length > 1 ? (
          <label className={s.source}>
            Excerpt{' '}
            <select
              aria-label="Log source"
              value={source.id}
              onChange={(e) => {
                setQuery('');
                onChooseSource?.(e.target.value);
                update({ log: e.target.value, line: null, logLevel: null });
              }}
            >
              {sources.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <strong>{source.name}</strong>
        )}
        {source.stepId ? (
          <button
            type="button"
            onClick={() => update({ panel: 'trace', step: source.stepId ?? null })}
          >
            View step <ArrowRight size={13} />
          </button>
        ) : null}
        <span className={s.spacer} />
        <button type="button" onClick={copy}>
          <Copy size={14} /> Copy excerpt
        </button>
        <button type="button" onClick={download}>
          <Download size={14} />
          Download excerpt
        </button>
      </header>
      <div className={s.scope}>
        {source.truncated ? <strong>Truncated excerpt</strong> : <span>Saved excerpt</span>}
        <span>Line numbers, copy and download refer to this excerpt only.</span>
        {unavailable > 0 ? (
          <span>Other log references without readable text · {unavailable}</span>
        ) : null}
        {notice ? <output>{notice}</output> : null}
      </div>
      <div className={s.bar}>
        <label className={s.search}>
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search log"
            placeholder="Search this excerpt"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setFilters(active, e.target.value);
            }}
          />
        </label>
        {levels.length ? (
          <label>
            Level{' '}
            <select
              value={active}
              onChange={(e) => {
                levelChoice.select(e.target.value as typeof levelChoice.value);
                setFilters(e.target.value);
              }}
            >
              <option value="">All levels</option>
              {levels.map((l) => (
                <option key={l} value={l}>
                  {l.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <span>
          {filtering
            ? `${matches.length} of ${lines.length} lines match`
            : `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`}
        </span>
        {filtering ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              levelChoice.select('');
              setFilters(null, '');
            }}
          >
            Clear filters
          </button>
        ) : null}
        <span className={s.spacer} />
        {current ? (
          <span>Line {current.number}</span>
        ) : filtering && matches.length ? (
          <span>Select a line number for context</span>
        ) : null}
        {current && filtering ? (
          <button type="button" onClick={() => setContext(!showAll)}>
            {showAll ? 'Back to matches' : 'Show context'}
          </button>
        ) : null}
        {nextError ? (
          <button type="button" onClick={() => jump(nextError.number)}>
            {current?.isError ? 'Next error' : 'Go to error'} · L{nextError.number}
          </button>
        ) : null}
      </div>
      {selected && !current ? (
        <p className={s.message}>The selected line is outside the visible results.</p>
      ) : null}
      {!visible.length ? (
        <p className={s.message}>No matching lines in this excerpt.</p>
      ) : (
        <ol className={s.body} aria-label="Log lines">
          {visible.map((row) => (
            <li
              key={row.number}
              data-error={row.isError}
              aria-current={row === current ? 'true' : undefined}
              data-muted={showAll && !hits.has(row)}
            >
              <button
                ref={row === current ? focus : undefined}
                type="button"
                aria-label={`Line ${row.number}`}
                title={`Select line ${row.number}`}
                onClick={() => jump(row.number)}
              >
                {row.number}
              </button>
              <code>{highlight(row.text, query.trim())}</code>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function highlight(text: string, query: string) {
  if (!query) return text;
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig');
  const parts = [];
  let offset = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(text.slice(offset, match.index), <mark key={match.index}>{match[0]}</mark>);
    offset = match.index + match[0].length;
  }
  parts.push(text.slice(offset));
  return parts;
}
