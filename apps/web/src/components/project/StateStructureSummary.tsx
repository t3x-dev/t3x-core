'use client';

import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Pencil,
  Search,
} from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { ItemList, ItemRow } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import { displayName } from '@/domain/changes/changePresentation';
import { commitActor } from '@/domain/format/formatters';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { sectionName, valueText } from '@/domain/format/valueText';
import { commitActorIds } from '@/domain/history/historySearch';
import {
  buildStateDirectory,
  findStateFiles,
  type StateDirectoryEntry,
} from '@/domain/project/stateDirectory';
import {
  indexStatePointValues,
  type StatePointRow,
  type StateTreeContent,
} from '@/domain/project/stateViewModel';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import type { ApiCommit } from '@/types/api';
import { downloadConfigFile } from '@/utils/downloadConfigFile';
import styles from './StateOverviewView.module.css';

/** Keep the README within reach. Longer lists open on request. */
const FIRST_ROWS = 20;
const SEARCH_FROM = 10;
const FIRST_VALUES = 8;

const filesLabel = (count: number) => `${count} file${count === 1 ? '' : 's'}`;

function Values({ value }: { value: unknown }) {
  if (value === null || typeof value !== 'object')
    return <p className={styles.fullValue}>{String(value)}</p>;
  const entries = Object.entries(value);
  return (
    <dl className={styles.values}>
      {entries.slice(0, FIRST_VALUES).map(([key, item]) => {
        const name = Array.isArray(value) ? `Item ${Number(key) + 1}` : displayName(key);
        return (
          <div key={key}>
            <dt>{name}</dt>
            <dd>{valueText(item, name)}</dd>
          </div>
        );
      })}
      {entries.length > FIRST_VALUES && (
        <div>
          <dt>{entries.length - FIRST_VALUES} more</dt>
        </div>
      )}
    </dl>
  );
}

export function StateStructureSummary({
  rows,
  content,
  onInspect,
  onEdit,
  changedBy,
  projectId,
  statuses,
}: {
  rows: StatePointRow[] | null;
  content: StateTreeContent | null;
  onInspect?: (path?: string) => void;
  /** Opens a file in Structure, ready to type in. */
  onEdit?: (path: string) => void;
  changedBy?: ReadonlyMap<string, ApiCommit>;
  projectId: string;
  /** Sections with an open review, by key. */
  statuses?: ReadonlyMap<string, ItemStatus>;
}) {
  const entries = useMemo(
    () => (rows ? buildStateDirectory(rows, content?.schemaRoot) : []),
    [rows, content?.schemaRoot]
  );
  const values = useMemo(() => (content ? indexStatePointValues(content) : null), [content]);
  const fileCount = entries.reduce((sum, entry) => sum + entry.fileCount, 0);
  const actorName = useActorName(
    [...(changedBy?.values() ?? [])].flatMap(commitActorIds),
    projectId
  );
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
        <span>{rows ? 'Nothing here yet' : 'Directory unavailable'}</span>
        {onInspect && (
          <button type="button" className={styles.sidebarLink} onClick={() => onInspect()}>
            View in Structure <ArrowRight aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  function renderEntry(
    entry: StateDirectoryEntry,
    depth: number,
    label?: string,
    parent = ''
  ): ReactNode {
    const { row, kind } = entry;
    const isFolder = kind === 'folder';
    // A small project shows its files at once. A large one opens as a short list.
    const open = toggled[row.id] ?? (isFolder && !searchable);
    const value = values?.get(row.path)?.value;
    const name =
      label ??
      (isFolder ? `${entry.name}/` : kind === 'file' ? entry.name : sectionName(entry.name, value));
    const commit = changedBy?.get(row.path);
    const actor = commit && commitActor(commit, actorName);
    const Chevron = open ? ChevronDown : ChevronRight;
    return [
      <ItemRow
        key={row.id}
        name={name}
        icon={
          isFolder ? (
            <Chevron aria-hidden="true" />
          ) : kind === 'file' ? (
            <FileText aria-hidden="true" />
          ) : undefined
        }
        depth={depth}
        folder={isFolder ? parent + entry.name : undefined}
        value={isFolder ? filesLabel(entry.fileCount) : valueText(value, name) || row.value}
        quiet={isFolder}
        who={actor}
        // A key is unique among the sections of one document, not inside folders.
        status={kind === 'section' && !depth ? statuses?.get(row.key) : undefined}
        time={commit?.committed_at}
        open={open}
        onOpen={() => setToggled((current) => ({ ...current, [row.id]: !open }))}
      >
        {!isFolder && (
          <div className={styles.sectionDetails}>
            <Values value={value} />
            <div className={styles.sectionActions}>
              {onEdit && kind === 'file' && value !== undefined && (
                <Button
                  size="sm"
                  aria-label={`Edit ${label ?? entry.name}`}
                  onClick={() => onEdit(row.path)}
                >
                  <Pencil aria-hidden="true" />
                  Edit
                </Button>
              )}
              {onInspect && (
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Open ${label ?? entry.name} in Structure`}
                  onClick={() => onInspect(row.path)}
                >
                  Open in Structure
                  <ArrowRight aria-hidden="true" />
                </Button>
              )}
              {kind === 'file' && value !== undefined && (
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Download ${label ?? entry.name}`}
                  onClick={() => void downloadConfigFile(entry.name, value)}
                >
                  <Download aria-hidden="true" />
                  Download
                </Button>
              )}
            </div>
          </div>
        )}
      </ItemRow>,
      isFolder && open
        ? entry.children.map((child) =>
            renderEntry(child, depth + 1, undefined, `${parent}${entry.name}/`)
          )
        : null,
    ];
  }

  const list = matches ?? entries;
  const limit = showAll ? undefined : FIRST_ROWS;
  const hidden = list.length - list.slice(0, limit).length;
  return (
    <ItemList
      label="Committed values"
      columns={changedBy ? ['Name', 'Value', 'Last by', 'Status', 'Time'] : undefined}
      before={
        searchable ? (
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
        ) : null
      }
      after={
        matches && !matches.length ? (
          <output className={styles.directoryEmpty}>No file path matches “{query.trim()}”.</output>
        ) : hidden ? (
          <button type="button" className={styles.directoryMore} onClick={() => setShowAll(true)}>
            Show {hidden} more
          </button>
        ) : null
      }
    >
      {matches
        ? matches.slice(0, limit).map((match) => renderEntry(match, 0, match.filePath))
        : entries.slice(0, limit).map((entry) => renderEntry(entry, 0))}
    </ItemList>
  );
}
