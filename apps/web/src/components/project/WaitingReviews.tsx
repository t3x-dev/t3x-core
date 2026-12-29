'use client';

import { ItemList, ItemRow } from '@/components/page/PageLayout';
import {
  projectReviewHref,
  reviewActor,
  reviewChanges,
  reviewState,
  reviewSummary,
  type WaitingReviews as WaitingReviewList,
} from '@/domain/project/reviews';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { recordRecentProjectOpen } from '@/utils/recentProjects';
import styles from './WaitingReviews.module.css';

/** What a person can finish now, whichever repository it is in. */
export function WaitingReviews({
  waiting: { total, reviews },
  namespace,
  returnTo,
}: {
  waiting: WaitingReviewList;
  /** The account on screen. A repository of another account says whose it is. */
  namespace?: string;
  returnTo: string;
}) {
  const label = useActorLabel(
    reviews.flatMap(({ actor_id, delegator_id }) => [
      actor_id ?? undefined,
      delegator_id ?? undefined,
    ])
  );
  const more = total - reviews.length;
  return (
    <section aria-labelledby="waiting-reviews" className={styles.waiting}>
      <h2 id="waiting-reviews">Waiting for your decision</h2>
      <ItemList
        label="Waiting for your decision"
        columns={['Repository', 'Change', 'Who', 'Status', 'Time']}
        after={
          more > 0 ? <p className={styles.more}>{more} more in the repositories below</p> : null
        }
      >
        {reviews.map((review) => {
          const { name, value, quiet } = reviewSummary(review, reviewChanges(review));
          const path = review.project_path ?? undefined;
          const own = !path || path.startsWith(`/${namespace}/`);
          return (
            <ItemRow
              key={`${review.project_id}:${review.id}`}
              name={own ? review.project_name : path.slice(1)}
              value={`${name}: ${value}`}
              quiet={quiet}
              who={reviewActor(review, label)}
              status={reviewState(review).status}
              time={review.updated_at}
              href={projectReviewHref(review.project_id, review, path, returnTo)}
              onNavigate={() => recordRecentProjectOpen(review.project_id)}
            />
          );
        })}
      </ItemList>
    </section>
  );
}
