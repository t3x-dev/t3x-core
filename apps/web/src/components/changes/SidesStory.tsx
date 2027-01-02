import Link from 'next/link';
import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import type { ChangeOrigin } from '@/domain/project/changeOrigin';
import {
  hasSource,
  isTraced,
  StoryAuthor,
  StoryCard,
  type StoryPlace,
  StoryRow,
  StoryRule,
  StorySource,
  useValueStory,
  type ValueStoryFacts,
} from './ValueStory';
import styles from './ValueStory.module.css';

export interface StorySide {
  /** The branch or version that holds the value. */
  name: string;
  origin?: ChangeOrigin;
  /** Said when nothing on this side wrote the value. */
  missing: string;
}

/** One side of a change: who wrote its value, in which commit, and who merged it. */
export function SideRow({ name, origin, missing, story }: StorySide & { story?: ValueStoryFacts }) {
  return (
    <StoryRow name={name} label={`On ${name}`}>
      {story ? (
        <>
          <StoryAuthor story={story} />
          {story.approval && (
            <Link {...story.link} href={story.approval.href}>
              Merged {story.approval.by && `by ${story.approval.by} `}in pull request{' '}
              {story.approval.number}
            </Link>
          )}
        </>
      ) : (
        <p className={styles.quiet}>{origin ? 'Unchanged for more than 50 commits' : missing}</p>
      )}
    </StoryRow>
  );
}

/** Both sides of a change: who wrote each value, when, and what led to it. */
export function SidesStory({
  before,
  after,
  conflict,
  openInState,
  approved,
  chosen,
  flush,
  rows,
  children,
  ...place
}: StoryPlace & {
  before: StorySide;
  after: StorySide;
  /** Both sides changed the value, so both have a say. */
  conflict?: boolean;
  openInState?: boolean;
  /** A person approved the new value here, such as in a merged pull request. */
  approved?: boolean;
  /** What a person chose in place of the new value, to hold against the rule. */
  chosen?: { value: unknown };
  /** Fills an opened row, which already has a frame. */
  flush?: boolean;
  /** What only this view knows about the change. */
  rows?: ReactNode;
  /** Actions of the view that shows the card. */
  children?: ReactNode;
}) {
  const old = useValueStory(place, before.origin);
  const now = useValueStory(place, after.origin);
  const sides = [
    { ...before, story: old },
    { ...after, story: now },
  ];
  // The words behind the new value lead.
  const quoted = sides
    .toReversed()
    .filter(({ story, name }) => hasSource(story) && (conflict || name === after.name));
  const stateHref = openInState && (now?.stateHref ?? old?.stateHref);
  const ruled = now?.rule ? now : old;
  return (
    <StoryCard
      flush={flush}
      traced={approved ? hasSource(now) : isTraced(now)}
      source={
        quoted.length > 0 &&
        quoted.map(({ name, story }) => (
          <div key={name}>
            {quoted.length > 1 && <p className={styles.side}>{name}</p>}
            <StorySource projectId={place.projectId} story={story} />
          </div>
        ))
      }
      actions={
        (stateHref || children) && (
          <>
            {stateHref && (
              <Link prefetch={false} href={stateHref}>
                Open in State
              </Link>
            )}
            {children}
          </>
        )
      }
    >
      {sides.map((side) => (
        <SideRow key={side.name} {...side} />
      ))}
      {rows}
      <StoryRule
        story={ruled}
        value={chosen && ruled?.rule?.value !== undefined ? chosen.value : ruled?.rule?.value}
      />
    </StoryCard>
  );
}

export function StoryUnread({ onRetry }: { onRetry: () => void }) {
  return (
    <p className={styles.message} role="alert">
      Could not read where this comes from.{' '}
      <button type="button" onClick={onRetry}>
        Try again
      </button>
    </p>
  );
}

/** The same card while it reads, or when it could not. Its actions stay in reach. */
export function StoryPending({
  error,
  onRetry,
  flush,
  children,
}: {
  error: unknown;
  onRetry: () => void;
  flush?: boolean;
  children?: ReactNode;
}) {
  return (
    <StoryCard flush={flush} actions={children}>
      {error ? (
        <StoryUnread onRetry={onRetry} />
      ) : (
        <Skeleton className="my-3 h-24 bg-[var(--surface-panel)]" aria-busy="true" />
      )}
    </StoryCard>
  );
}
