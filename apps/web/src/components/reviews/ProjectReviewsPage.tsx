'use client';

import { ArrowRight, ClipboardCheck, GitPullRequest, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import page from '@/components/checks/ProjectChecksPage.module.css';
import { StartRow } from '@/components/project/RepositoryStart';
import { Button } from '@/components/ui/button';
import { delegatedActorLabel } from '@/domain/composePresentation';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import {
  type ProjectReview,
  type ProjectReviewState,
  projectReviewHref,
  REVIEW_STATUS,
  reviewReference,
  reviewRoute,
  reviewTitle,
} from '@/domain/project/reviews';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { useProjectReviews } from '@/hooks/projects/useProjectReviews';
import { useNavigationReadyTiming } from '@/hooks/shared/useNavigationReadyTiming';
import styles from './ProjectReviewsPage.module.css';
import { ReviewSections } from './ReviewSections';

const STATES: { id: ProjectReviewState; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'done', label: 'Done' },
];

export function ProjectReviewsPage({ projectId }: { projectId: string }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const repositoryPath = getCanonicalRepositoryPath(pathname);
  const state: ProjectReviewState = search.get('state') === 'done' ? 'done' : 'open';
  const cursor = search.get('cursor') ?? undefined;
  const { data, error, isLoading, refetch } = useProjectReviews(projectId, state, cursor);
  useNavigationReadyTiming('reviews', Boolean(data && !error));
  const reviews = error ? [] : (data?.reviews ?? []);
  const label = useActorLabel(
    reviews.flatMap((review) => [review.actor_id ?? undefined, review.delegator_id ?? undefined]),
    projectId
  );
  function href(next: ProjectReviewState, before?: string) {
    const params = new URLSearchParams();
    if (next === 'done') params.set('state', next);
    if (before) params.set('cursor', before);
    return `${pathname}${params.size ? `?${params}` : ''}`;
  }
  return (
    <div className={`${page.page} ${styles.page}`}>
      <header className={`${page.header} ${page.listHeader}`}>
        <div>
          <h1>Reviews</h1>
          <ReviewSections repositoryPath={repositoryPath} />
        </div>
        <div className={page.headerActions}>
          <Button variant="outline" size="sm" disabled={isLoading} onClick={() => refetch()}>
            <RefreshCw size={14} /> Refresh
          </Button>
        </div>
      </header>
      <nav aria-label="Review states" className={styles.states}>
        {STATES.map(({ id, label: name }) => (
          <Link key={id} href={href(id)} aria-current={state === id ? 'page' : undefined}>
            {name} {data && !error ? <span>{data.counts[id]}</span> : null}
          </Link>
        ))}
      </nav>
      {error ? (
        <div role="alert" className={page.empty}>
          <h2>Reviews unavailable</h2>
          <p>{error.message}</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <output className={page.empty}>Loading reviews…</output>
      ) : reviews.length ? (
        <ul aria-label="Reviews" className={styles.list}>
          {reviews.map((review) => (
            <ReviewRow
              key={review.id}
              review={review}
              href={projectReviewHref(projectId, review, repositoryPath, href(state, cursor))}
              actor={
                review.actor_id
                  ? delegatedActorLabel(
                      {
                        id: review.actor_id,
                        delegator: review.delegator_id ? { id: review.delegator_id } : undefined,
                      },
                      label
                    )
                  : undefined
              }
            />
          ))}
        </ul>
      ) : (
        <div className={page.start}>
          <StartRow
            icon={ClipboardCheck}
            title={state === 'open' ? 'Nothing waits for a decision' : 'No finished reviews yet'}
            detail="Prepared drafts and pull requests appear here."
          >
            <Link
              href={workspaceShellLocation(repositoryPath ?? getProjectIdRepoPath(projectId), null)}
              prefetch={false}
              data-primary
            >
              Open Workspace
            </Link>
          </StartRow>
        </div>
      )}
      {cursor || data?.next_cursor ? (
        <nav className={page.pagination} aria-label="Review pagination">
          {cursor ? <Link href={href(state)}>Newest reviews</Link> : <span />}
          {data?.next_cursor && !error ? (
            <Link href={href(state, data.next_cursor)}>
              Older reviews <ArrowRight size={14} aria-hidden="true" />
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

function ReviewRow({
  review,
  href,
  actor,
}: {
  review: ProjectReview;
  href: string;
  actor?: string;
}) {
  const Icon = review.kind === 'draft' ? ClipboardCheck : GitPullRequest;
  const status = REVIEW_STATUS[review.status];
  const updated = new Date(review.updated_at);
  return (
    <li>
      <Icon size={16} aria-hidden="true" />
      <div>
        <Link href={href}>{reviewTitle(review)}</Link>
        <p>
          {reviewReference(review)}
          {actor ? <span title={review.actor_id ?? undefined}> · {actor}</span> : null}
          {reviewRoute(review) ? ` · ${reviewRoute(review)}` : null}
        </p>
      </div>
      <span className={styles.status} data-tone={status.tone}>
        {status.label}
      </span>
      <time dateTime={review.updated_at} title={updated.toLocaleString()}>
        {updated.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
      </time>
    </li>
  );
}
