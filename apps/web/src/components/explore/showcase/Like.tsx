import type { ShowcaseItem } from '@t3x-dev/api-client';
import { Heart } from 'lucide-react';
import Link from 'next/link';
import { type CSSProperties, useState } from 'react';
import { accountAccessHref } from '@/domain/authCallback';
import type { useExploreLikes } from '@/hooks/explore/useExploreShowcase';
import styles from './Showcase.module.css';

export type Likes = ReturnType<typeof useExploreLikes>;
const SPARKS = [0, 1, 2, 3, 4, 5];

export function Like({ item, likes, guest }: { item: ShowcaseItem; likes: Likes; guest: boolean }) {
  const { liked, likes: count } = likes.read(item);
  const [pressed, setPressed] = useState(false);
  const shown = (
    <>
      <Heart size={20} aria-hidden="true" /> {count > 0 && count.toLocaleString('en')}
    </>
  );
  if (guest)
    return (
      <Link
        href={accountAccessHref('login', '/explore')}
        prefetch={false}
        className={styles.like}
        aria-label={`Sign in to like ${item.title}`}
      >
        {shown}
      </Link>
    );
  return (
    <button
      type="button"
      className={styles.like}
      aria-pressed={liked}
      aria-label={`Like ${item.title}`}
      onClick={() => {
        setPressed(!liked);
        void likes.toggle(item);
      }}
    >
      {shown}
      {pressed && liked && (
        <span className={styles.sparks} aria-hidden="true">
          {SPARKS.map((spark) => (
            <i key={spark} style={{ '--turn': `${spark * 60}deg` } as CSSProperties} />
          ))}
        </span>
      )}
    </button>
  );
}
