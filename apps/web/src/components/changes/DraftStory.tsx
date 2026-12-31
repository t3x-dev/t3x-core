import { type ReactNode, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useBranchOrigin } from '@/hooks/projects/useChangeOrigins';
import { useRuleOrigin } from '@/hooks/schemas/useRuleOrigin';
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

/** Who wrote what a branch holds at one place: a value, or a rule of its schema. */
function useBranchStory(base: DraftBase | undefined, path: string) {
  const value = useBranchOrigin(base?.aboutRule ? undefined : base, path);
  const rule = useRuleOrigin(
    base?.aboutRule ? { project_id: base.projectId, hash: base.head } : undefined,
    path
  );
  const origin = base?.aboutRule ? rule : value;
  return { origin, story: useValueStory(base ?? { projectId: '' }, origin.data ?? undefined) };
}

function BranchRow({
  branch,
  missing,
  origin,
  story,
}: ReturnType<typeof useBranchStory> & { branch: string; missing?: boolean }) {
  if (missing || origin.data)
    return (
      <SideRow
        name={branch}
        origin={origin.data ?? undefined}
        missing="Not there yet"
        story={story}
      />
    );
  return (
    <StoryRow name={branch}>
      {origin.error ? (
        <StoryUnread onRetry={origin.refetch} />
      ) : (
        <Skeleton className="h-5" aria-busy="true" />
      )}
    </StoryRow>
  );
}

/** The card of a change that is not committed yet: its words, its author and what it replaces. */
export function DraftStory({
  base,
  proposed,
  path,
  beforePath,
  added,
  removed,
  words,
  after,
  children,
}: {
  /** Leave this out where no branch holds the earlier version. */
  base?: DraftBase;
  /** The branch that already holds the change, such as the source of a pull request. */
  proposed?: DraftBase;
  path: string;
  /** Where a moved or renamed item was. */
  beforePath?: string;
  added?: boolean;
  removed?: boolean;
  /** The new value, to hold against the schema. Undefined when it was removed. */
  after: unknown;
  words?: DraftWords;
  /** What only this view knows about the change. */
  children?: ReactNode;
}) {
  const before = useBranchStory(added ? undefined : base, beforePath ?? path);
  const branch = useBranchStory(removed ? undefined : proposed, path);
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
      {base && <BranchRow branch={base.branch} missing={added} {...before} />}
      {proposed && !removed && <BranchRow branch={proposed.branch} {...branch} />}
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
      <StoryRule story={before.story?.rule ? before.story : branch.story} value={after} />
      {children}
    </StoryCard>
  );
}
