import type { ShowcaseItem } from '@t3x-dev/api-client';
import type { ReactNode } from 'react';
import { RepositoryMark } from '@/components/project/RepositoryIdentity';
import { type Look, lookOf } from '@/domain/explore/showcase';
import styles from './Showcase.module.css';

const light = 'var(--light)';
const DRAWINGS: Record<Look, ReactNode> = {
  trip: (
    <>
      <path
        d="M12 34C18 14 30 38 36 14"
        fill="none"
        stroke={light}
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx="12" cy="34" r="5" />
      <circle cx="36" cy="14" r="5" />
    </>
  ),
  product: (
    <>
      <rect x="11" y="12" width="9" height="9" rx="2.5" fill={light} />
      <rect
        x="12"
        y="28"
        width="7"
        height="7"
        rx="1.5"
        fill="none"
        stroke="#fff"
        strokeWidth="2.5"
      />
      <path d="M25 16.5h13M25 31.5h13" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
    </>
  ),
  week: (
    <>
      <rect x="17" y="10" width="21" height="22" rx="4" fill={light} />
      <rect x="10" y="16" width="21" height="22" rx="4" />
    </>
  ),
  skill: (
    <>
      <path d="M12 12h24v16H24l-7 8v-8h-5z" />
      <circle cx="19" cy="20" r="2.5" fill="var(--ground)" />
      <circle cx="29" cy="20" r="2.5" fill="var(--ground)" />
    </>
  ),
  cluster: (
    <>
      <path d="M24 20v6M15 29v-3h18v3" stroke="#fff" strokeWidth="3" fill="none" />
      <rect x="17" y="9" width="14" height="11" rx="3" fill={light} />
      <rect x="9" y="28" width="12" height="11" rx="3" />
      <rect x="27" y="28" width="12" height="11" rx="3" />
    </>
  ),
  compose: (
    <>
      <path d="M21 24h6" stroke="#fff" strokeWidth="3" />
      <rect x="8" y="17" width="13" height="14" rx="3" />
      <rect x="27" y="17" width="13" height="14" rx="3" fill={light} />
    </>
  ),
};

/** T3X drew a picture for each of its templates. Somebody's project keeps its own logo. */
export function ShowcaseMark({ item }: { item: ShowcaseItem }) {
  if (item.kind !== 'template' || item.icon)
    return <RepositoryMark icon={item.icon} name={item.title} className={styles.mark} />;
  return (
    <span className={`${styles.mark} ${styles.drawing}`} data-look={lookOf(item)}>
      <svg viewBox="0 0 48 48" fill="#fff" aria-hidden="true">
        {DRAWINGS[lookOf(item)]}
      </svg>
    </span>
  );
}
