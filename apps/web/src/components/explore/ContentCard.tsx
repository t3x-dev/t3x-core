import type { PublicContentSummary } from '@t3x-dev/api-client';
import { ArrowRight, FileText, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { exploreTagHref } from '@/domain/project/exploreLocation';
import styles from './ExploreExperience.module.css';

export function ContentCard({
  item,
  row,
  editorial,
  onOpen,
}: {
  item: PublicContentSummary;
  row?: boolean;
  editorial?: { reason: string; editor: string };
  onOpen: () => void;
}) {
  return (
    <article className={`${styles.card} ${row ? styles.row : ''}`}>
      <div className={styles.cardBody}>
        {editorial && (
          <span className={styles.editorCredit}>
            <Sparkles size={13} />
            Selected by {editorial.editor}
          </span>
        )}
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
        {editorial && (
          <p className={styles.editorialReason}>
            <span>Why selected</span>
            <span>{editorial.reason}</span>
          </p>
        )}
        {item.summary && <p className={styles.description}>{item.summary}</p>}
        <div className={styles.tags}>
          {item.tags.slice(0, 3).map((tag) => (
            <Link key={tag} href={exploreTagHref('content', tag)}>
              {tag}
            </Link>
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
