import { Check, ChevronDown, Copy, type LucideIcon } from 'lucide-react';
import {
  type ComponentProps,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import rows from '@/components/changes/ChangeRow.module.css';
import { Button } from '@/components/ui/button';
import { useClipboard } from '@/hooks/shared/useClipboard';
import styles from './ShareRow.module.css';

export function ShareCard({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={styles.card} aria-labelledby={id}>
      <h3 id={id} className={styles.title}>
        {title}
      </h3>
      <ul className={rows.rows}>{children}</ul>
    </section>
  );
}

/** One thing a person can do: what it is, how it stands, and one button. The rest opens. */
export function ShareRow({
  icon: Icon,
  name,
  brief,
  action,
  open,
  onToggle,
  children,
}: {
  icon: LucideIcon | ReactElement;
  name: ReactNode;
  brief: ReactNode;
  action?: ReactNode;
  open?: boolean;
  /** Leave it out for a row that has nothing more to say. */
  onToggle?: () => void;
  children?: ReactNode;
}) {
  const briefId = useId();
  const row = useRef<HTMLLIElement>(null);
  // Show as much of the opened row as fits.
  useEffect(() => {
    if (open) void row.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open]);
  return (
    <li ref={row} className={rows.row}>
      <div className={styles.line}>
        {isValidElement(Icon) ? Icon : <Icon size={18} aria-hidden="true" />}
        <div className={styles.text}>
          {onToggle ? (
            <button
              type="button"
              className={styles.name}
              aria-expanded={open}
              aria-describedby={briefId}
              onClick={onToggle}
            >
              {name}
            </button>
          ) : (
            <span className={styles.name}>{name}</span>
          )}
          <span id={briefId} className={styles.brief}>
            {brief}
          </span>
        </div>
        <div className={styles.action}>{action}</div>
        {onToggle ? <ChevronDown size={16} aria-hidden="true" /> : null}
      </div>
      {open && children ? (
        <div className={`${rows.details} ${styles.details}`}>{children}</div>
      ) : null}
    </li>
  );
}

export function RowAction(props: ComponentProps<typeof Button>) {
  return <Button type="button" size="sm" variant="outline" {...props} />;
}

/** Copies on press and says so. `onFail` can open the text for the person to select. */
export function CopyAction({
  label = 'Copy',
  name,
  value,
  onFail,
}: {
  label?: string;
  /** What is copied, for people who hear the button. */
  name: string;
  value: string | undefined;
  onFail: () => void;
}) {
  const { copy } = useClipboard();
  const [copied, setCopied] = useState(false);
  return (
    <>
      <RowAction
        aria-label={name}
        disabled={value === undefined}
        onClick={async () => {
          const ok = value !== undefined && (await copy(value));
          setCopied(ok);
          if (!ok) onFail();
        }}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? 'Copied' : label}
      </RowAction>
      {copied ? <output className="sr-only">Copied.</output> : null}
    </>
  );
}
