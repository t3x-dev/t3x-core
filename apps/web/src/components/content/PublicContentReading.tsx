'use client';
import { ArrowLeft } from 'lucide-react';
import styles from '@/components/explore/ExploreExperience.module.css';
import { useContentSnapshot } from '@/hooks/explore/useContentSnapshot';
import { ContentReading } from './ContentReading';

export function PublicContentReading({
  snapshotId,
  onBack,
  backLabel,
}: {
  snapshotId: string;
  onBack: () => void;
  backLabel: string;
}) {
  const result = useContentSnapshot(snapshotId);
  return (
    <main data-page-scroll className={styles.scroll}>
      <div className={styles.projectDetail} data-page-frame>
        <button className={styles.textLink} type="button" onClick={onBack}>
          <ArrowLeft size={15} />
          {backLabel}
        </button>
        {result.loading && <output>Loading snapshot…</output>}
        {result.error && (
          <div role="alert" className={styles.feedback}>
            {result.error}
            <button type="button" onClick={result.retry}>
              Try again
            </button>
          </div>
        )}
        {result.data && (
          <>
            <p className="mb-2 mt-6 text-sm text-[var(--text-secondary)]">
              Fixed published snapshot ·{' '}
              <time dateTime={result.data.publishedAt}>
                {new Date(result.data.publishedAt).toLocaleDateString()}
              </time>
            </p>
            <ContentReading detail publication={result.data} />
          </>
        )}
      </div>
    </main>
  );
}
