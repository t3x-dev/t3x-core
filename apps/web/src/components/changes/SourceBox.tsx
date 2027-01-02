import type { KeptWords } from '@t3x-dev/api-client';
import {
  Check,
  CircleAlert,
  ExternalLink,
  FileText,
  Globe,
  type LucideIcon,
  MessageCircle,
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
  comment: MessageCircle,
};

const kept: Record<KeptWords, string> = {
  same: 'Same words as in the commit',
  changed: 'Changed after the commit',
  missing: 'Words missing',
};

/** Whether the words are still the ones that were saved with the commit. */
export function KeptWordsTag({ words }: { words: KeptWords }) {
  const Icon = words === 'same' ? Check : CircleAlert;
  return (
    <span className={styles.kept} data-words={words}>
      <Icon size={14} aria-hidden="true" />
      {kept[words]}
    </span>
  );
}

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
  words,
  open,
  panel,
  children,
}: {
  kind: SourceDescription['kind'];
  name: string;
  /** In the panel, the name itself opens the original. */
  open?: SourceDescription['open'];
  before?: string;
  /** Left out when T3X recorded only the reason of the AI. */
  quote?: string;
  after?: string;
  note?: string;
  /** Only for a committed change whose words T3X kept. */
  words?: KeptWords;
  /** The words lead in large type, for the side panel of a value card. */
  panel?: boolean;
  children?: ReactNode;
}) {
  const Icon = icons[kind];
  const quoted = quote && (
    <blockquote className={styles.quote}>
      {before && `${before} `}
      <mark>{quote}</mark>
      {after && ` ${after}`}
    </blockquote>
  );
  // The words, then one line about where they are, then what the AI made of them.
  if (panel)
    return (
      <figure className={styles.box} data-panel>
        {quoted}
        <figcaption className={styles.head}>
          <Icon size={16} aria-hidden="true" />
          {open ? <SourceLink href={open.href}>{name}</SourceLink> : <span>{name}</span>}
          {children}
          {words && <KeptWordsTag words={words} />}
        </figcaption>
        {note && (
          <p className={styles.note} title="Not part of the source">
            <Sparkles size={16} aria-hidden="true" />
            <span>
              <span className={styles.ai}>AI note</span> {note}
            </span>
          </p>
        )}
      </figure>
    );
  return (
    <figure className={styles.box}>
      <figcaption className={styles.head}>
        <Icon size={16} aria-hidden="true" />
        <strong>{name}</strong>
      </figcaption>
      {quoted}
      {note && (
        <div className={styles.note}>
          <p>
            <Sparkles size={16} aria-hidden="true" />
            AI note, not part of the source
          </p>
          <p>{note}</p>
        </div>
      )}
      {(children || words) && (
        <div className={styles.foot}>
          {children}
          {words && <KeptWordsTag words={words} />}
        </div>
      )}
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
      <p
        title={
          verifiedBy
            ? undefined
            : 'T3X cannot verify an outside source. A person needs to check it.'
        }
      >
        {verifiedBy ? `Verified by ${verifiedBy}` : 'Not verified yet'}
        {fact && `. ${fact}`}
      </p>
      {open && <SourceLink href={open.href}>{open.label}</SourceLink>}
      {!verifiedBy && children}
    </>
  );
}
