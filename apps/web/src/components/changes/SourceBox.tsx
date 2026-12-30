import {
  ExternalLink,
  FileText,
  Globe,
  type LucideIcon,
  MessageSquare,
  Sparkles,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { SourceDescription } from '@/domain/workspaces/reportedSource';
import styles from './SourceBox.module.css';

const icons: Record<SourceDescription['kind'], LucideIcon> = {
  file: FileText,
  web: Globe,
  chat: MessageSquare,
};

/** Opens the original beside T3X, so the change stays on screen. */
export function SourceLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      className={styles.link}
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      title={href}
    >
      {children}
      <ExternalLink size={12} aria-hidden="true" />
    </a>
  );
}

/**
 * The exact words that led to a change, and where they are. The same box serves every kind of
 * source. An AI's explanation stays apart from the original words and is labelled as AI.
 */
export function SourceBox({
  kind,
  name,
  before,
  quote,
  after,
  note,
  panel,
  children,
}: {
  kind: SourceDescription['kind'];
  name: string;
  before?: string;
  quote: string;
  after?: string;
  note?: string;
  /** The words lead in large type, for the side panel of a value card. */
  panel?: boolean;
  children?: ReactNode;
}) {
  const Icon = icons[kind];
  const head = (
    <figcaption className={styles.head}>
      <Icon size={16} aria-hidden="true" />
      <strong>{name}</strong>
    </figcaption>
  );
  return (
    <figure className={styles.box} data-panel={panel || undefined}>
      {!panel && head}
      <blockquote className={styles.quote}>
        {before && `${before} `}
        <mark>{quote}</mark>
        {after && ` ${after}`}
      </blockquote>
      {panel && head}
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

/** T3X cannot judge an outside source or a file. Say so once, plainly, next to the original. */
export function SourceStatement({
  open,
  fact,
  verifiedBy,
  children,
}: Pick<SourceDescription, 'open' | 'fact'> & {
  verifiedBy?: string;
  /** The button that records a person's check. */
  children?: ReactNode;
}) {
  return (
    <>
      <p>
        {verifiedBy
          ? `Verified by ${verifiedBy}.`
          : 'T3X cannot verify this source. A person needs to check it.'}
        {fact && ` ${fact}`}
      </p>
      {open && <SourceLink href={open.href}>{open.label}</SourceLink>}
      {!verifiedBy && children}
    </>
  );
}
