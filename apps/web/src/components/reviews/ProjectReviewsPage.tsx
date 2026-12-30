'use client';

import { ArrowRight, ClipboardCheck, RotateCw } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import page from '@/components/checks/ProjectChecksPage.module.css';
import { readFailure } from '@/components/layout/ApiStatus';
import { ItemList, ItemRow, PageNumbers, PageTitle } from '@/components/page/PageLayout';
import { StartRow } from '@/components/project/RepositoryStart';
import { Button } from '@/components/ui/button';
import { perDay } from '@/domain/format/formatters';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import {
  type ProjectReview,
  type ProjectReviewNeed,
  type ProjectReviewState,
  projectReviewHref,
  REVIEW_NEEDS,
  reviewActor,
  reviewChanges,
  reviewReference,
  reviewState,
  reviewSummary,
} from '@/domain/project/reviews';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { useProjectReviews } from '@/hooks/projects/useProjectReviews';
import { useNavigationReadyTiming } from '@/hooks/shared/useNavigationReadyTiming';
import styles from './ProjectReviewsPage.module.css';
import { ReviewRowChanges } from './ReviewRowChanges';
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
  const asked = search.get('need') ?? '';
  const need =
    state === 'open' && Object.hasOwn(REVIEW_NEEDS, asked)
      ? (asked as ProjectReviewNeed)
      : undefined;
  const { data, error, isLoading, refetch } = useProjectReviews(projectId, state, cursor, need);
  useNavigationReadyTiming('reviews', Boolean(data && !error));
  const reviews = error ? [] : (data?.reviews ?? []);
  const label = useActorLabel(
    reviews.flatMap((review) => [review.actor_id ?? undefined, review.delegator_id ?? undefined]),
    projectId
  );
  function href(next: ProjectReviewState, before?: string, only?: ProjectReviewNeed) {
    const params = new URLSearchParams();
    if (next === 'done') params.set('state', next);
    if (only) params.set('need', only);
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
              <RotateCw size={14} aria-hidden="true" />
            </Button>
            {repositoryPath && (
              <Button asChild size="sm">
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
            ...(Object.keys(REVIEW_NEEDS) as ProjectReviewNeed[]).map((id) => ({
              label: REVIEW_NEEDS[id],
              value: data.counts[id],
              // Pressing the chosen number again shows every open review.
              href: href('open', undefined, need === id ? undefined : id),
              current: need === id,
            })),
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
          <h2>Reviews did not load</h2>
          <p>{readFailure(error)}</p>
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
              projectId={projectId}
              repositoryPath={repositoryPath}
              review={review}
              href={projectReviewHref(projectId, review, repositoryPath, href(state, cursor, need))}
              actor={reviewActor(review, label)}
            />
          ))}
        </ItemList>
      ) : (
        <div className={page.start}>
          <StartRow
            icon={ClipboardCheck}
            title={
              need
                ? `No review has the status ${REVIEW_NEEDS[need]}`
                : state === 'open'
                  ? 'Nothing waits for a decision'
                  : 'No finished reviews yet'
            }
            detail="Prepared drafts and pull requests appear here."
          >
            {need ? (
              <Link href={href('open')} data-primary>
                Show all open reviews
              </Link>
            ) : (
              <Link
                href={workspaceShellLocation(
                  repositoryPath ?? getProjectIdRepoPath(projectId),
                  null
                )}
                prefetch={false}
                data-primary
              >
                Open Workspace
              </Link>
            )}
          </StartRow>
        </div>
      )}
      {cursor || data?.next_cursor ? (
        <nav className={page.pagination} aria-label="Review pagination">
          {cursor ? <Link href={href(state, undefined, need)}>Newest reviews</Link> : <span />}
          {data?.next_cursor && !error ? (
            <Link href={href(state, data.next_cursor, need)}>
              Older reviews <ArrowRight size={14} aria-hidden="true" />
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

function ReviewRow({
  projectId,
  repositoryPath,
  review,
  href,
  actor,
}: {
  projectId: string;
  repositoryPath?: string;
  review: ProjectReview;
  href: string;
  actor?: string;
}) {
  const [open, setOpen] = useState(false);
  const changes = useMemo(() => reviewChanges(review), [review]);
  const { status, note } = reviewState(review);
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
        <ReviewRowChanges
          projectId={projectId}
          repositoryPath={repositoryPath}
          review={review}
          changes={changes}
          href={href}
        />
        <footer>
          <Button asChild size="sm">
            <Link href={href}>
              Open {review.kind === 'draft' ? 'review' : 'pull request'}
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
          <span>
            {reviewReference(review)}
            {review.branch ? ` · ${review.branch}` : ''}
          </span>
        </footer>
      </div>
    </ItemRow>
  );
}
