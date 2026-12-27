'use client';

import { ChevronDown, GitBranch, Search, SlidersHorizontal, UserRound } from 'lucide-react';
import styles from './HistoryList.module.css';

export function HistoryFilters({
  branch,
  branches,
  onBranch,
  author,
  authors,
  authorLabel = (value) => value,
  onAuthor,
  from,
  to,
  search,
  onSearch,
  update,
  open,
  active,
  onClear,
}: {
  branch: string;
  branches: string[];
  onBranch: (value: string) => void;
  author: string;
  authors: string[];
  authorLabel?: (value: string) => string;
  onAuthor: (value: string) => void;
  from: string;
  to: string;
  search: string;
  onSearch: (value: string) => void;
  update: (changes: Record<string, string | null>) => void;
  open: boolean;
  active: boolean;
  onClear: () => void;
}) {
  return (
    <>
      <div className={styles.listTitle} data-intro-target="history-branch-filter">
        <label className={styles.filterControl}>
          <GitBranch size={15} aria-hidden="true" />
          <select
            aria-label="History branch filter"
            value={branch}
            onChange={(e) => onBranch(e.target.value)}
          >
            <option value="all">All branches</option>
            {Array.from(new Set([...branches, ...(branch === 'all' ? [] : [branch])])).map(
              (name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              )
            )}
          </select>
          <ChevronDown size={13} aria-hidden="true" />
        </label>
        <button
          type="button"
          className={styles.backButton}
          aria-expanded={open}
          aria-controls="history-filters"
          data-active={active || undefined}
          onClick={() => update({ filters: open ? 'closed' : 'open' })}
        >
          <SlidersHorizontal size={14} aria-hidden="true" /> Filters
        </button>
      </div>
      {open && (
        <div className={styles.controls} id="history-filters">
          <label className={styles.searchControl}>
            <Search size={15} aria-hidden="true" />
            <input
              aria-label="Search commits"
              placeholder="Title, field, #number, hash or author"
              type="search"
              value={search}
              onChange={(event) => onSearch(event.target.value)}
            />
          </label>
          <label className={styles.filterControl}>
            <UserRound size={15} aria-hidden="true" />
            <select
              aria-label="Participant filter"
              value={author}
              onChange={(event) => onAuthor(event.target.value)}
            >
              <option value="all">All participants</option>
              {Array.from(new Set([...authors, ...(author === 'all' ? [] : [author])])).map(
                (name) => (
                  <option key={name} value={name}>
                    {authorLabel(name)}
                  </option>
                )
              )}
            </select>
            <ChevronDown size={13} aria-hidden="true" />
          </label>
          <label className={styles.filterControl}>
            From
            <input
              aria-label="From date"
              type="date"
              value={from}
              onChange={(e) => update({ from: e.target.value || null })}
            />
          </label>
          <label className={styles.filterControl}>
            To
            <input
              aria-label="To date"
              type="date"
              value={to}
              onChange={(e) => update({ to: e.target.value || null })}
            />
          </label>
        </div>
      )}
      {active && (
        <div className={styles.filterStatus}>
          <span>
            {[search, author !== 'all' && author, from && 'From ' + from, to && 'To ' + to]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <button type="button" className={styles.textAction} onClick={onClear}>
            Clear filters
          </button>
        </div>
      )}
    </>
  );
}
