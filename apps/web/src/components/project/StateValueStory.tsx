import Link from 'next/link';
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
  raiseHref,
  ...story
}: Pick<
  ComponentProps<typeof ValueStory>,
  'repositoryPath' | 'returnTo' | 'rule' | 'flush' | 'drafted'
> & {
  head: ApiCommit;
  path: string;
  readParent: (hash: string, projectId: string) => Promise<ApiCommit>;
  onHistory?: () => void;
  /** The form for an issue about this value, for people who can write one. */
  raiseHref?: string;
}) {
  const { data, error, refetch } = useStateOrigin(head, path, readParent);
  const history = (onHistory || raiseHref) && (
    <>
      {onHistory && (
        <button type="button" onClick={onHistory}>
          Field history
        </button>
      )}
      {raiseHref && <Link href={raiseHref}>Raise an issue</Link>}
    </>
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
