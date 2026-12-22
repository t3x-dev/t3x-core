'use client';

import { ArrowUpRight, Eye, Globe2, Loader2, LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useProjectVisibility } from '@/hooks/projects/useProjectVisibility';
import type { ProjectVisibility } from '@/types/api';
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
    description:
      'Anyone can see the introduction, README, tags and published works. Access to State, branches, history and Workspace still requires permission.',
    icon: Globe2,
  },
];

function VisibilityForm({
  clearError,
  currentVisibility,
  error,
  save,
  saved,
  saving,
  projectId,
}: {
  projectId: string;
  clearError: () => void;
  currentVisibility: ProjectVisibility;
  error: string | null;
  save: (visibility: ProjectVisibility, publicationConfirmed: boolean) => Promise<void>;
  saving: boolean;
  saved: 'saved' | 'current' | null;
}) {
  const [selectedVisibility, setSelectedVisibility] = useState(currentVisibility);
  const [publicationConfirmed, setPublicationConfirmed] = useState(false);

  const selected = VISIBILITY_OPTIONS.find((option) => option.value === selectedVisibility);
  const SelectedIcon = selected?.icon;
  const requiresPublicationConfirmation =
    selectedVisibility === 'public' && currentVisibility !== 'public';
  const unchanged = selectedVisibility === currentVisibility;

  return (
    <>
      <label
        className="grid gap-1.5 text-sm font-semibold text-[var(--text-primary)]"
        htmlFor="project-visibility"
      >
        Project visibility
        <select
          aria-describedby="visibility-scope"
          className="h-9 rounded-[var(--radius-control)] border border-[var(--stroke-default)] bg-[var(--surface-card)] px-3 text-sm font-medium text-[var(--text-primary)] outline-none focus:border-[var(--stroke-strong)] focus:ring-2 focus:ring-[var(--ring)]/30"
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

      {requiresPublicationConfirmation ? (
        <label className="flex items-start gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/5 px-3 py-3 text-xs leading-5 text-[var(--text-secondary)]">
          <input
            disabled={saving}
            checked={publicationConfirmed}
            className="mt-1"
            onChange={(event) => setPublicationConfirmed(event.target.checked)}
            type="checkbox"
          />
          I understand this publishes the project and records immutable visibility evidence.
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
          onClick={() => void save(selectedVisibility, publicationConfirmed)}
          type="button"
        >
          {saving ? 'Saving…' : 'Save visibility'}
        </Button>
        {currentVisibility === 'public' ? (
          <Link
            className="inline-flex items-center gap-1 text-sm font-medium text-[var(--accent-commit)] hover:underline"
            href={`/explore/browse?project=${encodeURIComponent(projectId)}`}
          >
            Open public introduction <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        ) : null}
        {saved && unchanged ? (
          <output className="text-xs text-[var(--status-success)]">
            {saved === 'saved' ? 'Visibility saved as' : 'Visibility is already'} {selected?.label}.
          </output>
        ) : (
          !unchanged && (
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
  const { clearError, currentVisibility, error, loading, reload, save, saved, saving } =
    useProjectVisibility(projectId);

  return (
    <SettingsSection
      description="Choose the repository privacy boundary. Public discovery and managed-AI grants are separate policies."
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
            projectId={projectId}
            clearError={clearError}
            currentVisibility={currentVisibility}
            error={error}
            key={currentVisibility}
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
