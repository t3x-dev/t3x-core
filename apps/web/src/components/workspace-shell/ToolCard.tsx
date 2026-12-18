import { createContext, type ReactNode, useContext } from 'react';
import styles from './Shell.module.css';

// A guarded tab close temporarily borrows the target card's footer, keeping its body mounted.
export const CardCloseAction = createContext<ReactNode>(null);

// The card owns its reading order and scrolling. Reserve an action area only when needed.
export function ToolCard({ children, action }: { children: ReactNode; action?: ReactNode }) {
  const controls = useContext(CardCloseAction) ?? action;
  return (
    <div className={styles.card}>
      {children}
      {controls && <div className={styles.cardAction}>{controls}</div>}
    </div>
  );
}
