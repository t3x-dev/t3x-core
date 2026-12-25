import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { StateArtifactContent } from '@/components/project/StateArtifactContent';
import { Button } from '@/components/ui/button';
import { shortHash } from '@/domain/format/formatters';
import { commitStructureHref } from '@/domain/project/objectLocation';
import { getCanonicalRepositoryPath } from '@/domain/project/repoPath';
import { buildCanonicalStateYaml } from '@/domain/project/stateViewModel';
import { useCommitByHash } from '@/hooks/commits/useCommitByHash';
import { useCommittedSchema } from '@/hooks/commits/useCommittedSchema';
import type { ApiCommit } from '@/types/api';
import { WorkspaceToolFrame } from './WorkspaceToolFrame';

// Open and restored tabs pin the commit. Repository metadata follows the same
// current project as the State dialog, even if it loads after the tab opens.
export const ShareCardRepository = createContext<{ name: string; description?: string } | null>(
  null
);

interface ShareProps {
  projectId: string;
  branch: string;
  historyDigest?: string;
  baseDigest?: string | null;
  loading: boolean;
  error?: string | null;
  hidden: boolean;
  onHistory: () => void;
  onRetry: () => void;
}

/** Pin the first loaded Draft base until the tab closes or History explicitly replaces it. */
export function WorkspaceShareCard({
  projectId,
  branch,
  historyDigest,
  baseDigest,
  loading,
  error,
  hidden,
  onHistory,
  onRetry,
}: ShareProps) {
  const [base, setBase] = useState<string | null>();
  if (base === undefined && !historyDigest && !loading && !error && baseDigest !== undefined)
    setBase(baseDigest);
  const digest = historyDigest ?? base;
  if (!digest)
    return (
      <WorkspaceToolFrame title="Share card" identity={branch} hidden={hidden}>
        <div className="space-y-3 p-4">
          {base === null ? (
            <p>No base commit. Choose a version from History.</p>
          ) : loading ? (
            <output>Loading Draft base…</output>
          ) : (
            <>
              <p role="alert">{error || 'Draft base unavailable.'}</p>
              <Button size="sm" variant="outline" onClick={onRetry}>
                Retry
              </Button>
            </>
          )}
          <Button size="sm" variant="outline" onClick={onHistory}>
            Choose from History
          </Button>
        </div>
      </WorkspaceToolFrame>
    );
  return (
    <PinnedShareCard
      projectId={projectId}
      branch={branch}
      digest={digest}
      hidden={hidden}
      source={historyDigest ? 'History' : 'Draft base'}
    />
  );
}

type PinnedProps = Pick<ShareProps, 'projectId' | 'branch' | 'hidden'> & {
  digest: string;
  source: string;
  cardLabels?: boolean;
};

export function PinnedShareCard(props: PinnedProps) {
  const [attempt, retry] = useState(0);
  return (
    <CommittedCard
      {...props}
      key={JSON.stringify([props.projectId, props.digest, attempt])}
      onRetry={() => retry((n) => n + 1)}
    />
  );
}

function CommittedCard({
  projectId,
  branch,
  digest,
  source,
  cardLabels,
  hidden,
  onRetry,
}: PinnedProps & Pick<ShareProps, 'onRetry'>) {
  const repositoryPath = getCanonicalRepositoryPath(usePathname());
  const repository = useContext(ShareCardRepository);
  const { loadCommit } = useCommitByHash();
  const schema = useCommittedSchema(projectId, digest);
  const [commit, setCommit] = useState<ApiCommit>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let active = true;
    void loadCommit(digest, projectId)
      .then((next) => {
        if (!active) return;
        if (next.project_id !== projectId || next.hash !== digest || !next.content)
          throw new Error('Commit does not match the selected version.');
        setCommit(next);
      })
      .catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : 'Committed data unavailable.');
      });
    return () => {
      active = false;
    };
  }, [loadCommit, digest, projectId]);
  const yaml = useMemo(() => (commit ? buildCanonicalStateYaml(commit.content) : ''), [commit]);
  const identity = (
    <>
      {branch} · <code title={digest}>{shortHash(digest)}</code> · {source}
    </>
  );
  const unavailable = error || schema.error;
  if (unavailable || !commit || schema.loading)
    return (
      <WorkspaceToolFrame
        title="Share card"
        hidden={hidden}
        identity={identity}
        secondary={
          <Button disabled variant="outline" size="sm">
            {cardLabels ? 'Download card' : 'Export'}
          </Button>
        }
        primary={
          <Button disabled size="sm">
            {cardLabels ? 'Copy card link' : 'Copy version link'}
          </Button>
        }
      >
        <div className="space-y-3 p-4">
          {unavailable ? (
            <>
              <p role="alert">{unavailable}</p>
              <Button size="sm" variant="outline" onClick={onRetry}>
                Retry
              </Button>
            </>
          ) : (
            <output>Loading committed version…</output>
          )}
        </div>
      </WorkspaceToolFrame>
    );
  return (
    <StateArtifactContent
      primaryCopy
      cardLabels={cardLabels}
      projectId={projectId}
      projectName={repository?.name || repositoryPath?.split('/').at(-1) || projectId}
      projectDescription={repository?.description}
      commitDigest={digest}
      schemaBindings={schema.snapshot?.bindings}
      structureYaml={yaml}
      href={commitStructureHref(repositoryPath, commit, true)}
    >
      {({ copy, exportMenu, feedback, preview }) => (
        <WorkspaceToolFrame
          title="Share card"
          identity={identity}
          hidden={hidden}
          secondary={exportMenu}
          primary={copy}
          feedback={
            cardLabels ? (
              <div className="text-right">{feedback ?? 'Recipients need repository access.'}</div>
            ) : (
              feedback
            )
          }
        >
          {preview}
        </WorkspaceToolFrame>
      )}
    </StateArtifactContent>
  );
}
