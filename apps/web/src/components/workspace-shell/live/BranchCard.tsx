import { ArrowUpRight, BookOpen, Check, GitBranch, GitBranchPlus, Search } from 'lucide-react';
import { useContext, useId, useLayoutEffect, useRef, useState } from 'react';
import { formatUserFacingError } from '@/domain/format/errors';
import { getBranchNameError, normalizeBranchName } from '@/domain/project/branchName';
import type { UseBranchesResult } from '@/hooks/shared/useBranches';
import { CardDecision, preventRepeatedActivation } from '../CardDecision';
import type { Tool } from '../shell';
import { CardCloseAction, ToolCard } from '../ToolCard';
import picker from '../ToolPicker.module.css';
import styles from './BranchCard.module.css';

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
    entries: [{ section: 'settings', keywords: 'branch switch new create sample example' }],
    closePrompt: (dirty) =>
      dirty
        ? {
            description: 'The new branch name has not been used.',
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
  const { projectId, projectName, branch, inventory, canEdit, blocked, change, showSample } =
    controls;
  const { branches, loading, error } = inventory;
  const closing = !!useContext(CardCloseAction);
  const [query, setQuery] = useState('');
  const [input, setInput] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [saving, setSaving] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const errorId = useId();
  const creating = input !== undefined;
  const name = normalizeBranchName(input ?? '');
  const invalid = getBranchNameError(name, branches);
  const available = branches.includes(branch);
  const matching = branches.filter((item) =>
    item.toLowerCase().includes(query.trim().toLowerCase())
  );
  const disabled = !!blocked || saving || !!error || loading;
  const canCreate = canEdit && available;
  const locked = closing || disabled || !canCreate || !name || !!invalid;
  const pending = useRef(false);
  const latest = useRef<BranchControls | null>(controls);
  useLayoutEffect(() => {
    latest.current = controls;
    return () => {
      latest.current = null;
    };
  }, [controls]);
  useLayoutEffect(() => {
    if (creating) nameInput.current?.focus();
  }, [creating]);

  function edit(value?: string) {
    if (pending.current) return;
    setInput(value);
    setFailure(undefined);
    onDirtyChange(!!value?.trim());
  }

  function back() {
    if (pending.current) return;
    edit();
    requestAnimationFrame(() => start.current?.focus());
  }

  async function create() {
    if (locked || pending.current) return;
    pending.current = true;
    setSaving(true);
    setFailure(undefined);
    try {
      const created = await inventory.create(name, branch);
      if (created.name !== name || (created.project_id && created.project_id !== projectId))
        throw new Error('Could not verify the new branch. Refresh the branch list.');
      const current = latest.current;
      if (!current || current.projectId !== projectId || current.branch !== branch) return;
      onDirtyChange(false);
      setInput(undefined);
      setQuery('');
      if (current.canEdit && !current.blocked) current.change(name);
    } catch (cause) {
      setFailure(formatUserFacingError(cause, 'Could not create this branch.'));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <ToolCard
      action={
        creating ? (
          <CardDecision
            title={`From ${branch}`}
            description="Draft changes stay on the current branch."
            back={{ label: 'Cancel', run: back, disabled: saving }}
            confirm={{
              label: saving ? 'Creating…' : 'Create and switch',
              disabled: locked,
              run: () => void create(),
            }}
            focusBack={false}
          />
        ) : (
          <div className={styles.footer}>
            <button
              className={styles.sample}
              type="button"
              onClick={showSample}
              disabled={!!blocked}
            >
              <BookOpen size={16} /> Sample data
            </button>
            {canCreate && (
              <button
                className={styles.primary}
                type="button"
                ref={start}
                disabled={disabled}
                onKeyDown={preventRepeatedActivation}
                onClick={() => edit(normalizeBranchName(query))}
              >
                <GitBranchPlus size={16} /> New branch
              </button>
            )}
          </div>
        )
      }
    >
      <section className={styles.body} aria-label="Project branches">
        <header>
          <h2>
            <GitBranch size={21} data-tone="teal" />
            {creating ? 'New branch' : 'Branches'}
          </h2>
          <p>{projectName}</p>
        </header>
        {blocked && <output>{blocked}</output>}
        {error && (
          <p role="alert">
            {error}{' '}
            <button
              className={styles.retry}
              type="button"
              disabled={loading}
              onClick={() => void inventory.refresh()}
            >
              Retry
            </button>
          </p>
        )}
        {creating ? (
          <div className={styles.editor}>
            <label>
              Branch name
              <input
                ref={nameInput}
                value={input}
                placeholder="feature/offline-reading"
                disabled={closing || saving || !canCreate}
                aria-invalid={!!invalid}
                aria-describedby={errorId}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => edit(event.target.value)}
                onKeyDown={(event) => {
                  if (closing || event.nativeEvent.isComposing || event.repeat) return;
                  if (event.key === 'Escape') back();
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void create();
                  }
                }}
              />
            </label>
            <div id={errorId}>
              {invalid || failure ? (
                <p role="alert">{invalid ?? failure}</p>
              ) : (
                name &&
                input !== name && (
                  <p>
                    Branch name will be <strong>{name}</strong>.
                  </p>
                )
              )}
            </div>
          </div>
        ) : (
          <>
            <label className={picker.search}>
              <Search size={16} />
              <input
                type="search"
                aria-label="Find a branch"
                value={query}
                placeholder="Find a branch"
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            {loading && <output>Loading branches…</output>}
            {!loading && !error && !matching.length && <p>No matching branches.</p>}
            <ul className={styles.list}>
              {matching.map((item) => {
                const current = item === branch;
                return (
                  <li key={item}>
                    <button
                      type="button"
                      aria-label={item}
                      aria-current={current || undefined}
                      disabled={disabled || current}
                      onClick={() => change(item)}
                    >
                      <GitBranch size={16} />
                      <span>{item}</span>
                      {current ? (
                        <small>
                          <Check size={15} />
                          Current
                        </small>
                      ) : (
                        <ArrowUpRight size={15} />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
    </ToolCard>
  );
}
