import {
  Check,
  CircleAlert,
  ExternalLink,
  FileText,
  Globe,
  type LucideIcon,
  MessageSquare,
  Sparkles,
} from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './SourceBox.module.css';

export type SourceKind = 'file' | 'web' | 'chat';

const icons: Record<SourceKind, LucideIcon> = { file: FileText, web: Globe, chat: MessageSquare };

/**
 * The exact words that led to a change, and where they are. The same box serves every kind of
 * source. An AI's explanation stays apart from the original words and is labelled as AI.
 */
export function SourceBox({
  kind,
  name,
  open,
  before,
  quote,
  after,
  check,
  note,
  children,
}: {
  kind: SourceKind;
  name: string;
  open?: { href: string; label: string };
  before?: string;
  quote: string;
  after?: string;
  /** What T3X checked by itself. It never says that the words justify the change. */
  check?: { found: boolean; text: string };
  note?: string;
  /** Who reported the source, and the person's confirmation. */
  children?: ReactNode;
}) {
  const Icon = icons[kind];
  return (
    <figure className={styles.box}>
      <figcaption className={styles.head}>
        <Icon size={16} aria-hidden="true" />
        <strong>{name}</strong>
        {open && (
          <a href={open.href} target="_blank" rel="noopener noreferrer nofollow" title={open.href}>
            {open.label}
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        )}
      </figcaption>
      <blockquote className={styles.quote}>
        {before && `${before} `}
        <mark>{quote}</mark>
        {after && ` ${after}`}
      </blockquote>
      {check && (
        <p className={styles.check} data-found={check.found || undefined}>
          {check.found ? (
            <Check size={16} aria-hidden="true" />
          ) : (
            <CircleAlert size={16} aria-hidden="true" />
          )}
          {check.text}
        </p>
      )}
      {note && (
        <div className={styles.note}>
          <p>
            <Sparkles size={16} aria-hidden="true" />
            AI note, not part of the source
          </p>
          <p>{note}</p>
        </div>
      )}
      {children && <div className={styles.foot}>{children}</div>}
    </figure>
  );
}
