import { type ReactNode, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useBranchOrigin } from '@/hooks/projects/useChangeOrigins';
import { SideRow, StoryUnread } from './SidesStory';
import { StoryCard, type StoryPlace, StoryRow, StoryRule, useValueStory } from './ValueStory';

/** The version that a draft would change. */
export interface DraftBase extends StoryPlace {
  /** The commit that the draft started from. */
  head: string;
  branch: string;
}

/** The words behind an edit, and who wrote it. */
export interface DraftWords {
  source?: ReactNode;
  author?: ReactNode;
}

/** The card of a change that is not committed yet: its words, its author and what it replaces. */
export function DraftStory({
  base,
  path,
  beforePath,
  added,
  words,
  children,
}: {
  /** Leave this out where the branch holds no such value, such as a Schema. */
  base?: DraftBase;
  path: string;
  /** Where a moved or renamed item was. */
  beforePath?: string;
  added?: boolean;
  words?: DraftWords;
  /** What only this view knows about the change. */
  children?: ReactNode;
}) {
  const origin = useBranchOrigin(added ? undefined : base, beforePath ?? path);
  const story = useValueStory(base ?? { projectId: '' }, origin.data ?? undefined);
  const [copied, setCopied] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(path);
      setCopied('Path copied');
    } catch {
      setCopied('Could not copy. Select the path instead.');
    }
  }
  return (
    <StoryCard flush source={words?.source}>
      {base &&
        (added || origin.data ? (
          <SideRow
            name={base.branch}
            origin={origin.data ?? undefined}
            missing="Not there yet"
            story={story}
          />
        ) : (
          <StoryRow name={base.branch}>
            {origin.error ? (
              <StoryUnread onRetry={origin.refetch} />
            ) : (
              <Skeleton className="h-5" aria-busy="true" />
            )}
          </StoryRow>
        ))}
      {words?.author && <StoryRow name="Draft">{words.author}</StoryRow>}
      <StoryRow name="Path">
        <span>
          {beforePath !== undefined && (
            <>
              <code>{beforePath}</code> to{' '}
            </>
          )}
          <code>{path || '(root)'}</code>{' '}
          {path && (
            <button type="button" onClick={() => void copy()}>
              Copy
            </button>
          )}{' '}
          <output>{copied}</output>
        </span>
      </StoryRow>
      <StoryRule story={story} />
      {children}
    </StoryCard>
  );
}
