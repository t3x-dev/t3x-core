'use client';

import { ArrowRight, ClipboardCheck, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import page from '@/components/checks/ProjectChecksPage.module.css';
import { ItemList, ItemRow, PageNumbers, PageTitle } from '@/components/page/PageLayout';
import { StartRow } from '@/components/project/RepositoryStart';
import { Button } from '@/components/ui/button';
import { delegatedActorLabel } from '@/domain/composePresentation';
import { perDay } from '@/domain/format/formatters';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import {
  type ProjectReview,
  type ProjectReviewState,
  projectReviewHref,
  reviewChanges,
  reviewReference,
  reviewState,
  reviewSummary,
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
      <PageTitle
        title="Reviews"
        action={
          <>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Refresh"
              title="Refresh"
              disabled={isLoading}
              onClick={() => refetch()}
            >
              <RefreshCw size={14} aria-hidden="true" />
            </Button>
            {repositoryPath && (
              <Button asChild size="sm" className="text-[var(--on-accent)]!">
                <Link href={`${repositoryPath}/pull-requests?new=1`} prefetch={false}>
                  New pull request
                </Link>
              </Button>
            )}
          </>
        }
      >
        <ReviewSections repositoryPath={repositoryPath} />
      </PageTitle>
      {data && !error && data.counts.open + data.counts.done > 0 ? (
        <PageNumbers
          items={[
            { label: 'Needs decision', value: data.counts.needs_decision },
            { label: 'Blocked', value: data.counts.blocked },
            { label: 'Ready', value: data.counts.ready },
            { label: 'Finished a day', value: perDay(data.finished) },
          ]}
        />
      ) : null}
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
        <ItemList label="Reviews" columns={['Name', 'Change', 'Who', 'Status', 'Time']}>
          {reviews.map((review) => (
            <ReviewRow
              key={review.id}
              review={review}
              href={projectReviewHref(projectId, review, repositoryPath, href(state, cursor))}
              actor={
                review.actor_id === 'service:t3x-proposal-generator' && review.delegator_id
                  ? `T3X for ${label(review.delegator_id)}`
                  : review.actor_id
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
        </ItemList>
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

const SHOWN = 5;

function ReviewRow({
  review,
  href,
  actor,
}: {
  review: ProjectReview;
  href: string;
  actor?: string;
}) {
  const [open, setOpen] = useState(false);
  const changes = useMemo(() => reviewChanges(review), [review]);
  const { status, note } = reviewState(review);
  const hidden = changes.length - SHOWN;
  return (
    <ItemRow
      {...reviewSummary(review, changes)}
      who={actor}
      status={status}
      time={review.updated_at}
      open={open}
      onOpen={() => setOpen(!open)}
    >
      <div className={styles.details}>
        {note && <p>{note}</p>}
        {changes.length > 0 && (
          <ChangeRows label="Changes">
            {changes.slice(0, SHOWN).map(({ key, crumbs, kind, before, after }) => (
              <ChangeRow key={key} crumbs={crumbs} kind={kind} before={before} after={after} />
            ))}
          </ChangeRows>
        )}
        <footer>
          <Button asChild size="sm" className="text-[var(--on-accent)]!">
            <Link href={href}>
              Open {review.kind === 'draft' ? 'review' : 'pull request'}
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
          <span>
            {reviewReference(review)}
            {review.branch ? ` · ${review.branch}` : ''}
            {hidden > 0 ? ` · ${hidden} more ${hidden === 1 ? 'change' : 'changes'}` : ''}
          </span>
        </footer>
      </div>
    </ItemRow>
  );
}
