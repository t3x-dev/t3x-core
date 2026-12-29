import type { CSSProperties, ReactNode } from 'react';
import styles from './QuotaBar.module.css';

const BLOCKS = 24;

/** The state of a limit in words, because people never see a number for AI. */
export function quotaState(used: number | undefined) {
  if (used === undefined) return { level: 'off', words: 'Not switched on yet' } as const;
  if (used >= 1) return { level: 'full', words: 'Used up' } as const;
  if (used >= 0.75) return { level: 'near', words: 'Almost used up' } as const;
  return { level: 'fine', words: used < 0.4 ? 'Plenty left' : 'Some left' } as const;
}

/** T3X blocks that fill up one by one. `used` goes from 0 to 1, and is left out while it is off. */
export function QuotaBar({ used, small = false }: { used?: number; small?: boolean }) {
  const { level, words } = quotaState(used);
  // The first use is visible at once, and only a used-up limit fills the last block.
  const filled =
    !used || used <= 0
      ? 0
      : used >= 1
        ? BLOCKS
        : Math.min(BLOCKS - 1, Math.max(1, Math.round(used * BLOCKS)));
  return (
    <span
      className={styles.bar}
      data-level={level}
      data-small={small || undefined}
      role="img"
      aria-label={
        used === undefined ? words : `${words}, ${Math.min(100, Math.floor(used * 100))}% used`
      }
    >
      {Array.from({ length: BLOCKS }, (_, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: a block is its place
          key={index}
          data-filled={index < filled || undefined}
          data-newest={index === filled - 1 || undefined}
          style={{ '--place': index } as CSSProperties}
        />
      ))}
    </span>
  );
}

/** One limit as a row of a `SettingsList`, with room for the whole bar. */
export function QuotaRow({
  name,
  used,
  resets,
  action,
  children,
}: {
  name: string;
  used?: number;
  resets?: string;
  action?: ReactNode;
  /** Shown under the bar, on request. */
  children?: ReactNode;
}) {
  const { level, words } = quotaState(used);
  return (
    <li className={styles.row}>
      <div className={styles.head}>
        <strong>{name}</strong>
        {resets && <span>{resets}</span>}
      </div>
      <QuotaBar used={used} />
      <div className={styles.foot}>
        <span data-level={level}>{words}</span>
        {action}
      </div>
      {children}
    </li>
  );
}
