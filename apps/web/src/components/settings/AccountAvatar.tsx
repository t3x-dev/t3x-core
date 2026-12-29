import type { CSSProperties } from 'react';
import { initials } from '@/domain/format/person';
import styles from './AccountAvatar.module.css';

export function AccountAvatar({
  name,
  photo,
  paid = false,
  size = 36,
}: {
  name: string;
  photo?: string | null;
  paid?: boolean;
  size?: number;
}) {
  return (
    <span
      className={styles.avatar}
      style={{ '--size': `${size}px` } as CSSProperties}
      data-paid={paid || undefined}
      aria-hidden="true"
    >
      <span>
        {photo ? (
          // biome-ignore lint/performance/noImgElement: a photo from any sign-in service, already small
          <img src={photo} alt="" referrerPolicy="no-referrer" />
        ) : (
          initials(name)
        )}
      </span>
    </span>
  );
}
