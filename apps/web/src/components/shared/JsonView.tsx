'use client';

import { Check, ChevronDown, ChevronRight, ChevronUp, Copy } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { jsonFoldEnds, matchingCodeLines } from '@/domain/format/json';
import { useClipboard } from '@/hooks/shared/useClipboard';
import { cn } from '@/utils/cn';
import styles from './JsonView.module.css';

// Keep the original spelling and offsets. A search may cross token boundaries.
function highlight(line: string, search: string) {
  const start = search ? line.toLowerCase().indexOf(search) : -1;
  function segment(from: number, to: number) {
    if (start < 0 || to <= start || from >= start + search.length) return line.slice(from, to);
    const left = Math.max(start, from);
    const right = Math.min(start + search.length, to);
    return (
      <>
        {line.slice(from, left)}
        <mark>{line.slice(left, right)}</mark>
        {line.slice(right, to)}
      </>
    );
  }
  const parts: ReactNode[] = [];
  const tokens = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/g;
  let cursor = 0;
  for (const match of line.matchAll(tokens)) {
    const from = match.index;
    const to = from + match[0].length;
    const kind =
      match[0][0] === '"'
        ? line[to] === ':'
          ? styles.key
          : styles.string
        : match[0] === 'null'
          ? styles.nil
          : match[0] === 'true' || match[0] === 'false'
            ? styles.bool
            : styles.number;
    if (from > cursor) parts.push(<span key={cursor}>{segment(cursor, from)}</span>);
    parts.push(
      <span key={from} className={kind}>
        {segment(from, to)}
      </span>
    );
    cursor = to;
  }
  parts.push(<span key={cursor}>{segment(cursor, line.length)}</span>);
  return parts;
}

type LinesProps = {
  lines: readonly string[];
  search?: string;
  matchLine?: number;
  selectedLine?: number;
  paths?: readonly (string | null)[];
  onSelectPath?: (path: string) => void;
  compact?: boolean;
};

const PAGE_SIZE = 400;

function JsonLines({
  lines,
  search = '',
  matchLine,
  selectedLine,
  paths,
  onSelectPath,
  compact,
}: LinesProps) {
  const ends = useMemo(() => jsonFoldEnds(lines), [lines]);
  const [folded, setFolded] = useState<Set<number>>(() => new Set());
  const visible = useMemo(() => {
    const result: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      result.push(i);
      if (!search && folded.has(i)) i = ends.get(i) ?? i;
    }
    return result;
  }, [lines, folded, ends, search]);
  const first = useRef<HTMLSpanElement>(null);
  const target = matchLine ?? selectedLine;
  const [page, setPage] = useState(() =>
    Math.floor(Math.max(0, visible.indexOf(target ?? 0)) / PAGE_SIZE)
  );
  const [previousTarget, setPreviousTarget] = useState(target);
  if (previousTarget !== target) {
    setPreviousTarget(target);
    setPage(Math.floor(Math.max(0, visible.indexOf(target ?? 0)) / PAGE_SIZE));
  }
  useEffect(() => {
    if (matchLine !== undefined)
      first.current?.querySelector('[data-match]')?.scrollIntoView?.({ block: 'nearest' });
  }, [matchLine, search]);
  const pageCount = Math.ceil(visible.length / PAGE_SIZE);
  const current = Math.min(page, Math.max(0, pageCount - 1));
  const offset = current * PAGE_SIZE;
  const changePage = (next: number) => {
    setPage(next);
    first.current?.scrollIntoView?.({ block: 'start' });
  };
  const toggle = (index: number) => {
    setFolded((previous) => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };
  return (
    <span ref={first} className={cn(styles.lines, compact && styles.compact)}>
      {current > 0 && (
        <button type="button" className={styles.page} onClick={() => changePage(current - 1)}>
          Previous {PAGE_SIZE} lines
        </button>
      )}
      {visible.slice(offset, offset + PAGE_SIZE).map((index) => {
        const end = ends.get(index);
        const collapsed = !search && folded.has(index) && end !== undefined;
        const path = paths?.[index];
        const content = (
          <>
            {highlight(lines[index], search)}
            {collapsed && <span className={styles.summary}> … {lines[end].trimStart()}</span>}
            {(collapsed ? end : index) < lines.length - 1 && '\n'}
          </>
        );
        return (
          <span
            key={index}
            className={styles.row}
            data-line={index}
            data-selected={selectedLine === index || undefined}
            data-match={matchLine === index || undefined}
          >
            {!compact && (
              <span aria-hidden="true" className={styles.gutter}>
                {index + 1}
              </span>
            )}
            {end !== undefined && !search ? (
              <button
                className={styles.fold}
                type="button"
                aria-expanded={!collapsed}
                aria-label={`${collapsed ? 'Expand' : 'Collapse'} lines ${index + 1}–${end + 1}`}
                onClick={() => toggle(index)}
              >
                {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              </button>
            ) : (
              <span />
            )}
            {path && onSelectPath ? (
              <button
                className={styles.line}
                type="button"
                aria-pressed={selectedLine === index}
                aria-label={`Select code path ${path}, line ${index + 1}`}
                onClick={() => onSelectPath(path)}
              >
                {content}
              </button>
            ) : (
              <span className={styles.line}>{content}</span>
            )}
          </span>
        );
      })}
      {current + 1 < pageCount && (
        <button type="button" className={styles.page} onClick={() => changePage(current + 1)}>
          Next {Math.min(PAGE_SIZE, visible.length - offset - PAGE_SIZE)} lines ·{' '}
          {visible.length - offset - PAGE_SIZE} remaining
        </button>
      )}
    </span>
  );
}

function CopyJson({ text }: { text: string }) {
  const { copy } = useClipboard();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const sequence = useRef(0);
  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  const label = state === 'copied' ? 'Copied JSON' : 'Copy JSON';
  return (
    <>
      <button
        type="button"
        className={styles.copy}
        aria-label={label}
        title={label}
        onClick={async () => {
          const id = ++sequence.current;
          const success = await copy(text);
          if (id === sequence.current) setState(success ? 'copied' : 'failed');
        }}
      >
        {state === 'copied' ? <Check size={14} /> : <Copy size={14} />}
      </button>
      {state === 'failed' && <output className={styles.failure}>Could not copy JSON.</output>}
    </>
  );
}

type BlockProps = ({ value: unknown } | { text: string }) & {
  className?: string;
  copy?: boolean;
  fallback?: string;
};

/** Pass a value, or the exact pretty-printed JSON already used by the host's copy action. */
export function JsonBlock(props: BlockProps) {
  const value = 'value' in props ? props.value : undefined;
  const raw = 'text' in props ? props.text : undefined;
  const text = useMemo(() => raw ?? JSON.stringify(value, null, 2), [raw, value]);
  const lines = useMemo(() => text?.split('\n'), [text]);
  if (!lines || text === undefined) return <pre className={props.className}>{props.fallback}</pre>;
  const copy = props.copy ?? true;
  return (
    <pre key={text} className={cn(styles.block, copy && styles.withCopy, props.className)}>
      {copy && <CopyJson text={text} />}
      <JsonLines lines={lines} compact />
    </pre>
  );
}

export function JsonCodeView({
  text,
  wrap = true,
  ...props
}: LinesProps & { text: string; wrap?: boolean }) {
  return (
    <code className={cn(styles.code, !wrap && styles.unwrapped)}>
      <JsonLines key={text} {...props} />
    </code>
  );
}

/** Full document controls for hosts without a code toolbar. */
export function JsonDocument({ value, className }: { value: unknown; className?: string }) {
  const text = useMemo(() => JSON.stringify(value, null, 2), [value]);
  const lines = useMemo(() => text.split('\n'), [text]);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const search = query.trim().toLowerCase();
  const matches = useMemo(() => matchingCodeLines(lines, search), [lines, search]);
  const position = matches.length ? index % matches.length : 0;
  const move = (direction: number) =>
    setIndex((position + direction + matches.length) % matches.length);
  return (
    <div className={cn(styles.document, className)}>
      <div className={styles.toolbar}>
        <input
          type="search"
          aria-label="Find in JSON"
          placeholder="Find in JSON"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && matches.length) move(event.shiftKey ? -1 : 1);
          }}
        />
        <output>
          {search
            ? matches.length
              ? `${position + 1} of ${matches.length}`
              : 'No matches'
            : `${lines.length} lines`}
        </output>
        <button
          type="button"
          aria-label="Previous match"
          disabled={!matches.length}
          onClick={() => move(-1)}
        >
          <ChevronUp size={15} />
        </button>
        <button
          type="button"
          aria-label="Next match"
          disabled={!matches.length}
          onClick={() => move(1)}
        >
          <ChevronDown size={15} />
        </button>
        <CopyJson key={text} text={text} />
      </div>
      <div data-history-scroll className={styles.viewport}>
        <JsonCodeView text={text} lines={lines} search={search} matchLine={matches[position]} />
      </div>
    </div>
  );
}

/** Don't allocate a token tree for every closed record in a list. */
export function JsonDetails({
  summary,
  className,
  children,
}: {
  summary: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className={className} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{summary}</summary>
      {open && children}
    </details>
  );
}
