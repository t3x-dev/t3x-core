'use client';

import { FileText, GitCommitHorizontal, Search, TextCursorInput, X } from 'lucide-react';
import Link from 'next/link';
import { type KeyboardEvent, useDeferredValue, useId, useMemo, useRef, useState } from 'react';
import { tabIcons } from '@/components/project/projectTabIcons';
import type { ProjectTabId } from '@/components/project/projectTabModel';
import { useRepositoryBranches } from '@/components/project/RepositoryRouteContext';
import { Key } from '@/components/shared/Key';
import { When } from '@/components/shared/When';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  excerpt,
  type SearchEntry,
  type SearchGroup,
  type SearchKind,
  searchProject,
} from '@/domain/project/projectSearch';
import { SEARCHED_COMMITS, useProjectSearch } from '@/hooks/projects/useProjectSearch';
import styles from './ProjectSearch.module.css';

const SHOWN = 5;

const GROUPS = {
  page: 'Pages',
  file: 'Files',
  value: 'Values',
  rule: 'Schema',
  review: 'Reviews',
  commit: 'Commits',
} as const satisfies Record<SearchKind, string>;

const icons = {
  file: FileText,
  value: TextCursorInput,
  rule: tabIcons.schemas,
  review: tabIcons.reviews,
  commit: GitCommitHorizontal,
};

export interface SearchPage {
  id: ProjectTabId;
  label: string;
  href: string;
}

export interface ProjectSearchProps {
  projectId: string;
  repositoryPath: string;
  branch: string;
  pages: readonly SearchPage[];
  onClose: () => void;
}

/** One field for the pages, files, values, rules, reviews and commits of a project. */
export function ProjectSearch(props: ProjectSearchProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className={styles.dialog} showCloseButton={false} aria-describedby={undefined}>
        <DialogTitle className="sr-only">Search this project</DialogTitle>
        <SearchField {...props} />
      </DialogContent>
    </Dialog>
  );
}

function SearchField({ projectId, repositoryPath, branch, pages, onClose }: ProjectSearchProps) {
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [whole, setWhole] = useState<SearchKind[]>([]);
  const { entries, failed, loading, retry } = useProjectSearch(
    projectId,
    repositoryPath,
    branch,
    useRepositoryBranches(projectId, true)
  );
  const typed = useDeferredValue(query);
  const pageEntries = useMemo(
    () =>
      pages.map(
        ({ id, label, href }): SearchEntry => ({
          id: `page:${id}`,
          kind: 'page',
          name: label,
          href,
        })
      ),
    [pages]
  );
  const groups = useMemo<SearchGroup[]>(
    () =>
      typed.trim()
        ? searchProject([...pageEntries, ...entries], typed)
        : [{ kind: 'page', entries: pageEntries }],
    [entries, pageEntries, typed]
  );
  const shown = groups.map((group) => ({
    ...group,
    visible:
      group.kind === 'page' || whole.includes(group.kind)
        ? group.entries
        : group.entries.slice(0, SHOWN),
  }));
  // The arrows also reach "Show all", so its row counts.
  const total = shown.reduce(
    (sum, { entries: found, visible }) =>
      sum + visible.length + Number(found.length > visible.length),
    0
  );
  const at = Math.min(active, total - 1);
  const olderCommits = entries.filter(({ kind }) => kind === 'commit').length === SEARCHED_COMMITS;
  const optionId = (index: number) => `${listId}-${index}`;

  function move(to: number) {
    const next = (to + total) % total;
    setActive(next);
    document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' });
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !total) return;
    if (event.key === 'ArrowDown') move(at + 1);
    else if (event.key === 'ArrowUp') move(at - 1);
    else if (event.key === 'Enter') document.getElementById(optionId(at))?.click();
    else return;
    event.preventDefault();
  }

  let index = -1;
  return (
    <>
      <div className={styles.field}>
        <Search size={18} aria-hidden="true" />
        <input
          role="combobox"
          aria-label="Search this project"
          aria-expanded={total > 0}
          aria-controls={listId}
          aria-activedescendant={total ? optionId(at) : undefined}
          aria-autocomplete="list"
          placeholder="Find a file, a value, a review or a commit"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setWhole([]);
            list.current?.scrollTo?.({ top: 0 });
          }}
          onKeyDown={onKeyDown}
        />
        <button type="button" onClick={onClose} aria-label="Close search">
          <Key>Esc</Key>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.results} ref={list}>
        <div id={listId} role="listbox" aria-label="Results">
          {shown.map(({ kind, entries: found, visible }) => (
            // biome-ignore lint/a11y/useSemanticElements: a listbox groups its options by role.
            <div key={kind} role="group" aria-label={GROUPS[kind]} className={styles.group}>
              <p aria-hidden="true">
                {GROUPS[kind]}
                {kind !== 'page' && <span>{found.length}</span>}
                {kind === 'commit' && olderCommits && <span>in the newest {SEARCHED_COMMITS}</span>}
              </p>
              {visible.map((entry) => {
                index += 1;
                const own = index;
                return (
                  <Result
                    key={entry.id}
                    id={optionId(own)}
                    entry={entry}
                    query={typed}
                    active={own === at}
                    onPoint={() => setActive(own)}
                    onOpen={onClose}
                  />
                );
              })}
              {found.length > visible.length && (
                <button
                  type="button"
                  role="option"
                  id={optionId(++index)}
                  aria-selected={index === at}
                  tabIndex={-1}
                  className={styles.more}
                  // The field keeps the focus, so the arrows go on from here.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setWhole([...whole, kind])}
                >
                  Show all {found.length}
                </button>
              )}
            </div>
          ))}
        </div>
        <output className={styles.note}>
          {loading
            ? 'Reading the project…'
            : typed.trim() && !total && !failed.length
              ? `Nothing on ${branch} matches “${typed.trim()}”`
              : null}
        </output>
        {failed.length > 0 && (
          <p role="alert" className={styles.note}>
            Could not search {failed.join(' and ')}.{' '}
            <button type="button" onClick={retry}>
              Try again
            </button>
          </p>
        )}
      </div>
      <p className={styles.keys} aria-hidden="true">
        <span>
          <Key>↑</Key> <Key>↓</Key> Move
        </span>
        <span>
          <Key>↵</Key> Open
        </span>
        <span className={styles.branch}>{branch}</span>
      </p>
    </>
  );
}

function Result({
  id,
  entry,
  query,
  active,
  onPoint,
  onOpen,
}: {
  id: string;
  entry: SearchEntry;
  query: string;
  active: boolean;
  onPoint: () => void;
  onOpen: () => void;
}) {
  const Icon =
    entry.kind === 'page'
      ? tabIcons[entry.id.slice('page:'.length) as ProjectTabId]
      : icons[entry.kind];
  return (
    <Link
      id={id}
      role="option"
      aria-selected={active}
      tabIndex={-1}
      href={entry.href}
      prefetch={false}
      className={styles.result}
      onMouseMove={active ? undefined : onPoint}
      onClick={(event) => {
        // A new tab leaves the results where they are.
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey) onOpen();
      }}
    >
      <Icon size={16} aria-hidden="true" />
      <span className={styles.name}>
        <strong>{entry.name}</strong>
        {entry.place && <span>{entry.place}</span>}
      </span>
      {entry.value && (
        <span className={styles.value} title={entry.value}>
          {excerpt(entry.value, query)}
        </span>
      )}
      {entry.time && (
        <span className={styles.time}>
          <When at={entry.time} />
        </span>
      )}
    </Link>
  );
}
