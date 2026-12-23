'use client';

import { JSON_SCHEMA, load } from 'js-yaml';
import { Check, ChevronDown, ChevronUp, Copy, FileText, Info, Search, X } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import styles from '@/components/project/StateCodeView.module.css';
import { StateScrollArea } from '@/components/project/StateScrollArea';
import type { StateReading } from '@/hooks/commits/useStateReading';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { cn } from '@/utils/cn';

type CodeMode = 'yaml' | 'json' | 'raw';

/** Read-only formats of the selected State. Never reads HEAD or runs validation. */
export function StateCodeView({
  yamlText,
  commitHash,
  schemaName,
  renderLayout,
  reading,
  selectedPath,
  onReturnToField,
}: {
  reading?: StateReading;
  selectedPath?: string;
  onReturnToField?: () => void;
  renderLayout?: (content: ReactNode, details: ReactNode) => ReactNode;
  schemaName?: string;
  workspaceHref?: string;
  yamlText: string;
  branch: string;
  rootKey: string;
  commitHash: string;
}) {
  const initial = reading?.state.code;
  const { value: mode, select: setMode } = useViewPreference({
    key: 't3x.state.code-format',
    options: ['yaml', 'json', 'raw'],
    defaultValue: 'yaml',
    initialValue: initial?.mode,
  });
  const [searchOpen, setSearchOpen] = useState(initial?.searchOpen ?? false);
  const [query, setQuery] = useState(initial?.query ?? '');
  const [activeMatch, setActiveMatch] = useState(initial?.activeMatch ?? 0);
  const { value: wrapLines, select: setWrapLines } = useViewPreference({
    key: 't3x.state.wrap',
    options: [false, true],
    defaultValue: false,
    initialValue: initial?.wrapLines,
  });
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || !reading) return;
    el.scrollTop = reading.state.code?.top ?? 0;
    el.scrollLeft = reading.state.code?.left ?? 0;
    const remember = () => {
      if (reading.state.code) {
        reading.state.code.top = el.scrollTop;
        reading.state.code.left = el.scrollLeft;
      }
    };
    el.addEventListener('scroll', remember);
    return () => el.removeEventListener('scroll', remember);
  }, [reading]);
  useLayoutEffect(() => {
    if (!reading) return;
    reading.state.code = {
      mode,
      searchOpen,
      query,
      activeMatch,
      wrapLines,
      top: viewport.current?.scrollTop ?? 0,
      left: viewport.current?.scrollLeft ?? 0,
    };
    reading.save();
  }, [reading, mode, searchOpen, query, activeMatch, wrapLines]);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const copySequence = useRef(0);
  const codeElement = useRef<HTMLElement>(null);
  const json = useMemo(() => {
    try {
      return {
        text: JSON.stringify(load(yamlText, { schema: JSON_SCHEMA }) ?? null, null, 2),
        error: null,
      };
    } catch {
      return {
        text: '',
        error: 'This State cannot be represented as JSON. YAML and Raw remain available.',
      };
    }
  }, [yamlText]);
  const text = mode === 'json' ? json.text : yamlText;
  const error = mode === 'json' ? json.error : null;
  const lines = useMemo(() => text.split('\n'), [text]);
  const search = searchOpen ? query.trim().toLowerCase() : '';
  const matchingLines = useMemo(
    () =>
      search
        ? lines.reduce<number[]>((results, line, index) => {
            if (line.toLowerCase().includes(search)) results.push(index);
            return results;
          }, [])
        : [],
    [lines, search]
  );
  const matches = matchingLines.length;
  useEffect(() => {
    if (!search || !matches) return;
    codeElement.current
      ?.querySelector(`[data-line="${matchingLines[activeMatch % matches]}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [activeMatch, matches, matchingLines, search]);

  useEffect(() => {
    if (searchOpen) input.current?.focus({ preventScroll: true });
  }, [searchOpen]);
  const matchScope = useRef({ mode, query, yamlText });
  useEffect(() => {
    const prior = matchScope.current;
    if (prior.mode !== mode || prior.query !== query || prior.yamlText !== yamlText)
      setActiveMatch(0);
    matchScope.current = { mode, query, yamlText };
  }, [mode, query, yamlText]);
  useEffect(() => {
    copySequence.current += 1;
    setCopied(false);
    setCopyError(null);
  }, [commitHash, mode, yamlText]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    const sequence = ++copySequence.current;
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(text);
      if (sequence === copySequence.current) setCopied(true);
    } catch {
      if (sequence === copySequence.current)
        setCopyError('Clipboard unavailable. Select and copy the code directly.');
    }
  }

  function moveMatch(direction: -1 | 1) {
    if (!matches) return;
    setActiveMatch((current) => (current + direction + matches) % matches);
  }

  const modeLabel = mode === 'raw' ? 'Plain YAML' : mode.toUpperCase();

  const content = (
    <div className={`${styles.card} ${renderLayout ? styles.embeddedCard : ''}`}>
      <header className={styles.toolbar}>
        <div className={styles.titleGroup}>
          <h2>State tree projection</h2>
        </div>

        <div className={styles.controls}>
          <div aria-label="Code format" className={styles.formatTabs} role="toolbar">
            {(['yaml', 'json', 'raw'] as const).map((format) => (
              <button
                aria-label={format === 'raw' ? 'Raw' : undefined}
                aria-pressed={mode === format}
                className={cn(styles.formatButton, mode === format && styles.formatButtonActive)}
                key={format}
                onClick={() => setMode(format)}
                type="button"
              >
                {format === 'raw' ? 'Plain' : format.toUpperCase()}
              </button>
            ))}
          </div>
          <span aria-hidden="true" className={styles.separator} />
          <label className={styles.wrapControl}>
            <span>Wrap</span>
            <button
              aria-label="Wrap lines"
              aria-pressed={wrapLines}
              className={cn(styles.switch, wrapLines && styles.switchOn)}
              onClick={() => setWrapLines(!wrapLines)}
              type="button"
            >
              <span />
            </button>
          </label>
          <button
            aria-label={copied ? 'Copied code' : `Copy ${mode === 'json' ? 'JSON' : 'YAML'} code`}
            className={styles.copyButton}
            disabled={Boolean(error)}
            onClick={() => void copy()}
            type="button"
          >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            aria-label="Find in code"
            className={cn(styles.findButton, searchOpen && 'sr-only')}
            onClick={() => setSearchOpen(true)}
            type="button"
          >
            <Search aria-hidden="true" />
          </button>
        </div>
      </header>

      {selectedPath && onReturnToField ? (
        <button
          type="button"
          className={styles.selectedPath}
          aria-label={`Back to field ${selectedPath}`}
          onClick={onReturnToField}
        >
          <span>Back to field</span>
          <code>{selectedPath}</code>
        </button>
      ) : null}
      {searchOpen ? (
        <div className={styles.searchRow}>
          <div className={styles.searchField}>
            <Search aria-hidden="true" />
            <input
              ref={input}
              aria-label="Find in code"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find in code…"
            />
          </div>
          <output className={styles.matchCount}>
            {matches ? `${Math.min(activeMatch + 1, matches)} of ${matches}` : 'No matches'}
            <span className="sr-only">{matches} matching lines</span>
          </output>
          <div className={styles.matchButtons}>
            <button
              aria-label="Previous match"
              disabled={!matches}
              onClick={() => moveMatch(-1)}
              type="button"
            >
              <ChevronUp aria-hidden="true" />
            </button>
            <button
              aria-label="Next match"
              disabled={!matches}
              onClick={() => moveMatch(1)}
              type="button"
            >
              <ChevronDown aria-hidden="true" />
            </button>
          </div>
          <span aria-hidden="true" className={styles.separator} />
          <button
            aria-label="Close search"
            className={styles.closeSearch}
            onClick={() => setSearchOpen(false)}
            type="button"
          >
            <X aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>
      ) : null}

      {(error || copyError) && (
        <p role="alert" className={styles.error}>
          {error ?? copyError}
        </p>
      )}

      <div className={styles.sourcePanel}>
        <StateScrollArea
          ref={viewport}
          label={
            mode === 'json'
              ? 'JSON content'
              : mode === 'raw'
                ? 'Raw YAML content'
                : 'Canonical YAML content'
          }
          horizontal
          className={cn(styles.codeArea, 'min-h-0 flex-1')}
          viewportClassName={styles.viewport}
        >
          <code ref={codeElement} className={cn(styles.code, wrapLines && styles.wrapped)}>
            {!error &&
              lines.map((line, index) => (
                <div
                  data-line={index}
                  className={cn(
                    styles.codeLine,
                    search && matchingLines[activeMatch % matches] === index && styles.activeLine
                  )}
                  key={`${index}:${line}`}
                >
                  <span aria-hidden="true" className={styles.lineNumber}>
                    {index + 1}
                  </span>
                  <span
                    className={cn(
                      styles.lineText,
                      'whitespace-pre',
                      wrapLines && styles.lineTextWrapped
                    )}
                  >
                    {mode === 'raw' ? markSearch(line, search) : highlightLine(line, mode, search)}
                  </span>
                </div>
              ))}
          </code>
        </StateScrollArea>

        <div className={styles.statusRow}>
          <FileText aria-hidden="true" />
          <span>{modeLabel === 'YAML' ? 'Canonical YAML' : modeLabel}</span>
          <span aria-hidden="true">·</span>
          <span>Read-only</span>
          <span>· {error ? '—' : lines.length} lines</span>
        </div>
      </div>
      <div className={styles.noteRow}>
        <span className={styles.infoIcon}>
          <Info aria-hidden="true" />
        </span>
        <span>
          This view and its copies show the field tree for <code>{commitHash}</code>.
          {renderLayout
            ? ' For relations, use Version actions → Export full State.'
            : ' Use Export for the complete State, including relations.'}
        </span>
      </div>
    </div>
  );
  const details = (
    <aside
      className={`${styles.side} ${renderLayout ? styles.embeddedSide : ''}`}
      aria-label="Source information"
    >
      <section className={styles.panel}>
        <h3>Source</h3>
        <dl>
          <dt>Format</dt>
          <dd>{modeLabel === 'YAML' ? 'Canonical YAML' : modeLabel}</dd>
          <dt>Lines</dt>
          <dd>{error ? '—' : lines.length}</dd>
          <dt>Size</dt>
          <dd>{error ? '—' : `${new TextEncoder().encode(text).byteLength} B`}</dd>
          <dt>Schema</dt>
          <dd>
            <code>{schemaName || 'Not specified'}</code>
          </dd>
        </dl>
      </section>
    </aside>
  );
  return renderLayout ? (
    renderLayout(content, details)
  ) : (
    <section aria-label="YAML code view" className={styles.root}>
      {content}
      {details}
    </section>
  );
}

function highlightLine(line: string, mode: CodeMode, search: string): ReactNode {
  if (mode === 'json') return highlightJsonLine(line, search);
  const match = line.match(/^(\s*(?:-\s+)?)("(?:[^"\\]|\\.)*"|[^:#]+)(:)(\s*)(.*)$/);
  if (!match) return markSearch(line, search);
  return (
    <>
      {match[1]}
      <span className={styles.key}>{markSearch(`${match[2]}${match[3]}`, search)}</span>
      {match[4]}
      <span className={valueClass(match[5])}>{markSearch(match[5], search)}</span>
    </>
  );
}

function highlightJsonLine(line: string, search: string): ReactNode {
  const match = line.match(/^(\s*)("(?:[^"\\]|\\.)*")(\s*:\s*)?(.*)$/);
  if (!match) return markSearch(line, search);
  return (
    <>
      {match[1]}
      <span className={match[3] ? styles.key : styles.stringValue}>
        {markSearch(match[2], search)}
      </span>
      {match[3]}
      <span className={valueClass(match[4])}>{markSearch(match[4], search)}</span>
    </>
  );
}

function valueClass(value: string): string | undefined {
  const clean = value.replace(/,$/, '').trim();
  if (/^(true|false)$/.test(clean)) return styles.booleanValue;
  if (clean === 'null') return styles.nullValue;
  if (/^-?\d+(?:\.\d+)?$/.test(clean)) return styles.numberValue;
  if (/^".*"$/.test(clean)) return styles.stringValue;
  return clean ? styles.stringValue : undefined;
}

function markSearch(text: string, search: string): ReactNode {
  if (!search) return text;
  const index = text.toLowerCase().indexOf(search);
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark className={styles.searchMatch}>{text.slice(index, index + search.length)}</mark>
      {text.slice(index + search.length)}
    </>
  );
}
