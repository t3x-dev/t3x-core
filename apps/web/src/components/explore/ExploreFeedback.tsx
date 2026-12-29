import { ArrowRight } from 'lucide-react';
import styles from './ExploreExperience.module.css';

export type FeedbackData = {
  loading: boolean;
  error?: string;
  data?: { items: unknown[]; has_more?: boolean };
  retry: () => void;
};
export function Feedback({ data, empty }: { data: FeedbackData; empty?: string }) {
  return (
    <>
      {data.loading && <output className={styles.feedback}>Loading…</output>}
      {data.error && (
        <div role="alert" className={styles.feedback}>
          {data.error}
          <button type="button" onClick={data.retry}>
            Try again
          </button>
        </div>
      )}
      {empty && !data.loading && !data.error && data.data?.items.length === 0 && (
        <div className={styles.empty}>
          <p>{empty}</p>
        </div>
      )}
    </>
  );
}
export function LoadMore({
  data,
}: {
  data: {
    data?: { has_more: boolean };
    morePending: boolean;
    moreError?: string;
    loadMore: () => Promise<void>;
  };
}) {
  return data.data?.has_more ? (
    <>
      {data.moreError && (
        <div role="alert" className={styles.feedback}>
          Could not load the next page: {data.moreError}
        </div>
      )}
      <button
        className={styles.loadMore}
        type="button"
        disabled={data.morePending}
        onClick={() => void data.loadMore()}
      >
        {data.morePending ? 'Loading…' : data.moreError ? 'Retry next page' : 'Load more'}
        <ArrowRight size={14} />
      </button>
    </>
  ) : null;
}
