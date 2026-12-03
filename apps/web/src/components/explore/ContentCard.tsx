import type { PublicContentSummary } from '@t3x-dev/api-client';
import { ArrowRight, FileText } from 'lucide-react';
import styles from './ExploreExperience.module.css';

export function ContentCard({
  item,
  row,
  onOpen,
}: {
  item: PublicContentSummary;
  row?: boolean;
  onOpen: () => void;
}) {
  return (
    <article className={`${styles.card} ${row ? styles.row : ''}`}>
      <div className={styles.cardBody}>
        <div className={styles.cardHead}>
          <FileText aria-hidden="true" size={22} />
          <div className={styles.titleBlock}>
            <button
              type="button"
              className={styles.title}
              data-browse-focus={`content-title:${item.snapshotId}`}
              onClick={onOpen}
            >
              {item.title}
            </button>
            <span>{item.publisher.slug}</span>
          </div>
        </div>
        {item.summary && <p className={styles.description}>{item.summary}</p>}
        <div className={styles.tags}>
          {item.tags.slice(0, 3).map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </div>
        <div className={styles.cardFoot}>
          <span>Content snapshot</span>
          <button
            type="button"
            aria-label={`Explore ${item.title}`}
            data-browse-focus={`content-open:${item.snapshotId}`}
            onClick={onOpen}
          >
            Explore <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </article>
  );
}
