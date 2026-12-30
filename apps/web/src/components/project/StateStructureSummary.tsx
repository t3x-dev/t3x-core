'use client';

import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Download,
  Ellipsis,
  FileText,
  Pencil,
  Search,
} from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { ItemList, ItemRow } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { displayName } from '@/domain/changes/changePresentation';
import { commitActor } from '@/domain/format/formatters';
import { changeValues, SIDE_BY_SIDE, valueText } from '@/domain/format/valueText';
import { commitActorIds } from '@/domain/history/historySearch';
import {
  commitChanges,
  crumbsInFile,
  type FileChange,
  lastFileChange,
} from '@/domain/project/lastFileChange';
import {
  buildStateFiles,
  findStateFiles,
  isConfigFileName,
  type StateDirectoryEntry,
} from '@/domain/project/stateDirectory';
import {
  indexStatePointValues,
  type StatePointRow,
  type StateTreeContent,
  semanticContentToPlain,
} from '@/domain/project/stateViewModel';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import type { ApiCommit } from '@/types/api';
import { downloadConfigFile } from '@/utils/downloadConfigFile';
import { FileFields } from './FileFields';
import styles from './StateOverviewView.module.css';

/** Keep the README within reach. Longer lists open on request. */
const FIRST_ROWS = 20;
const SEARCH_FROM = 10;

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** The folders and files with the newest change first. The others keep their order. */
function newestFirst(
  entries: StateDirectoryEntry[],
  changedBy: ReadonlyMap<string, ApiCommit> | undefined
) {
  const changedAt = (entry: StateDirectoryEntry): number =>
    entry.kind === 'folder'
      ? Math.max(0, ...entry.children.map(changedAt))
      : Date.parse(changedBy?.get(entry.row.path)?.committed_at ?? '') || 0;
  const times = new Map(entries.map((entry) => [entry, changedAt(entry)]));
  return [...entries].sort((a, b) => times.get(b)! - times.get(a)!);
}

/** Rows arrive in pre-order, so everything inside follows until the next row at the same depth. */
function rowsInside(rows: StatePointRow[], file: StatePointRow) {
  const start = rows.findIndex((row) => row.id === file.id);
  // Several roots share one file, so all of them are inside.
  if (start < 0) return rows;
  const end = rows.findIndex((row, index) => index > start && row.depth <= file.depth);
  return rows.slice(start + 1, end < 0 ? undefined : end);
}

/** The folders and files of a project. What is inside a file is for Structure. */
export function StateStructureSummary({
  rows,
  content,
  onInspect,
  onEdit,
  changedBy,
  parents,
  news,
  projectId,
  projectName,
}: {
  rows: StatePointRow[] | null;
  content: StateTreeContent | null;
  onInspect?: (path?: string) => void;
  /** Opens a file in Structure, ready to type in. */
  onEdit?: (path: string) => void;
  changedBy?: ReadonlyMap<string, ApiCommit>;
  projectId: string;
  projectName: string;
  /** What the commits in `changedBy` started from, by hash. */
  parents?: ReadonlyMap<string, ApiCommit>;
  /** The places that changed since this person's last visit. */
  news?: readonly string[];
}) {
  const entries = useMemo(
    () => (rows ? buildStateFiles(rows, projectName, content?.schemaRoot) : []),
    [rows, projectName, content?.schemaRoot]
  );
  const values = useMemo(() => (content ? indexStatePointValues(content) : null), [content]);
  // Content without files is one file, so its last change is the newest of all.
  const whole =
    entries.length === 1 && entries[0]!.kind === 'file' && !isConfigFileName(entries[0]!.row.key);
  const wholeContent = useMemo(
    () => (content ? semanticContentToPlain(content) : undefined),
    [content]
  );
  const lastChange = [...(changedBy?.values() ?? [])].reduce<ApiCommit | undefined>(
    (newest, commit) =>
      newest && Date.parse(newest.committed_at) >= Date.parse(commit.committed_at)
        ? newest
        : commit,
    undefined
  );
  const changes = useMemo(
    () =>
      new Map(
        [...new Set(changedBy?.values() ?? [])].map((commit) => {
          const parent = parents?.get(commit.hash);
          return [commit.hash, parent && commitChanges(commit, parent)] as const;
        })
      ),
    [changedBy, parents]
  );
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
    // Without a Structure view, a file opens in place. The only file is open from the start.
    const inPlace = !isFolder && !onInspect;
    const open = isFolder
      ? (toggled[row.id] ?? !searchable)
      : inPlace
        ? (toggled[row.id] ?? whole)
        : undefined;
    const value = row.path ? values?.get(row.path)?.value : wholeContent;
    const name = label ?? (isFolder ? `${entry.name}/` : entry.name);
    const commit = whole ? lastChange : changedBy?.get(row.path);
    const Chevron = open ? ChevronDown : ChevronRight;
    const last =
      !isFolder && commit ? lastFileChange(row.path, commit, changes.get(commit.hash)) : undefined;
    const isNew =
      !isFolder &&
      !!news?.some((path) => !row.path || path === row.path || path.startsWith(`${row.path}/`));
    const canEdit = onEdit && kind === 'file' && !!row.path && value !== undefined;
    const canDownload = kind === 'file' && value !== undefined;
    return [
      <ItemRow
        key={row.id}
        name={name}
        icon={isFolder ? <Chevron aria-hidden="true" /> : <FileText aria-hidden="true" />}
        mark={isNew ? 'Changed since your last visit' : undefined}
        depth={depth}
        folder={isFolder ? parent + entry.name : undefined}
        value={
          isFolder && !open ? counted(entry.fileCount, 'file') : last && !last.change ? 'Added' : ''
        }
        bar={last?.change && <LastChange last={last} />}
        quiet
        who={isFolder ? undefined : commit && commitActor(commit, actorName)}
        time={isFolder ? undefined : commit?.committed_at}
        open={open}
        onOpen={
          isFolder || inPlace
            ? () => setToggled((current) => ({ ...current, [row.id]: !open }))
            : () => onInspect?.(row.path || undefined)
        }
        menu={
          (canEdit || canDownload) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button aria-label={`Actions for ${name}`} size="icon-sm" variant="ghost">
                  <Ellipsis aria-hidden="true" size={16} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canEdit && (
                  <DropdownMenuItem onSelect={() => onEdit(row.path)}>
                    <Pencil aria-hidden="true" size={15} />
                    Edit
                  </DropdownMenuItem>
                )}
                {canDownload && (
                  <DropdownMenuItem onSelect={() => void downloadConfigFile(entry.name, value)}>
                    <Download aria-hidden="true" size={15} />
                    Download
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )
        }
      >
        {inPlace && open && values && (
          <FileFields rows={rowsInside(rows ?? [], row)} values={values} />
        )}
      </ItemRow>,
      isFolder && open
        ? entry.children.map((child) =>
            renderEntry(child, depth + 1, undefined, `${parent}${entry.name}/`)
          )
        : null,
    ];
  }

  // A long list hides most files, so the ones that changed last come first.
  const ordered = searchable ? newestFirst(entries, changedBy) : entries;
  const list = matches ?? entries;
  const limit = showAll ? undefined : FIRST_ROWS;
  const hidden = list.length - list.slice(0, limit).length;
  return (
    <ItemList
      label="Project files"
      withoutStatus
      columns={changedBy ? ['Name', 'Last change', 'Who', '', 'Time'] : undefined}
      before={
        searchable ? (
          <label className={styles.directorySearch}>
            <Search aria-hidden="true" />
            <span className="sr-only">Find a file</span>
            <input
              type="search"
              value={query}
              placeholder={`Find a file by path in ${counted(fileCount, 'file')}`}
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
        : ordered.slice(0, limit).map((entry) => renderEntry(entry, 0))}
    </ItemList>
  );
}

/** Both sides fit on the line of the row. */
const fits = (values: unknown[]) =>
  values.every((value) => !value || typeof value !== 'object') &&
  values.reduce<number>(
    (sum, value) => sum + (value === undefined ? 0 : valueText(value).length),
    0
  ) <= SIDE_BY_SIDE;

/** The value that changed last in a file. A long one is one line of text here. */
function LastChange({ last: { change, others } }: { last: FileChange }) {
  if (!change) return null;
  const name = crumbsInFile(change.crumbs).map(displayName).join(' › ');
  return (
    <span className={styles.lastChange}>
      <span>{name}</span>
      {fits([change.before, change.after]) ? (
        <ChangeValue kind={change.kind} before={change.before} after={change.after} />
      ) : (
        <span className={styles.lastText}>{changeValues([change])}</span>
      )}
      {others > 0 && <span>{`+${others} more`}</span>}
    </span>
  );
}
