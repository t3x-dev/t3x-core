import { ArrowLeft, X } from 'lucide-react';
import { createContext, type ReactNode, useContext } from 'react';
import styles from './Shell.module.css';
import { useReadingPosition } from './useReadingPosition';

export interface PanelControls {
  back?: { label: string; run: () => void };
  close: () => void;
}

/** Back and close belong to the panel. Every card shows them in the same place. */
export const PanelChrome = createContext<PanelControls | null>(null);

/** Announce what the panel shows now, and let the keyboard continue from there. */
export function focusPanelTitle(panel: HTMLElement | null) {
  const titles = panel?.querySelectorAll<HTMLElement>('[data-panel-title]') ?? [];
  Array.from(titles)
    .find((title) => !title.closest('[hidden]'))
    ?.focus({ preventScroll: true });
}

/** One name, one status and one main button. A sentence only when something is in the way. */
export function ToolCard({
  title,
  status,
  action,
  note,
  footer,
  children,
}: {
  title: ReactNode;
  status?: ReactNode;
  action?: ReactNode;
  note?: ReactNode;
  /** Other choices, and a decision that needs confirming. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const panel = useContext(PanelChrome);
  const position = useReadingPosition();
  return (
    <div className={styles.card}>
      <header className={styles.cardHeader}>
        {panel?.back && (
          <button
            type="button"
            className={styles.iconButton}
            aria-label={panel.back.label}
            title={panel.back.label}
            onClick={panel.back.run}
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
        )}
        <div className={styles.cardTitle}>
          <h2 tabIndex={-1} data-panel-title>
            {title}
          </h2>
          {status}
        </div>
        {action && <div className={styles.cardAction}>{action}</div>}
        {panel && (
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close panel"
            title="Close panel"
            onClick={panel.close}
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </header>
      <div className={styles.cardBody} ref={position}>
        <div>
          {note && <div className={styles.cardNote}>{note}</div>}
          {children}
        </div>
      </div>
      {footer && <footer className={styles.cardFooter}>{footer}</footer>}
    </div>
  );
}
