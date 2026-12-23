'use client';

import { ChevronRight, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useId } from 'react';
import s from './RepositoryStart.module.css';

/** The destination stays available without having to open the explanation. */
export function StartChoice({
  icon: Icon,
  title,
  detail,
  children,
  action,
  href,
  primary,
  control,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  children: ReactNode;
  action?: string;
  href?: string;
  primary?: boolean;
  control?: ReactNode;
}) {
  const id = useId();
  return (
    <div className={s.choice}>
      <details
        name="repository-start"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }}
      >
        <summary id={id}>
          <ChevronRight className={s.caret} size={15} aria-hidden="true" />
          <Icon size={18} aria-hidden="true" />
          <strong>{title}</strong>
          {detail && <span>{detail}</span>}
        </summary>
        {typeof children === 'string' ? <p>{children}</p> : children}
      </details>
      {control}
      {href && action && (
        <Link
          prefetch={false}
          href={href}
          className={primary ? s.primary : undefined}
          aria-describedby={id}
        >
          {action}
        </Link>
      )}
    </div>
  );
}

export function StartRow({
  icon: Icon,
  title,
  detail,
  children,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  children?: ReactNode;
}) {
  return (
    <div className={s.row}>
      <Icon size={17} aria-hidden="true" />
      <h2>{title}</h2>
      {detail && <span>{detail}</span>}
      {children && <div>{children}</div>}
    </div>
  );
}
