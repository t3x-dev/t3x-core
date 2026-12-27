import type { GitHubChange, GitHubFileEdit } from '@t3x-dev/api-client';
import { ExternalLink } from 'lucide-react';
import { ChangeCard } from '@/components/changes/ChangeCard';
import {
  type GitHubBlock,
  type GitHubChangeStatus,
  useGitHubChange,
} from '@/hooks/projects/useGitHubChange';
import styles from './RichMessage.module.css';

const names: Record<GitHubChange['type'], { label: string; action: string; open: string }> = {
  issue: { label: 'GitHub issue', action: 'Create issue', open: 'Open issue' },
  comment: { label: 'GitHub comment', action: 'Post comment', open: 'Open comment' },
  pull_request: {
    label: 'GitHub pull request',
    action: 'Create pull request',
    open: 'Open pull request',
  },
};

const stateLabels: Record<GitHubChangeStatus['state'], string> = {
  ready: 'Not sent',
  running: 'Sending',
  done: 'Sent',
  failed: 'Not finished',
  unknown: 'Not confirmed',
};

function FileEdit({ edit }: { edit: GitHubFileEdit }) {
  return (
    <details className={styles.fileEdit}>
      <summary>
        <code>{edit.path}</code> {edit.type === 'create' ? 'New file' : 'Edited'}
      </summary>
      {edit.type === 'replace' && (
        <pre data-change="removed">
          <span className="sr-only">Removed: </span>
          {edit.find}
        </pre>
      )}
      <pre data-change="added">
        <span className="sr-only">Added: </span>
        {edit.type === 'create' ? edit.content : edit.replace}
      </pre>
    </details>
  );
}

export function GitHubCard({
  projectId,
  turnHash,
  block: { change },
  active,
}: {
  projectId: string;
  turnHash: string;
  block: GitHubBlock;
  /** Only the latest reply can send. Earlier cards show what happened. */
  active: boolean;
}) {
  const { status, sending, error, send, refresh } = useGitHubChange(projectId, turnHash);
  const { label, action, open } = names[change.type];
  const state = sending ? 'running' : status?.state;
  const problem = error ?? status?.message;
  const repository = `${change.owner}/${change.repo}`;
  return (
    <ChangeCard
      label={label}
      stage={state === 'done' ? 'draft' : active ? 'proposed' : 'earlier'}
      stageLabel={state ? `${label} · ${stateLabels[state]}` : label}
      title={change.type === 'comment' ? `Comment on #${change.number}` : change.title}
      notice={problem && <p role="alert">{problem}</p>}
      proof={
        change.type === 'pull_request'
          ? `${repository}, from ${change.head} into ${change.base}`
          : repository
      }
      action={
        status?.state === 'done' ? (
          status.url && (
            <a className={styles.primary} href={status.url} target="_blank" rel="noreferrer">
              {open}
              <ExternalLink aria-hidden="true" size={14} />
            </a>
          )
        ) : !status && error ? (
          <button type="button" className={styles.primary} onClick={refresh}>
            Check again
          </button>
        ) : (
          active &&
          state !== 'unknown' && (
            <button
              type="button"
              className={styles.primary}
              disabled={state !== 'ready' && state !== 'failed'}
              onClick={send}
            >
              {state === 'running' ? 'Sending…' : state === 'failed' ? 'Try again' : action}
            </button>
          )
        )
      }
    >
      {change.body && <p className={styles.description}>{change.body}</p>}
      {change.type === 'pull_request' && change.files.length > 0 && (
        <div className={styles.fileEdits}>
          {change.files.map((edit) => (
            <FileEdit key={edit.path} edit={edit} />
          ))}
        </div>
      )}
    </ChangeCard>
  );
}
