import {
  ArrowRight,
  BookOpen,
  GitBranch,
  GitBranchPlus,
  GitCommitHorizontal,
  LockKeyhole,
  Search,
  X,
} from 'lucide-react';
import {
  type KeyboardEvent,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { formatUserFacingError } from '@/domain/format/errors';
import { shortHash } from '@/domain/format/formatters';
import { type BranchChoice, branchChoices } from '@/domain/project/branchPicker';
import { useBranchHeadReader } from '@/hooks/commits/useBranchHeadSummary';
import type { UseBranchesResult } from '@/hooks/shared/useBranches';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { preventRepeatedActivation } from '../CardDecision';
import type { Tool } from '../shell';
import { CardCloseAction, ToolCard } from '../ToolCard';
import picker from '../ToolPicker.module.css';
import styles from './BranchCard.module.css';
import { BranchRow, CreateBranchRow, SampleTagRows } from './BranchRows';

export interface BranchControls {
  projectId: string;
  projectName: string;
  branch: string;
  inventory: UseBranchesResult;
  canEdit: boolean;
  blocked?: string;
  change: (branch: string) => void;
  showSample: () => void;
}

export function branchTool(controls: BranchControls): Tool {
  return {
    id: 'branches',
    label: 'Branches',
    icon: GitBranch,
    tone: 'teal',
    entries: [{ section: 'settings', keywords: 'branch switch new create tags sample example' }],
    closePrompt: (dirty) =>
      dirty
        ? {
            description: 'Closing clears the branch name you entered.',
            keepLabel: 'Keep editing',
            discardLabel: 'Discard name and close',
          }
        : undefined,
    render: ({ onDirtyChange }) => <BranchCard controls={controls} onDirtyChange={onDirtyChange} />,
  };
}

function BranchCard({
  controls,
  onDirtyChange,
}: {
  controls: BranchControls;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { projectId, branch, inventory, canEdit, blocked, change, showSample } = controls;
  const { branches, branchHeads, loading, error, hasFullList, refresh } = inventory;
  const closing = !!useContext(CardCloseAction);
  const [query, setQuery] = useState('');
  const [tagQuery, setTagQuery] = useState('');
  const { value: tags, select: setTags } = useViewPreference({
    key: 't3x.workspace.branch-tags',
    scope: { projectId },
    options: [false, true],
    defaultValue: false,
  });
  const [naming, setNaming] = useState(false);
  const [cursor, setCursor] = useState<BranchChoice>();
  const [failure, setFailure] = useState<string>();
  const [saving, setSaving] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const hintId = useId();
  const resultsId = useId();
  const pending = useRef(false);
  const latest = useRef<BranchControls | null>(controls);
  const readHead = useBranchHeadReader(projectId);
  const canCreate = canEdit && branches.includes(branch);
  const incomplete = hasFullList === false;
  const locked = closing || saving;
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
  const label = tags
    ? 'Find a sample tag'
    : canCreate
      ? 'Find or create a branch'
      : 'Find a branch';
  const value = tags ? tagQuery : query;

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
    onDirtyChange(canCreate && (initial?.kind === 'create' || !!failure || (naming && !!invalid)));
  }, [canCreate, naming, failure, invalid, initial?.kind, onDirtyChange]);
  useLayoutEffect(() => {
    if (cursor && !tags)
      list.current?.querySelector('[data-selected]')?.scrollIntoView?.({ block: 'nearest' });
    else if (list.current) list.current.scrollTop = 0;
  }, [cursor, query, tags, tagQuery]);

  function edit(text: string) {
    if (tags) return setTagQuery(text);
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
    if (disabled || tags || pending.current) return;
    const { name } = choice;
    if (choice.kind === 'switch') {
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
      edit('');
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
    if (tags || disabled) return;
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

  const action = saving
    ? 'Creating…'
    : switching
      ? 'Switch branch'
      : query.trim()
        ? 'Create & switch'
        : 'New branch';
  const problem = error || failure || invalid;
  return (
    <ToolCard
      action={
        !tags &&
        canCreate && (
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
        )
      }
    >
      <section className={styles.body} aria-label="Project branches">
        <header>
          <h2>
            <span>
              <GitBranch size={20} aria-hidden="true" />
            </span>
            {!tags && !switching && (naming || selected?.kind === 'create')
              ? 'New branch'
              : 'Switch branch'}
          </h2>
          <button
            type="button"
            className={styles.sample}
            onClick={showSample}
            disabled={locked || !!blocked}
          >
            <BookOpen size={15} /> Sample data
          </button>
        </header>
        <div className={picker.search}>
          <Search size={16} aria-hidden="true" />
          <input
            ref={search}
            type="search"
            aria-label={label}
            placeholder={!tags && naming ? 'Type a new branch name' : label}
            value={value}
            disabled={locked}
            aria-invalid={!tags && !!invalid}
            aria-describedby={hintId}
            aria-controls={resultsId}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(event) => edit(event.target.value)}
            onKeyDown={handleKey}
          />
          {(value || (!tags && naming)) && (
            <button
              type="button"
              disabled={locked}
              aria-label={value ? 'Clear search' : 'Cancel new branch'}
              onClick={clear}
            >
              <X size={15} />
            </button>
          )}
        </div>
        <fieldset className={styles.modes} aria-label="Browse references">
          <button
            type="button"
            aria-pressed={!tags}
            onClick={() => setTags(false)}
            disabled={locked}
          >
            Branches{!loading && !error && !incomplete && <span>{branches.length}</span>}
          </button>
          <button type="button" aria-pressed={tags} onClick={() => setTags(true)} disabled={locked}>
            Tags
          </button>
          {tags ? (
            <small>
              <LockKeyhole size={13} />
              Read-only examples
            </small>
          ) : (
            <small className={styles.keys} aria-hidden="true">
              <kbd>↑</kbd>
              <kbd>↓</kbd> Browse <kbd>↵</kbd>
              {switching && !current ? 'Switch' : selected?.kind === 'create' ? 'Create' : 'Select'}
            </small>
          )}
        </fieldset>
        <div id={hintId} className={styles.hint}>
          {!tags && blocked && <output>{blocked}</output>}
          {!tags && (loading || (incomplete && !error)) && <output>Loading branches…</output>}
          {!tags && problem && (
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
          {!tags && !disabled && selected && (
            <span className="sr-only" aria-live="polite">
              {current
                ? 'Current branch'
                : selected.kind === 'create'
                  ? 'Create and switch to'
                  : 'Switch to'}{' '}
              {selected.name}
            </span>
          )}
          {!tags && !problem && !loading && !incomplete && !options.length && (
            <output>No matching branches.</output>
          )}
        </div>
        <ul
          ref={list}
          className={styles.list}
          id={resultsId}
          aria-label={tags ? 'Sample tags' : 'Branches'}
        >
          {tags ? (
            <SampleTagRows query={tagQuery} />
          ) : (
            options.map((item) => {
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
            })
          )}
        </ul>
      </section>
    </ToolCard>
  );
}
