import type { LucideIcon } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { cn } from '@/utils/cn';

export interface SegmentedControlItem<T extends string> {
  dataIntroTarget?: string;
  icon?: LucideIcon;
  label: string;
  /** How many things this choice shows. */
  count?: number;
  disabled?: boolean;
  /** Why it cannot be chosen. */
  title?: string;
  value: T;
}

/** The arrow keys, Home and End choose, as in every list of tabs. */
function moveChoice(event: KeyboardEvent<HTMLDivElement>) {
  const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:enabled')];
  const index = tabs.indexOf(event.target as HTMLButtonElement);
  const next = {
    ArrowLeft: index - 1,
    ArrowRight: index + 1,
    Home: 0,
    End: tabs.length - 1,
  }[event.key];
  if (index < 0 || next === undefined) return;
  event.preventDefault();
  const tab = tabs[(next + tabs.length) % tabs.length];
  tab?.focus();
  tab?.click();
}

/** A small choice inside a card or a form. For the parts of a page, use Tabs. */
export function SegmentedControl<T extends string>({
  ariaLabel,
  className,
  controlsPrefix,
  idPrefix,
  itemClassName,
  items,
  onValueChange,
  value,
}: {
  ariaLabel: string;
  className?: string;
  controlsPrefix?: string;
  idPrefix?: string;
  itemClassName?: string;
  items: Array<SegmentedControlItem<T>>;
  onValueChange: (value: T) => void;
  value: T;
}) {
  return (
    <div
      aria-label={ariaLabel}
      className={cn(
        'inline-flex h-7 min-w-0 items-stretch gap-[3px] rounded-xs border border-[var(--stroke-default)] bg-[var(--surface-app)] p-[1.5px]',
        className
      )}
      onKeyDown={moveChoice}
      role="tablist"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const selected = item.value === value;
        return (
          <button
            aria-controls={controlsPrefix ? `${controlsPrefix}${item.value}` : undefined}
            aria-selected={selected}
            className={cn(
              'inline-flex min-w-[96px] flex-1 items-center justify-center gap-1.5 rounded-xs border px-4 text-xs font-medium outline-none disabled:pointer-events-none disabled:opacity-50 transition-[background-color,border-color,color] focus-visible:border-[var(--accent-commit)] focus-visible:ring-2 focus-visible:ring-[var(--accent-commit)]/10',
              selected
                ? 'border-[var(--stroke-divider)] bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-panel)] hover:text-[var(--text-primary)]',
              itemClassName
            )}
            data-intro-target={item.dataIntroTarget}
            disabled={item.disabled}
            title={item.title}
            key={item.value}
            id={idPrefix ? `${idPrefix}${item.value}` : undefined}
            onClick={() => onValueChange(item.value)}
            role="tab"
            tabIndex={selected ? 0 : -1}
            type="button"
          >
            {Icon ? <Icon aria-hidden="true" className="size-4" /> : null}
            {item.label}{' '}
            {item.count === undefined ? null : (
              <span className="font-normal text-[var(--text-secondary)]">{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
