import type { WorkspaceAuthoringAction, WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { useContext } from 'react';
import { ReportedSource } from '@/components/changes/ReportedSource';
import { StatusLabel } from '@/components/page/PageLayout';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { actionSources } from '@/domain/workspaces/actionSources';
import { writtenReason } from '@/domain/workspaces/manualStaging';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import {
  describeComment,
  describeReportedSource,
  lacksSource,
  needsVerification,
} from '@/domain/workspaces/reportedSource';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { useConfirmChangeSource } from '@/hooks/workspaces/useConfirmChangeSource';
import { ToolCard } from '../ToolCard';
import { ActionSources } from './ActionSources';
import { LiveActivity, LiveDraft } from './LiveDraft';

/** What led to the saves in this draft. Only a person can say that an outside source is right. */
export function useDraftSources(
  projectId: string,
  workspaceId: string,
  view: WorkspaceAuthoringView,
  actions: WorkspaceAuthoringAction[]
) {
  const confirmation = useConfirmChangeSource(projectId, workspaceId);
  const current = new Set(view.actions.map(({ actionId }) => actionId));
  const edits = actions
    .filter((action) => current.has(action.actionId))
    .flatMap((action) => {
      const { reportedSource } = action;
      const { bindings, related } = actionSources(projectId, action);
      const verifier =
        reportedSource?.confirmation?.actorId ?? confirmation.confirmed[action.actionId];
      const names = reportedSource
        ? [describeReportedSource(projectId, reportedSource).name]
        : [...bindings.flatMap(({ evidence }) => evidence), ...related].map(
            ({ hash, pullRequest }) =>
              pullRequest
                ? describeComment(projectId, pullRequest).name
                : hash
                  ? 'Conversation in T3X'
                  : 'File in T3X'
          );
      if (!names.length && !lacksSource(action, reportedSource)) return [];
      return [{ action, names, verifier, waiting: needsVerification(reportedSource) && !verifier }];
    })
    // What a person still has to check comes first.
    .sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.action.sequence - a.action.sequence);
  const status: ItemStatus | undefined = edits.some((edit) => edit.waiting)
    ? 'Needs decision'
    : edits.some((edit) => needsVerification(edit.action.reportedSource))
      ? 'Done'
      : undefined;
  return {
    edits,
    status,
    ...confirmation,
  };
}

/** Record that a person checked this source. */
export function ConfirmSource({
  action: { actionId },
  sources: { pending, failed, confirm },
}: {
  action: { actionId: string };
  sources: ReturnType<typeof useDraftSources>;
}) {
  return (
    <>
      <button type="button" disabled={pending !== null} onClick={() => void confirm(actionId)}>
        Mark as verified
      </button>
      {failed === actionId && <span role="alert">Could not save this. Try again.</span>}
    </>
  );
}

export function SourcesView({
  projectId,
  sources,
}: {
  projectId: string;
  sources: ReturnType<typeof useDraftSources>;
}) {
  const { edits, status } = sources;
  const { canEdit } = useContext(LiveDraft)!;
  const cards = useContext(LiveActivity)?.cards ?? {};
  const label = useActorLabel(
    edits.map((edit) => edit.verifier),
    projectId
  );
  return (
    <ToolCard title="Sources" status={status && <StatusLabel status={status} />}>
      {edits.map(({ action, verifier }) => {
        const details = cards[action.actionId];
        const reason = writtenReason(action);
        return (
          <section key={action.actionId}>
            <h3>{details ? proposalChanges(details).name : (reason ?? 'Saved change')}</h3>
            <ReportedSource
              action={action}
              projectId={projectId}
              source={action.reportedSource}
              note={reason || undefined}
              verifiedBy={verifier && label(verifier)}
            >
              {canEdit && <ConfirmSource action={action} sources={sources} />}
            </ReportedSource>
            <ActionSources expanded projectId={projectId} action={action} />
          </section>
        );
      })}
    </ToolCard>
  );
}
