import { usePathname } from 'next/navigation';
import { type ContextType, createContext, type ReactNode, useContext } from 'react';
import { DraftStory } from '@/components/changes/DraftStory';
import { ReportedSource } from '@/components/changes/ReportedSource';
import { channels, StoryBy } from '@/components/changes/ValueStory';
import { delegatedActorLabel, isMachineCredential } from '@/domain/composePresentation';
import { getCanonicalRepositoryPath } from '@/domain/project/repoPath';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { editsInPlace } from '@/domain/workspaces/changeEdits';
import { writtenReason } from '@/domain/workspaces/manualStaging';
import type { ProposalChange } from '@/domain/workspaces/proposalChanges';
import { lacksSource, needsVerification } from '@/domain/workspaces/reportedSource';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { ActionSources } from './ActionSources';
import { LiveActivity, LiveDraft } from './LiveDraft';

type Activity = ContextType<typeof LiveActivity>;
type Action = NonNullable<Activity>['actions'][number];

/** Where a person can answer for the sources of a draft, beside the change they belong to. */
export interface SourceAnswers {
  /** Who checked it in this visit. */
  verifier: (action: Action) => string | undefined;
  confirm: (action: Action) => ReactNode;
  /** The change that opens on its own, because its source needs a person. */
  first?: string;
}
export const SourceAnswers = createContext<SourceAnswers | null>(null);

const semantic = (path: string) => authoringSemanticPath(path) || path;

/** The newest saved edit that wrote this change. */
export function rowEdit(row: ProposalChange, activity: Activity) {
  if (!activity) return undefined;
  const edits = activity.actions
    .toSorted((a, b) => a.sequence - b.sequence)
    .map((action) => ({
      action,
      paths: activity.cards[action.actionId]?.map(
        ({ path }) => authoringSemanticPath(path) ?? path
      ),
    }));
  return editsInPlace(semantic(row.path), edits)[0]?.action;
}

/** Whether the source of a saved change still needs a person. */
export function useRowSource(row: ProposalChange, saved: boolean) {
  const answers = useContext(SourceAnswers);
  const activity = useContext(LiveActivity);
  const action = answers && saved ? rowEdit(row, activity) : undefined;
  return {
    waiting: !!action && needsVerification(action.reportedSource) && !answers?.verifier(action),
    first: saved && !!answers && answers.first === row.key,
  };
}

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
  const answers = useContext(SourceAnswers);
  const path = semantic(row.path);
  const action = saved ? rowEdit(row, activity) : undefined;
  const verifier =
    action && (answers?.verifier(action) ?? action.reportedSource?.confirmation?.actorId);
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
      after={row.after}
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
                >
                  {answers?.confirm(action)}
                </ReportedSource>
              )}
              <ActionSources
                expanded
                panel
                projectId={projectId}
                action={action}
                place={row.path}
              />
            </>
          ),
          author: action.actor && (
            <>
              <StoryBy
                who={delegatedActorLabel(action.actor, label)}
                title={action.actor.id}
                how={isMachineCredential(action.actor.id) ? undefined : channels[action.channel]}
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
