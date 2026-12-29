import { History } from 'lucide-react';
import type { ComponentProps } from 'react';
import { ValueStory } from '@/components/changes/ValueStory';
import { Skeleton } from '@/components/ui/skeleton';
import { useStateOrigin } from '@/hooks/projects/useChangeOrigins';
import type { ApiCommit } from '@/types/api';

/** The story of the value a person selected in State. */
export function StateValueStory({
  head,
  path,
  readParent,
  onHistory,
  ...story
}: Pick<ComponentProps<typeof ValueStory>, 'repositoryPath' | 'returnTo' | 'rule'> & {
  head: ApiCommit;
  path: string;
  readParent: (hash: string, projectId: string) => Promise<ApiCommit>;
  onHistory: () => void;
}) {
  const { data, error, refetch } = useStateOrigin(head, path, readParent);
  const history = (
    <p>
      <History aria-hidden="true" size={14} />
      <button type="button" onClick={onHistory}>
        Field history
      </button>
    </p>
  );
  if (data)
    return (
      <ValueStory {...story} projectId={head.project_id} origin={data}>
        {history}
      </ValueStory>
    );
  if (!error) return <Skeleton className="h-24" />;
  return (
    <>
      <p role="alert">
        Could not read where this comes from.{' '}
        <button type="button" onClick={refetch}>
          Try again
        </button>
      </p>
      {history}
    </>
  );
}
