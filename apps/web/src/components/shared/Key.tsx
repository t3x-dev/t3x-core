import styles from './Key.module.css';

/** The name of a key on the keyboard, drawn the same everywhere. */
export function Key({ children }: { children: string }) {
  return <kbd className={styles.key}>{children}</kbd>;
}
