'use client';

import { Eye, Globe, Loader2, LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useProjectVisibility } from '@/hooks/projects/useProjectVisibility';
import type { ProjectPublicIssues, ProjectPublicReading, ProjectVisibility } from '@/types/api';
import { PUBLIC_MAIN_NOTE, PUBLIC_REPOSITORY_NOTE } from './repositoryVisibilityText';
import { SettingsSection } from './settings/SettingsSection';

const VISIBILITY_OPTIONS: Array<{
  description: string;
  icon: typeof LockKeyhole;
  label: string;
  value: ProjectVisibility;
}> = [
  {
    value: 'private',
    label: 'Private',
    description: 'Not published. Namespace and project permissions continue to apply.',
    icon: LockKeyhole,
  },
  {
    value: 'unlisted',
    label: 'Unlisted',
    description: 'Not listed publicly. Direct-link access still follows server policy.',
    icon: Eye,
  },
  {
    value: 'public',
    label: 'Public',
    description: 'Anyone can find and open this project.',
    icon: Globe,
  },
];

const READING_OPTIONS: Array<{ value: ProjectPublicReading; label: string; description: string }> =
  [
    { value: 'all', label: 'All branches', description: PUBLIC_REPOSITORY_NOTE },
    { value: 'values', label: 'Only main', description: PUBLIC_MAIN_NOTE },
  ];

/** One choice with the words that say what it means. */
function Choice<Value extends string>({
  id,
  label,
  options,
  value,
  disabled,
  onChoose,
}: {
  id: string;
  label: string;
  options: readonly { value: Value; label: string; description: string }[];
  value: Value;
  disabled: boolean;
  onChoose: (value: Value) => void;
}) {
  return (
    <label className="grid gap-2 text-sm font-semibold text-[var(--text-primary)]" htmlFor={id}>
      {label}
      <select
        aria-describedby={`${id}-scope`}
        disabled={disabled}
        id={id}
        onChange={(event) => onChoose(event.target.value as Value)}
        value={value}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span
        id={`${id}-scope`}
        className="text-xs font-normal leading-5 text-[var(--text-secondary)]"
      >
        {options.find((option) => option.value === value)?.description}
      </span>
    </label>
  );
}

const ISSUE_OPTIONS: Array<{ value: ProjectPublicIssues; label: string; description: string }> = [
  {
    value: 'everyone',
    label: 'Everyone',
    description:
      'Anyone can read the issues. People who sign in can raise and answer them, close their own, and comment on public pull requests.',
  },
  {
    value: 'members',
    label: 'Collaborators only',
    description:
      'Anyone can read the issues. Only people with access can write issues and comments.',
  },
  {
    value: 'off',
    label: 'Not public',
    description: 'Only people with access can read the issues, and write issues and comments.',
  },
];

function VisibilityForm({
  clearError,
  currentVisibility,
  error,
  save,
  saved,
  saving,
  publicReading,
  publicIssues,
}: {
  publicReading: ProjectPublicReading;
  publicIssues: ProjectPublicIssues;
  clearError: () => void;
  currentVisibility: ProjectVisibility;
  error: string | null;
  save: (
    visibility: ProjectVisibility,
    publicationConfirmed: boolean,
    reading: ProjectPublicReading,
    issues: ProjectPublicIssues
  ) => Promise<void>;
  saving: boolean;
  saved: 'saved' | 'current' | null;
}) {
  const [selectedVisibility, setSelectedVisibility] = useState(currentVisibility);
  const [publicationConfirmed, setPublicationConfirmed] = useState(false);

  const selected = VISIBILITY_OPTIONS.find((option) => option.value === selectedVisibility);
  const SelectedIcon = selected?.icon;
  // A project that was public before values could be shared keeps its values closed until now.
  const introductionOnly = currentVisibility === 'public' && publicReading === 'introduction';
  const shared = currentVisibility === 'public' && publicReading !== 'introduction';
  const [issues, setIssues] = useState<ProjectPublicIssues>(shared ? publicIssues : 'everyone');
  const [reading, setReading] = useState<ProjectPublicReading>(shared ? publicReading : 'all');
  const isPublic = selectedVisibility === 'public';
  const opensBranches = isPublic && reading === 'all' && publicReading !== 'all';
  const opensIssues = isPublic && issues !== 'off' && (!shared || publicIssues === 'off');
  const requiresPublicationConfirmation = isPublic && (!shared || opensIssues || opensBranches);
  const sameVisibility = selectedVisibility === currentVisibility;
  const unchanged =
    sameVisibility &&
    !requiresPublicationConfirmation &&
    (!isPublic || (issues === publicIssues && reading === publicReading));
  const opened = [
    ...(shared
      ? []
      : [`the values, Schema and history of ${opensBranches ? 'all branches' : 'main'}`]),
    ...(shared && opensBranches ? ['all other branches'] : []),
    ...(opensBranches ? ['the pull requests with their comments'] : []),
    ...(opensIssues ? ['all issues and answers, also the earlier ones'] : []),
  ];
  const changed = () => {
    setPublicationConfirmed(false);
    clearError();
  };

  return (
    <>
      <label
        className="grid gap-2 text-sm font-semibold text-[var(--text-primary)]"
        htmlFor="project-visibility"
      >
        Project visibility
        <select
          aria-describedby="visibility-scope"
          disabled={saving}
          id="project-visibility"
          onChange={(event) => {
            setSelectedVisibility(event.target.value as ProjectVisibility);
            setPublicationConfirmed(false);
            clearError();
          }}
          value={selectedVisibility}
        >
          {VISIBILITY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      {selected && SelectedIcon ? (
        <div className="flex gap-2">
          <SelectedIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-[var(--text-secondary)]"
          />
          <p id="visibility-scope" className="text-xs leading-5 text-[var(--text-secondary)]">
            {selected.description}
          </p>
        </div>
      ) : null}

      {sameVisibility && introductionOnly ? (
        <p className="text-xs font-medium leading-5 text-[var(--text-primary)]">
          Right now people see only the introduction.
        </p>
      ) : null}

      {isPublic ? (
        <>
          <Choice
            id="project-public-reading"
            label="What everyone can read"
            options={READING_OPTIONS}
            value={reading}
            disabled={saving}
            onChoose={(value) => {
              setReading(value);
              changed();
            }}
          />
          <Choice
            id="project-public-issues"
            label="Who can write issues and comments"
            options={ISSUE_OPTIONS}
            value={issues}
            disabled={saving}
            onChoose={(value) => {
              setIssues(value);
              changed();
            }}
          />
        </>
      ) : null}

      {requiresPublicationConfirmation ? (
        <label className="flex items-start gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/5 px-3 py-3 text-xs leading-5 text-[var(--text-secondary)]">
          <input
            disabled={saving}
            checked={publicationConfirmed}
            className="mt-1"
            onChange={(event) => setPublicationConfirmed(event.target.checked)}
            type="checkbox"
          />
          I understand that anyone can read {new Intl.ListFormat('en').format(opened)}.
        </label>
      ) : null}

      {error ? (
        <p
          className="rounded-[var(--radius-control)] bg-[var(--status-danger)]/10 px-3 py-2 text-xs leading-5 text-[var(--status-danger)]"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-1 flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          disabled={
            saving || unchanged || (requiresPublicationConfirmation && !publicationConfirmed)
          }
          onClick={() =>
            void save(selectedVisibility, publicationConfirmed || shared, reading, issues)
          }
          type="button"
        >
          {saving
            ? 'Saving…'
            : sameVisibility && introductionOnly
              ? 'Share values'
              : 'Save visibility'}
        </Button>
        {saved && unchanged ? (
          <output className="text-xs text-[var(--status-success)]">
            {saved === 'saved' ? 'Visibility saved as' : 'Visibility is already'} {selected?.label}.
          </output>
        ) : (
          !sameVisibility && (
            <span className="text-xs text-[var(--text-secondary)]">
              Currently{' '}
              {VISIBILITY_OPTIONS.find((option) => option.value === currentVisibility)?.label}
            </span>
          )
        )}
      </div>
    </>
  );
}

export function ProjectVisibilitySettings({ projectId }: { projectId: string }) {
  const {
    publicReading,
    publicIssues,
    clearError,
    currentVisibility,
    error,
    loading,
    reload,
    save,
    saved,
    saving,
  } = useProjectVisibility(projectId);

  return (
    <SettingsSection
      description="Choose who can see this project."
      icon={Eye}
      id="visibility"
      title="Visibility"
    >
      <div className="grid max-w-[560px] gap-2">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            Loading visibility…
          </div>
        ) : currentVisibility ? (
          <VisibilityForm
            publicReading={publicReading}
            publicIssues={publicIssues}
            clearError={clearError}
            currentVisibility={currentVisibility}
            error={error}
            key={`${currentVisibility}:${publicReading}:${publicIssues}`}
            save={save}
            saved={saved}
            saving={saving}
          />
        ) : error ? (
          <p
            className="rounded-[var(--radius-control)] bg-[var(--status-danger)]/10 px-3 py-2 text-xs leading-5 text-[var(--status-danger)]"
            role="alert"
          >
            {error}
            <Button
              className="ml-2"
              size="sm"
              variant="outline"
              type="button"
              onClick={() => void reload()}
            >
              Reload visibility
            </Button>
          </p>
        ) : null}
      </div>
    </SettingsSection>
  );
}
