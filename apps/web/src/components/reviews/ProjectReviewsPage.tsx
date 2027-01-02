'use client';

import { ArrowRight, ClipboardCheck, RotateCw, Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import page from '@/components/checks/ProjectChecksPage.module.css';
import { RunStatus } from '@/components/checks/RunStatus';
import { readFailure } from '@/components/layout/ApiStatus';
import { ListStates } from '@/components/page/ListStates';
import { ItemList, ItemRow, PageTitle } from '@/components/page/PageLayout';
import { StartRow } from '@/components/project/RepositoryStart';
import { Button } from '@/components/ui/button';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import {
  type ProjectReview,
  type ProjectReviewFilter,
  type ProjectReviewState,
  type ProjectReviewStatus,
  projectReviewHref,
  REVIEW_NEEDS,
  reviewActor,
  reviewChanges,
  reviewReference,
  reviewState,
  reviewStep,
  reviewSummary,
} from '@/domain/project/reviews';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { useRepositoryProjectDetail } from '@/hooks/projects/useProjectDetail';
import { useProjectReviews } from '@/hooks/projects/useProjectReviews';
import { useNavigationReadyTiming } from '@/hooks/shared/useNavigationReadyTiming';
import styles from './ProjectReviewsPage.module.css';
import { ReviewRowChanges } from './ReviewRowChanges';

/** The icon of a note. Any other note is a warning. */
const NOTE_RESULTS: Partial<Record<ProjectReviewStatus, string>> = {
  approved: 'not_observed',
  pr_open: 'not_observed',
  pr_checking: 'running',
};

/** The first ones that wait are open, so the page starts with what changes. */
const STARTS_OPEN = 3;

const STATES = [
  { id: 'open', label: 'Open' },
  { id: 'done', label: 'Done' },
] as const;

const KINDS: Record<ProjectReview['kind'], string> = {
  'pull-request': 'Pull requests',
  draft: 'Drafts',
};

const chosen = <T extends string>(options: Record<T, unknown>, value: string | null) =>
  value && Object.hasOwn(options, value) ? (value as T) : undefined;

/** Everything that waits for, or received, a decision: reviews of drafts and pull requests. */
export function ProjectReviewsPage({ projectId }: { projectId: string }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const canEdit = useRepositoryProjectDetail(projectId, true).project?.canEdit === true;
  const repositoryPath = getCanonicalRepositoryPath(pathname);
  const state: ProjectReviewState = search.get('state') === 'done' ? 'done' : 'open';
  const filter: ProjectReviewFilter = {
    state,
    need: state === 'open' ? chosen(REVIEW_NEEDS, search.get('need')) : undefined,
    kind: chosen(KINDS, search.get('kind')),
    q: search.get('q')?.trim().slice(0, 200) || undefined,
    cursor: search.get('cursor') ?? undefined,
  };
  const { need, kind, q, cursor } = filter;
  const { data, error, isLoading, refetch } = useProjectReviews(projectId, filter);
  useNavigationReadyTiming('reviews', Boolean(data && !error));
  const reviews = error ? [] : (data?.reviews ?? []);
  const label = useActorLabel(
    reviews.flatMap((review) => [review.actor_id ?? undefined, review.delegator_id ?? undefined]),
    projectId
  );
  /** The same list with other choices. It starts at its newest review again. */
  function href(next: Partial<ProjectReviewFilter>) {
    const { state: shown, ...rest } = { ...filter, cursor: undefined, ...next };
    const params = new URLSearchParams();
    if (!repositoryPath) params.set('tab', 'reviews');
    if (shown === 'done') params.set('state', shown);
    for (const [name, value] of Object.entries(rest)) if (value) params.set(name, value);
    return `${repositoryPath ? `${repositoryPath}/reviews` : pathname}${params.size ? `?${params}` : ''}`;
  }
  const choose = (next: Partial<ProjectReviewFilter>) => router.push(href(next), { scroll: false });
  const filtered = Boolean(need || kind || q);
  const everything = href({ need: undefined, kind: undefined, q: undefined });
  return (
    <div className={page.page}>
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
            {canEdit && repositoryPath && (
              <Button asChild size="sm" variant="outline">
                <Link href={`${repositoryPath}/pull-requests?new=1`} prefetch={false}>
                  New pull request
                </Link>
              </Button>
            )}
          </>
        }
      />
      <ListStates
        label="Review states"
        items={STATES.map((item) => ({
          ...item,
          count: error ? undefined : data?.counts[item.id],
        }))}
        current={state}
        href={(next) => href({ state: next, need: undefined })}
      />
      {(filtered || Boolean(data && data.counts.open + data.counts.done)) && (
        <div className={page.toolbar}>
          <form
            className={page.search}
            onSubmit={(event) => {
              event.preventDefault();
              const words = String(new FormData(event.currentTarget).get('q') ?? '').trim();
              choose({ q: words || undefined });
            }}
          >
            <label className={page.searchField}>
              <Search size={15} aria-hidden="true" />
              <input
                key={q ?? ''}
                name="q"
                type="search"
                aria-label="Search reviews"
                placeholder="Search #number, title, branch or change"
                defaultValue={q ?? ''}
                maxLength={200}
              />
            </label>
            <Button type="submit" variant="outline" size="sm">
              Search
            </Button>
          </form>
          <select
            aria-label="Kind"
            value={kind ?? ''}
            onChange={(event) => choose({ kind: chosen(KINDS, event.target.value) })}
          >
            <option value="">All reviews</option>
            {Object.entries(KINDS).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          {state === 'open' && (
            <select
              aria-label="Status"
              value={need ?? ''}
              onChange={(event) => choose({ need: chosen(REVIEW_NEEDS, event.target.value) })}
            >
              <option value="">Any status</option>
              {Object.entries(REVIEW_NEEDS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
          {filtered && reviews.length > 0 && (
            <Link href={everything} className={page.clear}>
              Clear filters
            </Link>
          )}
        </div>
      )}
      {error ? (
        <div role="alert" className={page.empty}>
          <h2>Reviews not loaded</h2>
          <p>{readFailure(error)}</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <output className={page.empty}>Loading reviews…</output>
      ) : reviews.length ? (
        <ItemList label="Reviews" columns={['Name', 'Change', 'Who', 'Status', 'Time']}>
          {reviews.map((review, index) => (
            <ReviewRow
              key={review.id}
              projectId={projectId}
              repositoryPath={repositoryPath}
              review={review}
              startsOpen={state === 'open' && !cursor && index < STARTS_OPEN}
              href={projectReviewHref(projectId, review, repositoryPath, href({ cursor }))}
              actor={reviewActor(review, label)}
            />
          ))}
        </ItemList>
      ) : (
        <div className={page.start}>
          <StartRow
            icon={ClipboardCheck}
            title={
              filtered
                ? 'No matching reviews'
                : state === 'open'
                  ? 'No open reviews'
                  : 'No finished reviews'
            }
          >
            {filtered ? (
              <Link href={everything} data-primary>
                Clear filters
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
          {cursor ? <Link href={href({})}>Newest reviews</Link> : <span />}
          {data?.next_cursor && !error ? (
            <Link href={href({ cursor: data.next_cursor })}>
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
  startsOpen,
  href,
  actor,
}: {
  projectId: string;
  repositoryPath?: string;
  review: ProjectReview;
  startsOpen: boolean;
  href: string;
  actor?: string;
}) {
  const [open, setOpen] = useState(startsOpen);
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
        {note && (
          <p>
            <RunStatus status={NOTE_RESULTS[review.status] ?? 'warning'} label={note} />
          </p>
        )}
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
              {reviewStep(review)}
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
