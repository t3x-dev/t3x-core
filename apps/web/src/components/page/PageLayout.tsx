import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Diamond,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { When } from '@/components/shared/When';
import type { ItemStatus } from '@/domain/format/itemStatus';
import styles from './PageLayout.module.css';

const ICONS: Record<ItemStatus, LucideIcon> = {
  Draft: CircleDashed,
  'Needs decision': Diamond,
  Blocked: CircleAlert,
  Ready: CircleDot,
  Done: CircleCheck,
};

export function StatusLabel({ status }: { status: ItemStatus }) {
  const Icon = ICONS[status];
  return (
    <span className={styles.status} data-status={status}>
      <Icon aria-hidden="true" />
      {status}
    </span>
  );
}

/** What this page is, then its one main action at the top right. */
export function PageTitle({
  title,
  status,
  action,
  children,
}: {
  title: string;
  status?: ItemStatus;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={styles.title}>
      <h1>{title}</h1>
      {status && <StatusLabel status={status} />}
      {children}
      {action && <div className={styles.action}>{action}</div>}
    </header>
  );
}

export interface PageNumber {
  label: string;
  value: string | number | readonly number[];
  /** What the value counts towards, and how much of it is used, from 0 to 1. */
  limit?: { of: string; used: number };
  /** A link filters the list below to what the number counts. */
  href?: string;
  current?: boolean;
}

/** Up to four numbers. A list of numbers is drawn as one bar for each day, oldest first. */
export function PageNumbers({ items }: { items: readonly PageNumber[] }) {
  return (
    <dl className={styles.numbers}>
      {items.map(({ label, value, limit, href, current }) => (
        <div key={label} data-current={current || undefined}>
          <dt>
            {href ? (
              <Link href={href} scroll={false} aria-current={current || undefined}>
                {label}
              </Link>
            ) : (
              label
            )}
          </dt>
          <dd>
            {typeof value === 'object' ? (
              <span
                className={styles.days}
                role="img"
                aria-label={`Last ${value.length} days, oldest first: ${value.join(', ')}`}
                title={value.join(', ')}
              >
                {value.map((count, index) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its day
                    key={index}
                    style={{ height: `${(count / Math.max(1, ...value)) * 100}%` }}
                  />
                ))}
              </span>
            ) : (
              value
            )}
            {limit && (
              <>
                <span className={styles.of}> of {limit.of}</span>
                <span
                  className={styles.meter}
                  data-level={limit.used >= 1 ? 'full' : limit.used >= 0.75 ? 'near' : undefined}
                  role="img"
                  aria-label={`${Math.round(limit.used * 100)}% used`}
                >
                  <span style={{ width: `${Math.min(1, limit.used) * 100}%` }} />
                </span>
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The same five columns on every page: name, value, who or where, status and time. */
export function ItemList({
  label,
  columns,
  withoutStatus,
  before,
  after,
  children,
}: {
  label: string;
  /** Leave these out in a short list, where each name says what the row holds. */
  columns?: readonly [string, string, string, string, string];
  /** For a list where nothing waits. Its values get the room. */
  withoutStatus?: boolean;
  before?: ReactNode;
  after?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.list} data-without-status={withoutStatus || undefined}>
      {before}
      {columns && (
        <div className={styles.columns} aria-hidden="true">
          {columns.map((column) => (
            <span key={column}>{column}</span>
          ))}
        </div>
      )}
      <ul aria-label={label}>{children}</ul>
      {after}
    </div>
  );
}

export interface ItemRowProps {
  name: string;
  /** The number that people use to point at this, such as #5. */
  reference?: string;
  /** Says why this row is new for the person reading. It shows as an amber square. */
  mark?: string;
  /** An icon that says what kind of thing this is, or the depth of a nested row. */
  icon?: ReactNode;
  depth?: number;
  /** The real value. A quiet value says that there is none. */
  value: string;
  quiet?: boolean;
  who?: string;
  whoTitle?: string;
  status?: ItemStatus;
  /** A list without a status can say two facts, such as the branch and the person. */
  second?: string;
  time?: string;
  href?: string;
  onNavigate?: () => void;
  onOpen?: () => void;
  /** Details open under the row that was pressed. */
  open?: boolean;
  current?: boolean;
  active?: boolean;
  id?: string;
  /** A checkbox before the row, on a list whose rows can be picked. */
  select?: ReactNode;
  /** Actions on the row itself, behind one button at its end. */
  menu?: ReactNode;
  /** A small picture of the value, such as one block for each check. */
  bar?: ReactNode;
  /** One quiet line under the row, such as a link to an earlier version of it. */
  note?: ReactNode;
  /** The path of a folder that takes dropped files. */
  folder?: string;
  children?: ReactNode;
}

export function ItemRow({
  name,
  reference,
  mark,
  icon,
  depth = 0,
  value,
  quiet,
  who,
  whoTitle,
  status,
  second,
  time,
  href,
  onNavigate,
  onOpen,
  open,
  current,
  active,
  id,
  select,
  menu,
  bar,
  note,
  folder,
  children,
}: ItemRowProps) {
  const known = !!time && Number.isFinite(Date.parse(time));
  const cells = (
    <>
      <span
        className={styles.name}
        title={name}
        style={depth ? { paddingInlineStart: depth * 20 } : undefined}
      >
        {icon}
        {name}
        {reference && ' '}
        {reference && <span className={styles.reference}>{reference}</span>}
        {mark && <span className={styles.mark} role="img" aria-label={mark} title={mark} />}
      </span>{' '}
      <span className={`${styles.value} ${quiet ? styles.quiet : ''}`} title={value}>
        {value}
        {bar}
      </span>{' '}
      <span className={styles.who} title={whoTitle ?? who}>
        {who}
      </span>{' '}
      <span className={styles.statusCell}>
        {status ? (
          <StatusLabel status={status} />
        ) : (
          second && (
            <span className={styles.second} title={second}>
              {second}
            </span>
          )
        )}
      </span>{' '}
      <span className={styles.time}>{known && <When at={time} />}</span>
    </>
  );
  const shared = {
    className: styles.row,
    'data-active': active || undefined,
    'data-item-id': id,
    'aria-current': current || undefined,
  };
  return (
    <li
      data-select={select ? true : undefined}
      data-menu={menu ? true : undefined}
      data-folder={folder}
    >
      {select}
      {href ? (
        <Link {...shared} href={href} prefetch={false} draggable={false} onNavigate={onNavigate}>
          {cells}
        </Link>
      ) : onOpen ? (
        <button {...shared} type="button" aria-expanded={open} onClick={onOpen}>
          {cells}
        </button>
      ) : (
        <div {...shared}>{cells}</div>
      )}
      {menu && <div className={styles.menu}>{menu}</div>}
      {note ? <div className={styles.note}>{note}</div> : null}
      {open && children ? <div className={styles.details}>{children}</div> : null}
    </li>
  );
}
