import { ChevronDown } from 'lucide-react';
import { type MouseEvent, type ReactNode, useId, useState } from 'react';
import type { ChangeKind } from '@/domain/changes/changePresentation';
import type { PullRequestChange } from '@/domain/project/pullRequestChanges';
import styles from './ChangeRow.module.css';
import { type ChangeStage, StageIcon, stageLabel } from './ChangeStatus';
import { ChangeValue } from './ChangeValue';

/** The list of changes on every page: the place, what changed there, and what a person can do. */
export function ChangeRows({
  label,
  columns = true,
  decide,
  children,
}: {
  label?: string;
  /** Leave the names out for a few rows inside another row. That is the compact size. */
  columns?: boolean;
  /** Each row carries the buttons that decide it. */
  decide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={styles.list}>
      <div
        className={styles.table}
        data-decide={decide || undefined}
        data-compact={!columns || undefined}
      >
        {columns && (
          <div className={styles.columns} aria-hidden="true">
            <span>Name</span>
            <span>Change</span>
            {decide && <span>Decision</span>}
          </div>
        )}
        <ul className={styles.rows} aria-label={label}>
          {children}
        </ul>
      </div>
    </div>
  );
}

/** The field and the part that holds it. The full place is in the title and in the opened row. */
function Where({ crumbs }: { crumbs: readonly string[] }) {
  return <strong>{crumbs.slice(-2).join(' › ')}</strong>;
}

interface Change {
  crumbs: readonly string[];
  kind: ChangeKind;
  /** Undefined means the value is absent. Null and empty text are values. */
  before?: unknown;
  after?: unknown;
  /** The change is in a rule of the schema, not in a value. */
  rule?: boolean;
  title?: string;
  current?: boolean;
  children?: ReactNode;
}

/** Where the change is, then what changed. What led to it opens on demand. */
export function ChangeRow({
  crumbs,
  kind,
  before,
  after,
  rule,
  title = crumbs.join(' › '),
  expanded = false,
  toggleLabel,
  onToggle,
  current,
  changeId,
  stage,
  select,
  status,
  aside,
  source,
  decision,
  input,
  children,
}: Change & {
  expanded?: boolean;
  toggleLabel?: string;
  onToggle?: (event: MouseEvent<HTMLButtonElement>) => void;
  changeId?: string;
  /** Where this change is. Set it in a list whose rows can be at different stages. */
  stage?: ChangeStage;
  /** A checkbox in place of the stage mark, when the person chooses which rows to act on. */
  select?: ReactNode;
  /** What a person must know beside the name, such as Needs decision. */
  status?: ReactNode;
  /** The decision, or one link to the place that owns this change. */
  aside?: ReactNode;
  /** One line that says what led to the change. The opened row shows it in full. */
  source?: ReactNode;
  /** What a person decided. A change that is kept out turns pale. */
  decision?: PullRequestChange['decision'];
  /** The box for a new value that the person still has to give. */
  input?: ReactNode;
}) {
  const valueId = useId();
  const stageId = useId();
  return (
    <li
      className={styles.row}
      data-change-id={changeId}
      data-focused-change={current || undefined}
      data-decision={decision}
      aria-current={current ? 'location' : undefined}
    >
      <div className={styles.line}>
        <div className={styles.place}>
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
            </button>
          ) : (
            <span title={title}>
              <Where crumbs={crumbs} />
            </span>
          )}
          {stage && (
            <span id={stageId} className={styles.quiet}>
              {stageLabel(stage)}
            </span>
          )}
          {status}
        </div>
        <div className={styles.change}>
          <ChangeValue
            id={valueId}
            kind={kind}
            before={before}
            after={after}
            rule={rule}
            expanded={expanded}
            input={input}
          />
          {!expanded && source && <div className={styles.quiet}>{source}</div>}
        </div>
        {aside && <div className={styles.aside}>{aside}</div>}
        {onToggle && <ChevronDown size={16} aria-hidden="true" />}
      </div>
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
  rule,
  title,
  defaultOpen = false,
  current,
  changeId,
  children,
}: Change & { defaultOpen?: boolean; changeId: string }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <li className={styles.row}>
      <details
        data-change-id={changeId}
        data-focused-change={current || undefined}
        aria-current={current ? 'location' : undefined}
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className={styles.line} title={title}>
          <span className={styles.place}>
            <Where crumbs={crumbs} />
          </span>
          <div className={styles.change}>
            <ChangeValue kind={kind} before={before} after={after} rule={rule} expanded={open} />
          </div>
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        {open && <div className={styles.details}>{children}</div>}
      </details>
    </li>
  );
}
