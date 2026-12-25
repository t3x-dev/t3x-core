'use client';

import {
  Check,
  Copy,
  Fingerprint,
  GitBranch,
  GitCommitHorizontal,
  Layers,
  Pencil,
  RefreshCw,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { formatUserFacingError } from '@/domain/format/errors';
import { getProjectIdRepoPath } from '@/domain/project/repoPath';
import { projectDescription } from '@/hooks/projects/useProjectSettings';
import { useRepositoryName } from '@/hooks/projects/useRepositoryName';
import { useProjectWorkspaces } from '@/hooks/workspaces/useProjectWorkspaces';
import type { ProjectDetail } from '@/types/api';
import { RepositoryNameFeedback } from '../RepositoryNameFeedback';
import styles from './ProjectGeneralSettings.module.css';
import { SettingsField } from './SettingsSection';

const DESCRIPTION_LIMIT = 280;

function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <div className={styles.copyField}>
      <code className="min-w-0 flex-1 font-mono text-xs text-[var(--text-primary)]">{value}</code>
      <Button
        aria-label={`Copy ${label}`}
        className="size-7"
        onClick={async () => {
          setFailed(false);
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          } catch {
            setCopied(false);
            setFailed(true);
          }
        }}
        size="icon-sm"
        type="button"
        variant="canvas-ghost"
      >
        {copied ? (
          <Check className="size-3.5 text-[var(--status-success)]" />
        ) : (
          <Copy className="size-3.5" />
        )}
      </Button>
      {failed && (
        <span role="alert" className="text-xs text-[var(--status-error)]">
          Could not copy {label}.
        </span>
      )}
    </div>
  );
}

function RepositoryStats({ project }: { project: ProjectDetail }) {
  // Project drafts_count measures agent drafts. Count the active workspaces visible in this session.
  const { workspaces, loading, error, refresh } = useProjectWorkspaces(project.project_id);
  const commits = project.commits_count ?? project.stats?.commits_count;
  const branches = project.branches_count;
  const drafts =
    loading || error
      ? undefined
      : workspaces.filter(
          (item) => item.projectId === project.project_id && item.status !== 'committed'
        ).length;
  const stats = [
    {
      icon: GitCommitHorizontal,
      label: commits === 1 ? 'Commit' : 'Commits',
      value: commits ?? '—',
    },
    { icon: GitBranch, label: branches === 1 ? 'Branch' : 'Branches', value: branches ?? '—' },
    {
      icon: Pencil,
      scope: 'Uncommitted Workspace drafts visible to you across all branches',
      label: drafts === 1 ? 'Workspace draft' : 'Workspace drafts',
      value: loading ? (
        <output aria-label="Loading Workspace draft count">…</output>
      ) : error ? (
        <button
          type="button"
          className={styles.retry}
          aria-label="Retry Workspace draft count"
          title="Draft count unavailable. Retry"
          onClick={() => void refresh()}
        >
          — <RefreshCw size={13} aria-hidden="true" />
        </button>
      ) : (
        drafts
      ),
    },
  ];
  return (
    <dl className={styles.stats}>
      {stats.map(({ icon: Icon, label, value, scope }) => (
        <div key={label} data-kind={label}>
          <span className={styles.statIcon}>
            <Icon aria-hidden="true" size={16} />
          </span>
          <dd>{value}</dd>
          <dt title={scope}>{label}</dt>
        </div>
      ))}
    </dl>
  );
}

export function ProjectGeneralSettings({
  onSave,
  project,
  saved = false,
  hasStats = true,
  onLoadStats,
  statsLoading = false,
  statsError,
}: {
  onSave: (input: { description: string; name: string }) => Promise<void>;
  project: ProjectDetail;
  saved?: boolean;
  hasStats?: boolean;
  onLoadStats?: () => void;
  statsLoading?: boolean;
  statsError?: string | null;
}) {
  const canEdit = project.can_edit === true;
  const savedDescription = projectDescription(project);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(savedDescription);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameEdited = name !== project.name;
  const nameCheck = useRepositoryName(
    nameEdited ? project.namespace : undefined,
    name,
    project.project_id
  );
  const trimmedName = nameCheck.result?.name ?? name.trim();
  const trimmedDescription = description.trim();
  const dirty = nameEdited || trimmedDescription !== savedDescription;
  const slugChanges = trimmedName !== project.name;
  const stableLink =
    typeof window === 'undefined'
      ? getProjectIdRepoPath(project.project_id)
      : `${window.location.origin}${getProjectIdRepoPath(project.project_id)}`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || !dirty || saving) return;
    if (nameEdited && !nameCheck.canSubmit) {
      setError(
        nameCheck.result?.message ?? nameCheck.error ?? 'Wait for the name check to finish.'
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        description: trimmedDescription,
        name: nameEdited ? trimmedName : project.name,
      });
      // A rename can navigate away before the inline confirmation is read.
      if (slugChanges) toast.success('Repository renamed');
    } catch (cause) {
      setError(formatUserFacingError(cause, 'Failed to save repository details.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className={styles.general}
      id="general"
      aria-labelledby="general-heading"
      tabIndex={-1}
    >
      <div className={styles.editorCard}>
        <h2 id="general-heading">General</h2>
        <form className={styles.details} onSubmit={handleSubmit}>
          <SettingsField
            hint="Shown in the header and in links."
            htmlFor="settings-repo-name"
            label="Repository name"
          >
            <Input
              aria-invalid={error && !trimmedName ? 'true' : undefined}
              disabled={saving}
              readOnly={!canEdit}
              id="settings-repo-name"
              maxLength={4096}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
              value={name}
            />
            {nameEdited ? <RepositoryNameFeedback check={nameCheck} /> : null}
            {slugChanges && (
              <p className="mt-1.5 text-xs text-[var(--status-warning)]">
                Previous repository addresses will remain reserved and redirect to this repository.
              </p>
            )}
          </SettingsField>

          <SettingsField
            hint="A short summary for people visiting the project."
            htmlFor="settings-repo-description"
            label="Description"
          >
            <div className={styles.descriptionField}>
              <Textarea
                className="min-h-[76px] resize-y"
                disabled={saving}
                readOnly={!canEdit}
                id="settings-repo-description"
                maxLength={DESCRIPTION_LIMIT}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setError(null);
                }}
                placeholder="Add a description"
                value={description}
              />
              <p className="text-right text-xs tabular-nums text-[var(--text-secondary)]">
                {description.length} / {DESCRIPTION_LIMIT}
              </p>
            </div>
          </SettingsField>

          {error ? (
            <p
              className="rounded-lg bg-[var(--status-error)]/10 px-3 py-2 text-xs text-[var(--status-error)]"
              role="alert"
            >
              {error}
            </p>
          ) : null}

          <div className={styles.actions}>
            {dirty ? (
              <span className={styles.unsaved}>You have unsaved changes</span>
            ) : (
              saved &&
              !saving &&
              !error && (
                <output className="order-1 text-xs text-[var(--status-success)]">
                  Repository details saved.
                </output>
              )
            )}
            <Button
              size="sm"
              disabled={!canEdit || !dirty || saving}
              onClick={() => {
                setName(project.name);
                setDescription(savedDescription);
                setError(null);
              }}
              type="button"
              variant="outline"
            >
              Discard
            </Button>
            <Button
              size="sm"
              disabled={!canEdit || !dirty || saving || (nameEdited && !nameCheck.canSubmit)}
              type="submit"
            >
              {saving ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        </form>
      </div>

      <section className={styles.identifiers} aria-labelledby="repository-identifiers">
        <h3 id="repository-identifiers">
          <Fingerprint aria-hidden="true" size={18} /> Identifiers
        </h3>
        <SettingsField hint="Stable and read-only." label="Project ID">
          <CopyValue label="project ID" value={project.project_id} />
        </SettingsField>
        <SettingsField hint="Keeps working if the project is renamed." label="Stable link">
          <CopyValue label="stable link" value={stableLink} />
        </SettingsField>
      </section>
      <section className={styles.contents} aria-labelledby="repository-contents">
        <h3 id="repository-contents">
          <Layers aria-hidden="true" size={18} /> Contents
        </h3>
        {hasStats ? (
          <RepositoryStats project={project} />
        ) : (
          <>
            {statsError ? <p role="alert">{statsError}</p> : null}
            <Button disabled={statsLoading} onClick={onLoadStats} type="button" variant="outline">
              {statsLoading
                ? 'Loading repository counts…'
                : statsError
                  ? 'Retry repository counts'
                  : 'Load repository counts'}
            </Button>
          </>
        )}
      </section>
    </section>
  );
}
