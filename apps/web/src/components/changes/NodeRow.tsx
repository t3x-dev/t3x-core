import { ChevronDown, ChevronRight } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import shared from './ChangeRow.module.css';
import styles from './NodeRow.module.css';

/** A tree of places and what they hold, with the columns of the change list. */
export function NodeRows({
  value,
  aside,
  children,
}: {
  /** Names the middle column, such as Value or Rule. */
  value: string;
  /** Names the right column, such as Last modified. */
  aside?: string;
  children: ReactNode;
}) {
  return (
    <div className={shared.list}>
      <div className={shared.table}>
        <div className={shared.columns} aria-hidden="true">
          <span>Name</span>
          <span>{value}</span>
          {aside && <span className={shared.aside}>{aside}</span>}
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * The plain size of a change row: one place and what it holds now. A place that changed shows a
 * ChangeValue as its value. Pressing the row opens its details under it.
 */
export function NodeRow({
  name,
  path,
  depth = 0,
  icon,
  value,
  aside,
  section,
  open,
  expanded,
  beside,
  level,
  onOpen,
  onToggle,
  children,
}: {
  name: ReactNode;
  path: string;
  depth?: number;
  icon?: ReactNode;
  value: ReactNode;
  /** One quiet fact or the actions of the row. */
  aside?: ReactNode;
  /** The heading of the rows below it. */
  section?: boolean;
  open: boolean;
  /** Whether the rows inside are shown. Leave it out for a place that holds none. */
  expanded?: boolean;
  /** The details open in a card at the side, not under the row. */
  beside?: boolean;
  /** How hard the schema holds this place. Draws the rail at the left. */
  level?: 'strict' | 'guided' | 'free';
  onOpen: () => void;
  onToggle?: () => void;
  children?: ReactNode;
}) {
  const line = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLDivElement>(null);
  // Show as much of the opened details as fits, and always the row they belong to.
  useEffect(() => {
    if (!open || beside) return;
    details.current?.scrollIntoView?.({ block: 'nearest' });
    line.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open, beside]);
  return (
    <>
      <div
        ref={line}
        role="treeitem"
        aria-expanded={expanded}
        aria-selected={open}
        aria-level={depth + 1}
        className={styles.line}
        data-section={section || undefined}
        data-beside={beside || undefined}
        data-level={level}
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpen();
          }
        }}
      >
        <span
          className={styles.place}
          title={path}
          style={{ paddingInlineStart: Math.min(depth, 8) * 20 }}
        >
          {expanded !== undefined && onToggle ? (
            <button
              type="button"
              className={styles.toggle}
              aria-label={`${expanded ? 'Collapse' : 'Expand'} ${path}`}
              onClick={(event) => {
                event.stopPropagation();
                onToggle();
              }}
            >
              <ChevronRight aria-hidden="true" size={16} data-open={expanded || undefined} />
            </button>
          ) : (
            <span className={styles.toggle} />
          )}
          {icon}
          {typeof name === 'string' ? <bdi className={styles.name}>{name}</bdi> : name}
        </span>
        <div className={styles.value}>{value}</div>
        {aside != null && aside !== false && (
          <div className={`${shared.aside} ${styles.aside}`}>{aside}</div>
        )}
        {beside ? (
          <ChevronRight size={16} aria-hidden="true" />
        ) : (
          <ChevronDown size={16} aria-hidden="true" />
        )}
      </div>
      {open && children && (
        <div ref={details} className={styles.details}>
          {children}
        </div>
      )}
    </>
  );
}
