import type { ComponentProps, FormEvent, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import palette from '@/styles/management-palette.module.css';
import styles from './SettingsList.module.css';

/** One heading, at most a few actions on its right, and one list. */
export function SettingsGroup({
  title,
  main = false,
  action,
  children,
}: {
  title: string;
  /** The first heading of a page names that page. */
  main?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  const Heading = main ? 'h1' : 'h2';
  return (
    <section className={styles.group} aria-label={title}>
      <div className={styles.head}>
        <Heading>{title}</Heading>
        {action && <div className={styles.actions}>{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** `facts` is a name and its value. `summary` has no icons. */
export function SettingsList({
  label,
  columns,
  children,
}: {
  label: string;
  columns?: 'facts' | 'summary';
  children: ReactNode;
}) {
  return (
    <ul className={styles.list} aria-label={label} data-columns={columns}>
      {children}
    </ul>
  );
}

export type Tone = 'good' | 'wait' | 'bad';

export function SettingsRow({
  icon,
  name,
  detail,
  title,
  used,
  status,
  tone,
  action,
  children,
}: {
  icon?: ReactNode;
  name: ReactNode;
  detail?: ReactNode;
  /** The whole detail, for one that can be cut. */
  title?: string;
  /** How much of a limit is used, from 0 to 1. */
  used?: number;
  status?: ReactNode;
  tone?: Tone;
  action?: ReactNode;
  /** Shown under the row, on request. */
  children?: ReactNode;
}) {
  return (
    <li>
      <div className={styles.row}>
        {icon && <span className={styles.icon}>{icon}</span>}
        <span className={styles.name} title={typeof name === 'string' ? name : undefined}>
          {name}
        </span>
        <span
          className={styles.detail}
          title={title ?? (typeof detail === 'string' ? detail : undefined)}
        >
          {detail}
          {used !== undefined && <Meter used={used} />}
        </span>
        <span className={styles.status} data-tone={status ? tone : undefined}>
          {status}
        </span>
        <span className={styles.action}>{action}</span>
      </div>
      {children && <div className={styles.more}>{children}</div>}
    </li>
  );
}

function Meter({ used }: { used: number }) {
  return (
    <span
      className={styles.meter}
      data-level={used >= 1 ? 'full' : used >= 0.75 ? 'near' : undefined}
      role="img"
      aria-label={`${Math.round(used * 100)}% used`}
    >
      <span style={{ width: `${Math.min(1, used) * 100}%` }} />
    </span>
  );
}

export function IconTile({ children }: { children: ReactNode }) {
  return (
    <span className={styles.tile} aria-hidden="true">
      {children}
    </span>
  );
}

/** What stands in place of a list: loading, empty, or an error with a way to try again. */
export function SettingsNote({
  children,
  retry,
  error = false,
}: {
  children: ReactNode;
  retry?: () => void;
  error?: boolean;
}) {
  return (
    <div className={styles.note} role={error ? 'alert' : 'status'}>
      {children}
      {retry && (
        <Button type="button" size="sm" variant="outline" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function RowButton(props: ComponentProps<typeof Button>) {
  return <Button type="button" variant="outline" size="sm" {...props} />;
}

export interface RowMenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export function RowMenu({
  label,
  items,
  disabled,
}: {
  /** What the menu is for, such as "Manage Build server". */
  label: string;
  items: readonly RowMenuItem[];
  disabled?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <RowButton aria-label={label} disabled={disabled}>
          Manage
        </RowButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={palette.scope}>
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            disabled={item.disabled}
            className={
              item.danger ? 'text-[var(--status-error)] focus:text-[var(--status-error)]' : ''
            }
            onSelect={item.onSelect}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One small form for every change that needs more than one press. */
export function SettingsDialog({
  title,
  description,
  submit,
  danger = false,
  busy = false,
  disabled = false,
  error,
  onSubmit,
  onClose,
  closeLabel = 'Cancel',
  children,
}: {
  title: string;
  description?: ReactNode;
  /** Leave out the submit label once there is nothing left to send. */
  submit?: string;
  /** The submit button removes something. */
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  error?: ReactNode;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  closeLabel?: string;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={`${palette.scope} max-h-[85dvh] overflow-y-auto`}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={description ? undefined : 'sr-only'}>
            {description ?? title}
          </DialogDescription>
        </DialogHeader>
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit?.(event);
          }}
        >
          {children}
          {error && <p role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              {closeLabel}
            </Button>
            {submit && (
              <Button
                type="submit"
                variant={danger ? 'destructive' : 'default'}
                disabled={busy || disabled}
              >
                {submit}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SettingsField({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: every use puts one control inside
    <label>
      {label}
      {children}
    </label>
  );
}

export function SettingsSelect({ className, ...props }: ComponentProps<'select'>) {
  return <select className={className ?? styles.select} {...props} />;
}
