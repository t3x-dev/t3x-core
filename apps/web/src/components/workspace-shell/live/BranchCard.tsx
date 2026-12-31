import {
  ArrowRight,
  ChevronDown,
  GitBranch,
  GitBranchPlus,
  GitCommitHorizontal,
  Search,
  X,
} from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Key } from '@/components/shared/Key';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatUserFacingError } from '@/domain/format/errors';
import { shortHash } from '@/domain/format/formatters';
import { type BranchChoice, branchChoices } from '@/domain/project/branchPicker';
import { useBranchHeadReader } from '@/hooks/commits/useBranchHeadSummary';
import type { UseBranchesResult } from '@/hooks/shared/useBranches';
import { preventRepeatedActivation } from '../CardDecision';
import palette from '../palette.module.css';
import styles from './BranchCard.module.css';
import { BranchRow, CreateBranchRow } from './BranchRows';
import ui from './RichMessage.module.css';

export interface BranchControls {
  projectId: string;
  projectName: string;
  branch: string;
  inventory: UseBranchesResult;
  canEdit: boolean;
  blocked?: string;
  change: (branch: string) => void;
}

/** The branch name above the chat. Pressing it lists the branches to switch to. */
export function BranchPicker({ controls, label }: { controls: BranchControls; label?: string }) {
  const [open, setOpen] = useState(false);
  // Closing while a branch is being created would lose the switch to it.
  const [saving, setSaving] = useState(false);
  return (
    <Popover open={open} onOpenChange={(value) => (value || !saving) && setOpen(value)}>
      <PopoverTrigger asChild>
        {label ? (
          <button type="button" className={ui.link}>
            {label}
          </button>
        ) : (
          <button
            type="button"
            className={ui.connected}
            title={controls.branch}
            aria-label={'Current branch ' + controls.branch}
          >
            <GitBranch size={14} aria-hidden="true" />
            <span>{controls.branch}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={`${palette.scope} ${styles.popover}`}
        aria-label="Branches"
        onEscapeKeyDown={(event) => {
          // The first Escape clears the search. The next one closes the list.
          if (event.target instanceof HTMLInputElement && event.target.value)
            event.preventDefault();
        }}
      >
        <BranchCard
          controls={controls}
          saving={saving}
          setSaving={setSaving}
          close={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}

function BranchCard({
  controls,
  saving: locked,
  setSaving,
  close,
}: {
  controls: BranchControls;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  close: () => void;
}) {
  const { projectId, branch, inventory, canEdit, blocked, change } = controls;
  const { branches, branchHeads, loading, error, hasFullList, refresh } = inventory;
  const [query, setQuery] = useState('');
  const [naming, setNaming] = useState(false);
  const [cursor, setCursor] = useState<BranchChoice>();
  const [failure, setFailure] = useState<string>();
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const hintId = useId();
  const resultsId = useId();
  const pending = useRef(false);
  const latest = useRef<BranchControls | null>(controls);
  const readHead = useBranchHeadReader(projectId);
  const canCreate = canEdit && branches.includes(branch);
  const incomplete = hasFullList === false;
  const disabled = locked || !!blocked || !!error || loading || incomplete;
  const { options, initial, invalid } = branchChoices(
    branches,
    branch,
    query,
    canCreate && !incomplete
  );
  const selected = cursor
    ? options.find((item) => item.kind === cursor.kind && item.name === cursor.name)
    : initial;
  const switching = selected?.kind === 'switch';
  const current = switching && selected.name === branch;
  const head = branchHeads[branch];
  const label = canCreate ? 'Find or create a branch' : 'Find a branch';

  useEffect(() => {
    if (incomplete && !loading && !error) void refresh();
  }, [incomplete, loading, error, refresh]);
  useLayoutEffect(() => {
    latest.current = controls;
    return () => {
      latest.current = null;
    };
  }, [controls]);
  useLayoutEffect(() => {
    if (cursor)
      list.current?.querySelector('[data-selected]')?.scrollIntoView?.({ block: 'nearest' });
    else if (list.current) list.current.scrollTop = 0;
  }, [cursor, query]);

  function edit(text: string) {
    setQuery(text);
    setFailure(undefined);
    setCursor(undefined);
    if (!text) setNaming(false);
  }

  function clear() {
    edit('');
    search.current?.focus();
  }

  async function choose(choice: BranchChoice) {
    if (disabled || pending.current) return;
    const { name } = choice;
    if (choice.kind === 'switch') {
      close();
      if (name !== branch) change(name);
      return;
    }
    if (!canCreate || initial?.kind !== 'create' || name !== initial.name) return;
    pending.current = true;
    setSaving(true);
    setFailure(undefined);
    try {
      await inventory.create(name, branch);
      const active = latest.current;
      if (!active || active.projectId !== projectId || active.branch !== branch) return;
      close();
      if (active.canEdit && !active.blocked) active.change(name);
    } catch (cause) {
      setFailure(formatUserFacingError(cause, 'Branch creation could not be confirmed.'));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (locked || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      clear();
      return;
    }
    if (disabled) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat && selected) void choose(selected);
    } else if (options.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const from = selected ? options.indexOf(selected) : step === 1 ? -1 : 0;
      setCursor(options[(from + step + options.length) % options.length]);
    }
  }

  const action = locked
    ? 'Creating…'
    : switching
      ? 'Switch branch'
      : query.trim()
        ? 'Create & switch'
        : 'New branch';
  const branchCount = branches.length + (branches.length === 1 ? ' branch' : ' branches');
  const problem = error || failure || invalid;
  return (
    <section className={styles.body} aria-label="Project branches">
      <header>
        <h2>
          {!switching && (naming || selected?.kind === 'create') ? 'New branch' : 'Switch branch'}
        </h2>
      </header>
      <div className={styles.search}>
        <Search size={16} aria-hidden="true" />
        <input
          ref={search}
          type="search"
          aria-label={label}
          placeholder={naming ? 'Type a new branch name' : label}
          value={query}
          disabled={locked}
          aria-invalid={!!invalid}
          aria-describedby={hintId}
          aria-controls={resultsId}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => edit(event.target.value)}
          onKeyDown={handleKey}
        />
        {(query || naming) && (
          <button
            type="button"
            disabled={locked}
            aria-label={query ? 'Clear search' : 'Cancel new branch'}
            onClick={clear}
          >
            <X size={15} />
          </button>
        )}
      </div>
      <div className={styles.modes}>
        <span>{!loading && !error && !incomplete && branchCount}</span>
        <small className={styles.keys} aria-hidden="true">
          <Key>↑</Key>
          <Key>↓</Key> Browse <Key>↵</Key>
          {switching && !current ? 'Switch' : selected?.kind === 'create' ? 'Create' : 'Select'}
        </small>
      </div>
      <div id={hintId} className={styles.hint}>
        {blocked && <output>{blocked}</output>}
        {(loading || (incomplete && !error)) && <output>Loading branches…</output>}
        {problem && (
          <p role="alert">
            {problem}{' '}
            {(error || failure) && (
              <button
                type="button"
                className={styles.retry}
                disabled={loading || locked}
                onClick={() => {
                  setFailure(undefined);
                  void refresh();
                }}
              >
                {error ? 'Retry' : 'Refresh branches'}
              </button>
            )}
          </p>
        )}
        {!disabled && selected && (
          <span className="sr-only" aria-live="polite">
            {current
              ? 'Current branch'
              : selected.kind === 'create'
                ? 'Create and switch to'
                : 'Switch to'}{' '}
            {selected.name}
          </span>
        )}
        {!problem && !loading && !incomplete && !options.length && (
          <output>No matching branches.</output>
        )}
      </div>
      <ul ref={list} className={styles.list} id={resultsId} aria-label="Branches">
        {options.map((item) => {
          const choice = {
            name: item.name,
            selected: item === selected,
            disabled,
            onSelect: () => void choose(item),
          };
          return item.kind === 'create' ? (
            <CreateBranchRow key="create" {...choice} branch={branch} head={head} />
          ) : (
            <BranchRow
              key={`branch:${item.name}`}
              {...choice}
              current={item.name === branch}
              inventory={inventory}
              readHead={readHead}
            />
          );
        })}
      </ul>
      {canCreate && (
        <div className={styles.footer}>
          <div className={styles.source}>
            {!selected && (
              <span>
                <GitCommitHorizontal size={15} /> From <bdi>{branch}</bdi>
                {head && <code title={head}>· {shortHash(head)}</code>}
              </span>
            )}
            {current ? (
              'You’re already on this branch.'
            ) : naming && !query ? (
              <>
                Enter a new name above. Your draft stays on <bdi>{branch}</bdi>.
              </>
            ) : (
              <>
                Your draft stays on <bdi>{branch}</bdi>.
              </>
            )}
          </div>
          <button
            className={styles.primary}
            type="button"
            disabled={disabled || current || (!selected && (!!query.trim() || naming))}
            onKeyDown={preventRepeatedActivation}
            onClick={() => {
              if (selected) void choose(selected);
              else {
                setNaming(true);
                search.current?.focus();
              }
            }}
          >
            {switching ? <ArrowRight size={16} /> : <GitBranchPlus size={16} />}
            {action}
          </button>
        </div>
      )}
    </section>
  );
}
