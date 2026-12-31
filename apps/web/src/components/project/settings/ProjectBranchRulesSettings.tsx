'use client';

import { GitBranch, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { branchRules, useBranchRules } from '@/hooks/projects/useBranchRules';
import { type BranchToDelete, branchToDelete } from '@/hooks/projects/useDeleteBranch';
import { DeleteBranch } from '../DeleteBranch';
import { SettingsField, SettingsSection } from './SettingsSection';

const DEFAULT_BRANCH = 'main';

const RULE_OPTIONS = [
  { value: 'direct', label: 'Allow direct commits', rule: { require_pull_request: false } },
  {
    value: 'request',
    label: 'Require a pull request',
    rule: { require_pull_request: true, require_independent_review: false },
  },
  {
    value: 'review',
    label: 'Require a pull request and another reviewer',
    rule: { require_independent_review: true },
  },
] as const;

export function ProjectBranchRulesSettings({
  projectId,
  canChange = true,
  canDelete = canChange,
}: {
  projectId: string;
  /** Only an owner or admin changes a rule. Everybody else can read it. */
  canChange?: boolean;
  /** Everybody who can edit can tidy up a branch. */
  canDelete?: boolean;
}) {
  const { branches, error, loading, save, savingBranch, feedback, clearFeedback, reload } =
    useBranchRules(projectId);
  const [selectedName, setSelectedName] = useState<string | null>(null);

  const [deleted, setDeleted] = useState<BranchToDelete | null>(null);
  const shown = branches.filter((candidate) => candidate.name !== deleted?.name);
  const branch =
    shown.find((candidate) => candidate.name === selectedName) ??
    shown.find((candidate) => candidate.name === DEFAULT_BRANCH) ??
    shown[0] ??
    null;
  const commitRule = branch ? branchRules(branch).commit : null;
  // A custom policy has no place for the pull request rule.
  const custom = commitRule?.source === 'custom';
  const options = RULE_OPTIONS.filter(({ value }) => !custom || value !== 'request');

  return (
    <SettingsSection
      description="Choose how changes reach a branch. As soon as a second person can edit, main takes them through a pull request, and anyone who can edit may merge it."
      icon={GitBranch}
      id="branch-rules"
      title="Branches"
    >
      <div className="grid gap-4">
        {error ? (
          <p
            className="rounded-[var(--radius-control)] bg-[var(--status-danger)]/10 px-3 py-2 text-xs leading-5 text-[var(--status-danger)]"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            Loading branch rules…
          </div>
        ) : branch === null || commitRule === null ? (
          error ? null : (
            <p className="text-sm text-[var(--text-secondary)]">
              This repository has no branches yet.
            </p>
          )
        ) : (
          <>
            <SettingsField htmlFor="branch-rule-branch" label="Branch">
              <select
                className="w-full"
                disabled={savingBranch !== null}
                id="branch-rule-branch"
                onChange={(event) => {
                  clearFeedback();
                  setSelectedName(event.target.value);
                  if (deleted) {
                    setDeleted(null);
                    void reload();
                  }
                }}
                value={branch.name}
              >
                {shown.map((candidate) => (
                  <option key={candidate.name} value={candidate.name}>
                    {candidate.name}
                  </option>
                ))}
              </select>
            </SettingsField>
            <SettingsField htmlFor="branch-rule-mode" label="Commit rule">
              <p
                className="mb-2 break-words text-xs leading-5 text-[var(--text-secondary)]"
                id="branch-rule-timing"
              >
                {canChange ? (
                  <>
                    Changing this rule saves it immediately for <code>{branch.name}</code>.
                  </>
                ) : (
                  'An owner or admin can change this rule.'
                )}
                {custom && ' Custom policy. Only the reviewer requirement changes here.'}
              </p>
              <div className="flex items-center gap-2">
                <select
                  aria-describedby="branch-rule-timing"
                  className="w-full"
                  disabled={!canChange || savingBranch !== null}
                  id="branch-rule-mode"
                  onChange={({ target }) => {
                    const option = options.find(({ value }) => value === target.value);
                    if (option)
                      void save(branch.name, {
                        commit: custom
                          ? { require_independent_review: option.value === 'review' }
                          : option.rule,
                      });
                  }}
                  value={
                    commitRule.require_independent_review
                      ? 'review'
                      : commitRule.require_pull_request
                        ? 'request'
                        : 'direct'
                  }
                >
                  {options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {savingBranch === branch.name ? (
                  <Loader2
                    aria-hidden="true"
                    className="size-3.5 shrink-0 animate-spin text-[var(--text-tertiary)]"
                  />
                ) : null}
              </div>
              {feedback?.branch === branch.name &&
                (feedback.error ? (
                  <p role="alert" className="mt-2 text-xs text-[var(--status-error)]">
                    Could not save the rule for <code>{branch.name}</code>. {feedback.error}
                  </p>
                ) : (
                  <output className="mt-2 block text-xs text-[var(--status-success)]">
                    Commit rule saved for <code>{branch.name}</code>.
                  </output>
                ))}
            </SettingsField>
            {canDelete && branch.name !== DEFAULT_BRANCH && !deleted && (
              <DeleteBranch
                key={branch.name}
                projectId={projectId}
                branch={branchToDelete(branch)}
                deleted={false}
                askFirst
                onChange={() => setDeleted(branchToDelete(branch))}
              >
                Not needed any more?
              </DeleteBranch>
            )}
          </>
        )}
        {deleted && (
          <DeleteBranch
            key={`deleted:${deleted.name}`}
            projectId={projectId}
            branch={deleted}
            deleted
            onChange={() => {
              setSelectedName(deleted.name);
              setDeleted(null);
              void reload();
            }}
          >
            {null}
          </DeleteBranch>
        )}
      </div>
    </SettingsSection>
  );
}
