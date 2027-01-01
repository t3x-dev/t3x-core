'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { StoryBy } from '@/components/changes/ValueStory';
import { ErrorMessage, LoadingSpinner, readFailure } from '@/components/layout/ApiStatus';
import { ItemList, ItemRow, PageTitle, StatusLabel } from '@/components/page/PageLayout';
import page from '@/components/project/ProjectCommunityTab.module.css';
import { StateValueStory } from '@/components/project/StateValueStory';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { valueText } from '@/domain/format/valueText';
import {
  issueStatus,
  type ProjectIssueDetail,
  placeHref,
  placeName,
} from '@/domain/project/issues';
import { pullRequestsHref } from '@/domain/project/repoPath';
import { stateAddress } from '@/domain/project/stateNodeHistory';
import { useIssueViewer } from '@/hooks/projects/useIssueViewer';
import {
  readIssueCommit,
  useIssueCommit,
  useIssueEvent,
  useIssueNames,
  useProjectNumber,
} from '@/hooks/projects/useProjectIssues';
import styles from './Issues.module.css';
import { NumberedWords } from './NumberedWords';

interface Place {
  projectId: string;
  repositoryPath: string;
}

/** The value the issue is about, as it is today, with the same story as in State. */
function About({ issue, projectId, repositoryPath }: Place & { issue: ProjectIssueDetail }) {
  const { about, now } = issue;
  const team = useIssueViewer() === 'team';
  const { data: head } = useIssueCommit(projectId, now?.path ? now.commit : undefined);
  if (!about) return null;
  const then = about.value === undefined ? undefined : valueText(about.value);
  const today = now?.value === undefined ? undefined : valueText(now.value);
  return (
    <section aria-label="About" className={styles.card}>
      <h2>
        {now?.path ? (
          <Link href={team ? placeHref(repositoryPath, now.path, about.branch) : repositoryPath}>
            {placeName(now.path)}
          </Link>
        ) : (
          placeName(about.path)
        )}
        {about.branch !== 'main' && ` on ${about.branch}`}
      </h2>
      {now?.path ? (
        today !== undefined && (
          <p className={styles.value}>
            <strong>{today}</strong>
            {then !== undefined && then !== today && (
              <span className={styles.quiet}> It was {then} when this was raised.</span>
            )}
          </p>
        )
      ) : (
        <p className={styles.value}>
          <span className={styles.quiet}>
            {now ? `This is no longer on ${about.branch}.` : `The branch ${about.branch} is gone.`}
            {then !== undefined && ` It was ${then} when this was raised.`}
          </span>
        </p>
      )}
      {head && now?.path && (
        <StateValueStory
          flush
          head={head}
          path={stateAddress(now.path)}
          repositoryPath={repositoryPath}
          readParent={readIssueCommit}
        />
      )}
    </section>
  );
}

const REQUEST_STATUS = { merged: 'Done', draft: 'Draft', blocked: 'Blocked' } as const;

function Fixes({ issue, projectId, repositoryPath }: Place & { issue: ProjectIssueDetail }) {
  const shown = issue.fixed_by.filter(({ status }) => status !== 'closed');
  if (!shown.length) return null;
  return (
    <ItemList label="Pull requests that fix this">
      {shown.map(({ number, title, status }) => (
        <ItemRow
          key={number}
          name={`Pull request #${number}`}
          value={title}
          status={REQUEST_STATUS[status as keyof typeof REQUEST_STATUS] ?? 'Needs decision'}
          href={pullRequestsHref(projectId, repositoryPath, number, 'overview')}
        />
      ))}
    </ItemList>
  );
}

function Reply({
  issue,
  projectId,
  onSaved,
}: {
  issue: ProjectIssueDetail;
  projectId: string;
  onSaved: () => void;
}) {
  const [body, setBody] = useState('');
  const { send, sending, error } = useIssueEvent(projectId, issue.number);
  const team = useIssueViewer() === 'team';
  const open = issue.status === 'open';
  const empty = !body.trim();
  const save = async (kind: 'answer' | 'closed' | 'reopened') => {
    if (await send({ kind, body })) {
      setBody('');
      onSaved();
    }
  };
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (!empty && !sending) void save('answer');
      }}
    >
      <label>
        Your answer
        <Textarea
          maxLength={10_000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className={styles.error}>
          This was not saved. {readFailure(error)}
        </p>
      )}
      <div className={styles.buttons}>
        <Button type="submit" disabled={empty || sending}>
          Answer
        </Button>
        {!issue.can_change_status ? null : open ? (
          <Button
            type="button"
            variant="outline"
            disabled={empty || sending}
            title={empty ? 'Write the reason first' : undefined}
            onClick={() => save('closed')}
          >
            Close with this reason
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={sending}
            onClick={() => save('reopened')}
          >
            Reopen
          </Button>
        )}
      </div>
      {open && team && (
        <p className={`${styles.about} ${styles.quiet}`}>
          Write “Fixes #{issue.number}” in a pull request into main, and its merge closes this
          issue.
        </p>
      )}
    </form>
  );
}

const DID = { answer: undefined, closed: 'closed this', reopened: 'reopened this' } as const;

export function IssuePage({
  projectId,
  repositoryPath,
  number,
  closed,
}: Place & {
  number: string;
  /** Shown instead of the form to someone who may only read. */
  closed?: ReactNode;
}) {
  const router = useRouter();
  const { data, error, refetch } = useProjectNumber(projectId, number);
  const issue = data && 'issue' in data ? data.issue : undefined;
  const pullRequest = data && 'pullRequest' in data ? data.pullRequest : undefined;
  const label = useIssueNames(
    issue ? [issue.author_id, ...issue.events.map(({ actor_id }) => actor_id)] : [],
    projectId
  );
  useEffect(() => {
    if (pullRequest)
      router.replace(pullRequestsHref(projectId, repositoryPath, pullRequest, 'overview'));
  }, [projectId, pullRequest, repositoryPath, router]);
  if (!issue)
    return error ? (
      <ErrorMessage error={error} onRetry={refetch} />
    ) : (
      <LoadingSpinner message="Opening the issue…" />
    );
  const place = { projectId, repositoryPath };
  return (
    <div className={page.page}>
      <Link href={`${repositoryPath}/community`} className={styles.back}>
        Community
      </Link>
      <PageTitle title={issue.title}>
        <span className={styles.number}>#{issue.number}</span>
        <StatusLabel status={issueStatus(issue.status)} />
      </PageTitle>
      <div className={styles.parts}>
        <About issue={issue} {...place} />
        <Fixes issue={issue} {...place} />
        <section aria-label="Answers" className={styles.card}>
          <ol className={styles.talk}>
            <li>
              <StoryBy
                who={label(issue.author_id)}
                id={issue.author_id}
                projectId={place.projectId}
                how="raised this"
                at={issue.created_at}
                title={issue.author_id}
              />
              {issue.body && (
                <p className={styles.words}>
                  <NumberedWords text={issue.body} repositoryPath={repositoryPath} />
                </p>
              )}
            </li>
            {issue.events.map((event) => (
              <li key={event.id}>
                <StoryBy
                  who={label(event.actor_id)}
                  id={event.actor_id}
                  projectId={place.projectId}
                  how={
                    event.pull_request_number
                      ? 'merged the pull request that fixes this'
                      : DID[event.kind]
                  }
                  at={event.created_at}
                  title={event.actor_id}
                />
                {(event.body || event.pull_request_number) && (
                  <p className={styles.words}>
                    <NumberedWords
                      text={event.body || `Fixed in #${event.pull_request_number}`}
                      repositoryPath={repositoryPath}
                    />
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>
        {issue.can_answer ? (
          <Reply key={issue.number} issue={issue} projectId={projectId} onSaved={refetch} />
        ) : (
          closed
        )}
      </div>
    </div>
  );
}
