import type { PublicPullRequest } from '@t3x-dev/api-client';
import { GitBranch, GitMerge, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { type ReactNode, useMemo } from 'react';
import { ChangesCard } from '@/components/changes/ChangesCard';
import issueStyles from '@/components/issues/Issues.module.css';
import { NumberedWords } from '@/components/issues/NumberedWords';
import { ErrorMessage, LoadingSpinner } from '@/components/layout/ApiStatus';
import { Fact, Facts } from '@/components/page/Facts';
import { ItemList, ItemRow, PageTitle, StatusLabel } from '@/components/page/PageLayout';
import views from '@/components/reviews/ProjectReviewsPage.module.css';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { changePlaces } from '@/domain/format/valueText';
import { pullRequestChanges } from '@/domain/project/pullRequestChanges';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';
import { pullRequestsHref } from '@/domain/project/repoPath';
import {
  usePublicPullRequest,
  usePublicPullRequests,
} from '@/hooks/projects/usePublicPullRequests';
import { PullRequestChangeRows } from './PullRequestChangeRows';
import { PullRequestComments } from './PullRequestComments';
import overview from './PullRequestOverview.module.css';

interface Place {
  projectId: string;
  repositoryPath: string;
}

const STATUS: Partial<Record<PublicPullRequest['status'], ItemStatus>> = {
  merged: 'Done',
  closed: 'Done',
  draft: 'Draft',
  blocked: 'Blocked',
};
const statusOf = (status: PublicPullRequest['status']) => STATUS[status] ?? 'Needs decision';

const STATES = [
  { id: 'open', label: 'Open' },
  { id: 'done', label: 'Done' },
] as const;

/** The pull requests of a public project, in the same list as issues. */
export function PublicPullRequestList({ projectId, repositoryPath }: Place) {
  const pathname = usePathname();
  const search = useSearchParams();
  const state = search.get('state') === 'done' ? 'done' : 'open';
  const before = search.get('before') ?? undefined;
  const { data, error, refetch } = usePublicPullRequests(projectId, state, before);
  const href = (next: 'open' | 'done', older?: number) => {
    const query = new URLSearchParams();
    if (next === 'done') query.set('state', next);
    if (older) query.set('before', String(older));
    return query.size ? `${pathname}?${query}` : pathname;
  };
  if (error) return <ErrorMessage error={error} onRetry={refetch} />;
  return (
    <section aria-label="Pull requests" className={issueStyles.list}>
      <nav aria-label="Pull request states" className={views.states}>
        {STATES.map(({ id, label }) => (
          <Link key={id} href={href(id)} aria-current={state === id ? 'page' : undefined}>
            {label} {data ? <span>{data.counts[id]}</span> : null}
          </Link>
        ))}
      </nav>
      {!data ? (
        <output className={issueStyles.empty}>Loading pull requests…</output>
      ) : data.pull_requests.length ? (
        <ItemList
          label="Pull requests"
          columns={['Pull request', 'Branches', 'Who', 'Status', 'Time']}
          after={
            (before || data.next_before) && (
              <nav aria-label="Pull request pages" className={issueStyles.more}>
                {before ? <Link href={href(state)}>Newest</Link> : <span />}
                {data.next_before && <Link href={href(state, data.next_before)}>Older</Link>}
              </nav>
            )
          }
        >
          {data.pull_requests.map((row) => (
            <ItemRow
              key={row.number}
              name={row.title}
              reference={`#${row.number}`}
              value={`${row.source_branch} into ${row.target_branch}`}
              who={row.author}
              status={statusOf(row.status)}
              time={row.updated_at}
              href={pullRequestsHref(projectId, repositoryPath, row.number)}
            />
          ))}
        </ItemList>
      ) : (
        <p className={`${issueStyles.card} ${issueStyles.empty}`}>
          {state === 'open' ? 'No open pull requests.' : 'No finished pull requests yet.'}
        </p>
      )}
    </section>
  );
}

/** One pull request: what changes, and what people said about it. */
export function PublicPullRequestPage({
  projectId,
  repositoryPath,
  number,
  signedIn,
  closed,
}: Place & {
  number: string;
  signedIn: boolean;
  /** Shown instead of the form to someone who may only read. */
  closed: ReactNode;
}) {
  const { data, error, refetch, comment } = usePublicPullRequest(projectId, number, signedIn);
  const changes = useMemo(
    () =>
      data?.review
        ? pullRequestChanges(data.review as Pick<ApiPullRequestMergeReview, 'nodes' | 'changes'>)
        : [],
    [data]
  );
  if (!data)
    return error ? (
      <ErrorMessage error={error} onRetry={refetch} />
    ) : (
      <LoadingSpinner message="Opening the pull request…" />
    );
  const { schema_changes: schema } = data;
  const place = { projectId, repositoryPath };
  return (
    <>
      <Link href={`${repositoryPath}/reviews`} className={issueStyles.back}>
        Reviews
      </Link>
      <PageTitle title={data.title}>
        <span className={issueStyles.number}>#{data.number}</span>
        <StatusLabel status={statusOf(data.status)} />
      </PageTitle>
      <div className={overview.overview}>
        {data.description && (
          <p className={overview.description}>
            <NumberedWords text={data.description} repositoryPath={repositoryPath} />
          </p>
        )}
        <ChangesCard
          label="Changes in this pull request"
          title={
            !data.review
              ? 'These versions could not be compared'
              : changes.length
                ? changePlaces(changes)
                : schema
                  ? 'Schema'
                  : 'No content changes'
          }
        >
          {schema > 0 && (
            <p className={overview.schema}>
              {schema} schema {schema === 1 ? 'change' : 'changes'}
            </p>
          )}
          {changes.length > 0 && (
            <PullRequestChangeRows
              {...place}
              pullRequest={{
                status: data.status,
                sourceBranch: data.source_branch,
                targetBranch: data.target_branch,
              }}
              review={null}
              changes={changes}
            />
          )}
        </ChangesCard>
        <Facts label="Pull request">
          <Fact
            name="Branches"
            value={`${data.source_branch} into ${data.target_branch}`}
            icon={<GitBranch />}
            tone="branch"
          />
          <Fact name="Opened by" value={data.author} icon={<UserRound />} tone="sources" />
          <Fact
            name="Result"
            value={
              data.status === 'merged'
                ? `Merged into ${data.target_branch}`
                : data.status === 'closed'
                  ? 'Closed without a merge'
                  : 'Not merged yet'
            }
            icon={<GitMerge />}
            tone="checks"
          />
        </Facts>
        <PullRequestComments
          {...place}
          comments={data.comments}
          actions={data.can_comment ? { send: comment } : undefined}
        />
        {!data.can_comment && closed}
      </div>
    </>
  );
}
