import type { ReactNode } from 'react';
import styles from './Shell.module.css';

// The card owns its reading order and scrolling. Reserve an action area only when needed.
export function ToolCard({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className={styles.card}>
      {children}
      {action && <div className={styles.cardAction}>{action}</div>}
    </div>
  );
}
