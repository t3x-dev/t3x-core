import { usePathname } from 'next/navigation';
import { type ReactNode, useContext } from 'react';
import { DraftStory } from '@/components/changes/DraftStory';
import { ReportedSource } from '@/components/changes/ReportedSource';
import { channels, StoryBy } from '@/components/changes/ValueStory';
import { delegatedActorLabel } from '@/domain/composePresentation';
import { getCanonicalRepositoryPath } from '@/domain/project/repoPath';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { editsInPlace } from '@/domain/workspaces/changeEdits';
import { writtenReason } from '@/domain/workspaces/manualStaging';
import type { ProposalChange } from '@/domain/workspaces/proposalChanges';
import { lacksSource } from '@/domain/workspaces/reportedSource';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { ActionSources } from './ActionSources';
import { LiveActivity } from './ActivityCard';
import { LiveDraft } from './LiveDraft';

/** What led to a change in the draft, and the value it would replace. */
export function RowStory({
  row,
  saved,
  children,
}: {
  row: ProposalChange;
  /** An edit that is only on this device, or only proposed, has no recorded source yet. */
  saved: boolean;
  children?: ReactNode;
}) {
  const draft = useContext(LiveDraft);
  const activity = useContext(LiveActivity);
  const repositoryPath = getCanonicalRepositoryPath(usePathname());
  const projectId = draft?.candidate.projectId ?? '';
  const edits =
    saved && activity
      ? activity.actions
          .toSorted((a, b) => a.sequence - b.sequence)
          .map((action) => ({
            action,
            paths: activity.cards[action.actionId]?.map(
              ({ path }) => authoringSemanticPath(path) ?? path
            ),
          }))
      : [];
  const semantic = (path: string) => authoringSemanticPath(path) || path;
  const path = semantic(row.path);
  const action = editsInPlace(path, edits)[0]?.action;
  const verifier = action?.reportedSource?.confirmation?.actorId;
  const label = useActorLabel(
    [action?.actor?.id, action?.actor?.delegator?.id, verifier],
    projectId
  );
  const basis = draft?.view.basis;
  const reason = action && (writtenReason(action) || undefined);
  const quoted = !!action?.reportedSource || !!action?.generation;
  return (
    <DraftStory
      path={path}
      beforePath={row.beforePath === undefined ? undefined : semantic(row.beforePath)}
      added={row.kind === 'added'}
      base={
        basis?.refHead
          ? { projectId, repositoryPath, head: basis.refHead, branch: basis.refName, newTab: true }
          : undefined
      }
      words={
        action && {
          source: quoted && (
            <>
              {action.reportedSource && (
                <ReportedSource
                  panel
                  action={action}
                  projectId={projectId}
                  source={action.reportedSource}
                  note={reason}
                  verifiedBy={verifier && label(verifier)}
                />
              )}
              <ActionSources expanded projectId={projectId} action={action} />
            </>
          ),
          author: action.actor && (
            <>
              <StoryBy
                who={delegatedActorLabel(action.actor, label)}
                title={action.actor.id}
                how={channels[action.channel]}
                at={action.publishedAt}
              />
              {!quoted && reason && <p>{reason}</p>}
              {lacksSource(action, action.reportedSource) && !quoted && <p>No source given.</p>}
            </>
          ),
        }
      }
    >
      {children}
    </DraftStory>
  );
}
