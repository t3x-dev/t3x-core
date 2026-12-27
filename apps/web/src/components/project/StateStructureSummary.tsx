'use client';

import { ArrowRight, ChevronDown, ChevronRight, FileText, Folder, Search } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { formatDate } from '@/domain/format/formatters';
import {
  buildStateDirectory,
  findStateFiles,
  type StateDirectoryEntry,
} from '@/domain/project/stateDirectory';
import type { StatePointRow } from '@/domain/project/stateViewModel';
import styles from './StateOverviewView.module.css';

const folderDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
/** Keep the README within reach. Longer lists open on request. */
const FIRST_ROWS = 20;
const SEARCH_FROM = 10;

const filesLabel = (count: number) => `${count} file${count === 1 ? '' : 's'}`;

export function StateStructureSummary({
  rows,
  onInspect,
  modifiedTimes,
}: {
  rows: StatePointRow[] | null;
  onInspect?: (path?: string) => void;
  modifiedTimes?: ReadonlyMap<string, string>;
}) {
  const entries = useMemo(() => (rows ? buildStateDirectory(rows) : []), [rows]);
  const fileCount = entries.reduce((sum, entry) => sum + entry.fileCount, 0);
  const [query, setQuery] = useState('');
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);
  const searchable = fileCount >= SEARCH_FROM;
  const matches = useMemo(
    () => (searchable && query.trim() ? findStateFiles(entries, query) : null),
    [entries, query, searchable]
  );

  if (!entries.length) {
    return (
      <div className={styles.directoryEmpty}>
        <span>{rows ? 'No top-level folders' : 'Directory unavailable'}</span>
        {onInspect && (
          <button type="button" className={styles.sidebarLink} onClick={() => onInspect()}>
            View in Structure <ArrowRight aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  function renderEntry(entry: StateDirectoryEntry, depth: number, label = entry.name): ReactNode {
    const { row, kind, keys } = entry;
    const isFolder = kind === 'folder';
    // A small project shows its files at once. A large one opens as a short list.
    const expanded = isFolder && (toggled[row.id] ?? !searchable);
    const modified = modifiedTimes?.get(row.path);
    const preview =
      isFolder || matches
        ? ''
        : row.type === 'array'
          ? 'Array'
          : keys.slice(0, 3).join(', ') + (keys.length > 3 ? '…' : '');
    const content = (
      <>
        <span className={styles.entryName} style={{ paddingInlineStart: depth * 20 }}>
          {kind === 'file' ? <FileText aria-hidden="true" /> : <Folder aria-hidden="true" />}
          <span>{isFolder ? `${label}/` : label}</span>
        </span>
        <span className={styles.entryPreview} title={preview}>
          {preview}
        </span>
        <span className={styles.entryCount}>
          {isFolder ? filesLabel(entry.fileCount) : row.value}
        </span>
        <span className={styles.entryDate}>
          {modified && (
            <time dateTime={modified} title={`Last modified ${formatDate(modified)}`}>
              {folderDate.format(new Date(modified))}
            </time>
          )}
        </span>
        {isFolder ? (
          expanded ? (
            <ChevronDown aria-hidden="true" />
          ) : (
            <ChevronRight aria-hidden="true" />
          )
        ) : (
          onInspect && <ChevronRight aria-hidden="true" />
        )}
      </>
    );
    if (isFolder)
      return [
        <button
          key={row.id}
          type="button"
          className={styles.structureRow}
          aria-expanded={expanded}
          aria-label={`${label}/, ${filesLabel(entry.fileCount)}`}
          onClick={() => setToggled((current) => ({ ...current, [row.id]: !expanded }))}
        >
          {content}
        </button>,
        expanded ? entry.children.map((child) => renderEntry(child, depth + 1)) : null,
      ];
    return onInspect ? (
      <button
        key={row.id}
        type="button"
        className={`${styles.structureRow} ${matches ? styles.matchRow : ''}`}
        aria-label={`Open ${label} in Structure`}
        onClick={() => onInspect(row.path)}
      >
        {content}
      </button>
    ) : (
      <div key={row.id} className={styles.structureRow}>
        {content}
      </div>
    );
  }

  const list = matches ?? entries;
  const shown = showAll ? list : list.slice(0, FIRST_ROWS);
  return (
    <div className={styles.directory}>
      {searchable ? (
        <label className={styles.directorySearch}>
          <Search aria-hidden="true" />
          <span className="sr-only">Find a file</span>
          <input
            type="search"
            value={query}
            placeholder={`Find a file by path in ${filesLabel(fileCount)}`}
            onChange={(event) => {
              setQuery(event.target.value);
              setShowAll(false);
            }}
          />
        </label>
      ) : null}
      {matches
        ? matches
            .slice(0, showAll ? undefined : FIRST_ROWS)
            .map((match) => renderEntry(match, 0, match.filePath))
        : shown.map((entry) => renderEntry(entry, 0))}
      {matches && !matches.length ? (
        <output className={styles.directoryEmpty}>No file path matches “{query.trim()}”.</output>
      ) : null}
      {list.length > shown.length ? (
        <button type="button" className={styles.directoryMore} onClick={() => setShowAll(true)}>
          Show {list.length - shown.length} more
        </button>
      ) : null}
    </div>
  );
}
