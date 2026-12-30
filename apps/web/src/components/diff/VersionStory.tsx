import type { ReactNode } from 'react';
import { SidesStory, StoryPending } from '@/components/changes/SidesStory';
import { StoryRow } from '@/components/changes/ValueStory';
import { revisionLabel } from '@/domain/history/historySearch';
import { useVersionOrigins } from '@/hooks/projects/useChangeOrigins';
import type { ApiCommit } from '@/types/api';

/** Where a field comes from in the two versions that History compares. */
export function VersionStory({
  before,
  after,
  path,
  beforePath = path,
  kind,
  repositoryPath,
  returnTo,
  children,
}: {
  before: ApiCommit | null;
  after: ApiCommit;
  path: string;
  /** Where a moved or renamed item was. */
  beforePath?: string;
  kind: 'added' | 'edited' | 'removed';
  repositoryPath?: string;
  returnTo?: string;
  /** Actions of the view that shows the card. */
  children?: ReactNode;
}) {
  const { data, error, refetch } = useVersionOrigins(
    before && kind !== 'added' ? { head: before, path: beforePath } : undefined,
    { head: after, path }
  );
  if (!data)
    return (
      <StoryPending flush error={error} onRetry={refetch}>
        {children}
      </StoryPending>
    );
  return (
    <SidesStory
      flush
      projectId={after.project_id}
      repositoryPath={repositoryPath}
      returnTo={returnTo}
      before={{
        name: before ? revisionLabel(before) : 'Before',
        origin: data.before,
        missing: 'Not there yet',
      }}
      after={{ name: revisionLabel(after), origin: data.after, missing: 'Not there' }}
      rows={
        <StoryRow name="Path">
          <span>
            {beforePath !== path && (
              <>
                <code>{beforePath}</code> to{' '}
              </>
            )}
            <code>{path}</code>
          </span>
        </StoryRow>
      }
    >
      {children}
    </SidesStory>
  );
}
