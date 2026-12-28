import { ChevronDown } from 'lucide-react';
import { Fragment, type MouseEvent, type ReactNode, useId, useState } from 'react';
import type { ChangeKind } from '@/domain/changes/changePresentation';
import styles from './ChangeRow.module.css';
import { type ChangeStage, StageIcon, stageLabel } from './ChangeStatus';
import { ChangeValue } from './ChangeValue';

export function ChangeRows({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul className={styles.rows} aria-label={label}>
      {children}
    </ul>
  );
}

function Where({ crumbs }: { crumbs: readonly string[] }) {
  return (
    <span className={styles.where}>
      {crumbs.slice(0, -1).map((crumb, index) => (
        <Fragment key={crumbs.slice(0, index + 1).join('/')}>
          {crumb}
          <span aria-hidden="true"> › </span>
          <span className="sr-only">, </span>
        </Fragment>
      ))}
      <strong>{crumbs.at(-1)}</strong>
    </span>
  );
}

/** Where the change is, then what changed. Exact paths and evidence open on demand. */
export function ChangeRow({
  crumbs,
  kind,
  before,
  after,
  title,
  expanded = false,
  toggleLabel,
  onToggle,
  current,
  changeId,
  stage,
  select,
  link,
  source,
  children,
}: {
  crumbs: readonly string[];
  kind: ChangeKind;
  /** Undefined means the value is absent. Null and empty text are values. */
  before?: unknown;
  after?: unknown;
  title?: string;
  expanded?: boolean;
  toggleLabel?: string;
  onToggle?: (event: MouseEvent<HTMLButtonElement>) => void;
  current?: boolean;
  changeId?: string;
  /** Where this change is. Set it in a list whose rows can be at different stages. */
  stage?: ChangeStage;
  /** A checkbox in place of the stage mark, when the person chooses which rows to act on. */
  select?: ReactNode;
  /** One link to the place that owns this change, such as its editor. */
  link?: ReactNode;
  /** One line that says what led to the change. The opened row shows it in full. */
  source?: ReactNode;
  children?: ReactNode;
}) {
  const valueId = useId();
  const stageId = useId();
  return (
    <li
      className={styles.row}
      data-change-id={changeId}
      data-focused-change={current || undefined}
      aria-current={current ? 'location' : undefined}
    >
      <div className={styles.head}>
        {stage && (select ?? <StageIcon stage={stage} />)}
        {onToggle ? (
          <button
            type="button"
            title={title}
            aria-label={toggleLabel}
            // The button names the place. Its description says what changed there.
            aria-describedby={stage ? stageId + ' ' + valueId : valueId}
            aria-expanded={expanded}
            onClick={onToggle}
          >
            <Where crumbs={crumbs} />
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        ) : (
          <p title={title}>
            <Where crumbs={crumbs} />
          </p>
        )}
        {stage && (
          <span id={stageId} className={styles.stage}>
            {stageLabel(stage)}
          </span>
        )}
        {link}
      </div>
      <ChangeValue id={valueId} kind={kind} before={before} after={after} expanded={expanded} />
      {!expanded && source && <div className={styles.source}>{source}</div>}
      {expanded && children && <div className={styles.details}>{children}</div>}
    </li>
  );
}

/** The same row with a native disclosure, so History can restore which rows were open. */
export function ChangeDetailsRow({
  crumbs,
  kind,
  before,
  after,
  title,
  defaultOpen = false,
  current,
  changeId,
  children,
}: {
  crumbs: readonly string[];
  kind: ChangeKind;
  before?: unknown;
  after?: unknown;
  title?: string;
  defaultOpen?: boolean;
  current?: boolean;
  changeId: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const value = <ChangeValue kind={kind} before={before} after={after} expanded={open} />;
  return (
    <li className={styles.row}>
      <details
        data-change-id={changeId}
        data-focused-change={current || undefined}
        aria-current={current ? 'location' : undefined}
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary title={title}>
          <Where crumbs={crumbs} />
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        {open && value}
        <div className={styles.details}>{children}</div>
      </details>
      {!open && value}
    </li>
  );
}
