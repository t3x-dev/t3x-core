import Link from 'next/link';
import type { ReactNode } from 'react';
import palette from '@/styles/management-palette.module.css';
import styles from './AppHeader.module.css';
import { T3XMark } from './T3XMark';

export function AppHeader({
  homeHref,
  context,
  end,
  secondaryNavigation,
}: {
  homeHref?: string;
  context?: ReactNode;
  end?: ReactNode;
  secondaryNavigation?: ReactNode;
}) {
  const brand = (
    <>
      <T3XMark />
      <span>T3X</span>
    </>
  );

  return (
    <header className={`${palette.scope} ${styles.header}`}>
      <div className={styles.topRow}>
        <div className={styles.identity}>
          {homeHref ? (
            <Link
              href={homeHref}
              draggable={false}
              prefetch={false}
              className={styles.brand}
              aria-label="T3X home"
            >
              {brand}
            </Link>
          ) : (
            <span className={styles.brand}>{brand}</span>
          )}
          {context && (
            <>
              <span className={styles.separator} aria-hidden="true">
                /
              </span>
              <div className={styles.context}>{context}</div>
            </>
          )}
        </div>
        {end && <div className={styles.utilities}>{end}</div>}
      </div>
      {secondaryNavigation}
    </header>
  );
}
