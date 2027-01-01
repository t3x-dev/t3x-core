import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { GitPullRequest } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  pullRequestsHref,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import { branchNameFor } from '@/domain/workspaces/reviewTitle';
import { useDraftPullRequest } from '@/hooks/workspaces/useDraftPullRequest';
import { useCommitOnce, useSaveDraft } from '@/hooks/workspaces/useSaveDraft';
import styles from './DraftBrief.module.css';
import ui from './RichMessage.module.css';

const base = 'main';

/** The end of a draft: commit it here, or open a pull request with it. One press for each. */
export function DraftCommit({
  projectId,
  workspaceId,
  view,
  suggestedTitle,
  pullRequestOnly = false,
  needsPullRequest = false,
  blocked,
  onReview,
  onMoved,
  onSaved,
}: {
  projectId: string;
  workspaceId: string;
  view: WorkspaceAuthoringView;
  suggestedTitle: string;
  /** The person asked for a pull request, so that is the only button. */
  pullRequestOnly?: boolean;
  /** This branch takes changes only through a pull request. */
  needsPullRequest?: boolean;
  /** The draft cannot be committed right now. */
  blocked: boolean;
  onReview?: () => void;
  /** The changes left this draft. The pull request may still need another press. */
  onMoved: () => void;
  onSaved: (commit: string) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const branch = view.basis.refName;
  const branchField = useId();
  const [title, setTitle] = useState('');
  const [name, setName] = useState<string>();
  const { save, saving, problem, commit } = useSaveDraft({ projectId, workspaceId, onSaved });
  const request = useDraftPullRequest({
    projectId,
    workspaceId,
    into: base,
    onMoved,
    onOpened: (number) => router.push(pullRequestsHref(projectId, pathname, number)),
  });
  // An empty main has nothing that a pull request could be compared with.
  const first = branch === base && view.basis.refHead === null;
  const onlyRequest = !first && (needsPullRequest || pullRequestOnly || !!problem?.pullRequest);
  const heading = title.trim() || suggestedTitle;
  const busy = saving || request.busy;
  const asking = name !== undefined;
  const newBranch = (asking ? name : '').trim();
  const pullRequest = () =>
    void request.start({ view, title: heading, branch: branch === base ? newBranch : undefined });
  const place = request.moved;
  async function ask() {
    const wanted = branchNameFor(heading);
    const taken = await request.branches().catch(() => [] as string[]);
    let free = wanted;
    for (let next = 2; taken.includes(free); next += 1) free = `${wanted}-${next}`;
    setName(free);
  }
  const openRequest = () => (branch === base ? void ask() : pullRequest());
  return (
    <form
      aria-label="Commit this draft"
      className={styles.commit}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || (blocked && !place)) return;
        if (asking || place) {
          if (newBranch || place) pullRequest();
        } else if (onlyRequest) openRequest();
        else void save(view, heading);
      }}
    >
      {place ? (
        <p>
          Your changes are on the new branch{' '}
          <Link
            className={ui.link}
            href={workspaceShellLocation(
              getCanonicalRepositoryPath(pathname) ?? getProjectIdRepoPath(projectId),
              place
            )}
          >
            {place}
          </Link>
          .
        </p>
      ) : (
        <Input
          aria-label="Title of this commit"
          autoComplete="off"
          disabled={busy}
          maxLength={120}
          placeholder={suggestedTitle}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      )}
      {asking && !place && (
        <label className={styles.branch} htmlFor={branchField}>
          New branch
          <Input
            id={branchField}
            autoFocus
            autoComplete="off"
            disabled={busy}
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      )}
      {onlyRequest && !pullRequestOnly && !asking && !place && (
        <p>{branch} takes changes through a pull request.</p>
      )}
      {problem && !problem.pullRequest && !saving && (
        <p role="alert">
          {problem.message.replace(/\.?$/, '.')}{' '}
          {problem.retry ? (
            <button type="button" className={ui.link} onClick={problem.retry}>
              Check again
            </button>
          ) : (
            problem.review &&
            onReview && (
              <button type="button" className={ui.link} onClick={onReview}>
                See why
              </button>
            )
          )}
        </p>
      )}
      {request.error && !request.busy && <p role="alert">{request.error}</p>}
      <div className={styles.commitActions}>
        {asking || place ? (
          <>
            {!place && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => setName(undefined)}
              >
                Back
              </Button>
            )}
            <Button key="open" type="submit" disabled={busy || (!place && (blocked || !newBranch))}>
              {request.busy ? 'Opening…' : 'Open pull request'}
            </Button>
          </>
        ) : (
          <>
            {onReview && (
              <Button
                type="button"
                variant="ghost"
                className={styles.review}
                disabled={busy || blocked}
                onClick={onReview}
              >
                Review
              </Button>
            )}
            {!first && (
              <Button
                key="ask"
                type="button"
                variant={onlyRequest ? undefined : 'outline'}
                disabled={busy || blocked}
                onClick={openRequest}
              >
                <GitPullRequest size={16} aria-hidden="true" />
                {request.busy ? 'Opening…' : 'Pull request'}
              </Button>
            )}
            {!onlyRequest && (
              <Button type="submit" disabled={busy || blocked}>
                {saving ? 'Committing…' : `Commit to ${branch}`}
              </Button>
            )}
          </>
        )}
      </div>
      {commit && <Commit key={commit.snapshotId} {...commit} />}
      {request.commit && <Commit key={request.commit.snapshotId} {...request.commit} />}
    </form>
  );
}

function Commit(props: Parameters<typeof useCommitOnce>[0]) {
  useCommitOnce(props);
  return null;
}
