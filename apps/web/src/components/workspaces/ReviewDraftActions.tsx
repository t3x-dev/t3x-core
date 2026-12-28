import type { ReviewedDraftAction } from '@t3x-dev/api-client';
import Link from 'next/link';
import { ReportedSource } from '@/components/changes/ReportedSource';
import { operationCrumbs } from '@/domain/changes/changePresentation';
import { activityChannelLabel } from '@/domain/composeActivity';
import { delegatedActorLabel } from '@/domain/composePresentation';
import { formatDate } from '@/domain/format/formatters';
import { repositoryConversationSourceHref } from '@/domain/sourceEvidenceNavigation';
import { writtenReason } from '@/domain/workspaces/manualStaging';
import { lacksSource, reviewedFile } from '@/domain/workspaces/reportedSource';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { useConfirmChangeSource } from '@/hooks/workspaces/useConfirmChangeSource';

const VISIBLE = 3;
const NAMED_FIELDS = 2;

/** Say which fields an edit changed, so a person can match a source to its change. */
function changedFields(paths: string[] = []) {
  const names = [...new Set(paths.map((path) => operationCrumbs(path).join(' › ')))];
  const more = names.length - NAMED_FIELDS;
  return names.slice(0, NAMED_FIELDS).join(', ') + (more > 0 ? ` and ${more} more` : '');
}

/** Who changed the reviewed Draft and why. Manual edits need a written reason to appear. */
export function ReviewDraftActions({
  actions = [],
  projectId,
  workspaceId,
  returnTo,
  newTab,
}: {
  actions?: ReviewedDraftAction[];
  projectId: string;
  workspaceId: string;
  returnTo: string;
  /** Beside the chat, a link must not replace the Workspace. */
  newTab?: boolean;
}) {
  const shown = actions
    .filter((action) => writtenReason(action) || action.channel !== 'manual')
    .reverse();
  const sources = useConfirmChangeSource(projectId, workspaceId);
  const confirmedBy = ({ action_id, reported_source }: ReviewedDraftAction) =>
    reported_source?.confirmation?.actor_id ?? sources.confirmed[action_id];
  const label = useActorLabel(
    shown.flatMap((action) => [action.actor.id, action.actor.delegator?.id, confirmedBy(action)]),
    projectId
  );
  if (!shown.length) return null;
  const unsourced = shown.filter((action) => lacksSource(action, action.reported_source)).length;
  const row = (action: ReviewedDraftAction) => {
    const confirmer = confirmedBy(action);
    const fields = changedFields(action.paths);
    return (
      <li key={action.action_id}>
        {fields && (
          <p className="text-sm font-medium text-[var(--text-primary)] [overflow-wrap:anywhere]">
            {fields}
          </p>
        )}
        {!action.reported_source && (
          <p className="text-sm text-[var(--text-primary)] [overflow-wrap:anywhere]">
            {writtenReason(action) || 'No reason given'}
          </p>
        )}
        <p>
          <span title={action.actor.id}>{delegatedActorLabel(action.actor, label)}</span> ·{' '}
          {activityChannelLabel(action.channel)} ·{' '}
          <time dateTime={action.published_at} title={action.published_at}>
            {formatDate(action.published_at)}
          </time>
          {action.source && (
            <>
              {' · '}
              <Link
                prefetch={false}
                className="underline"
                href={repositoryConversationSourceHref({
                  projectId,
                  conversationId: action.source.conversation_id,
                  turnHash: action.source.turn_hash,
                  returnTo,
                })}
                target={newTab ? '_blank' : undefined}
                rel={newTab ? 'noopener noreferrer' : undefined}
              >
                Open conversation
              </Link>
            </>
          )}
        </p>
        <ReportedSource
          action={action}
          projectId={projectId}
          source={
            action.reported_source && {
              ...action.reported_source,
              file: reviewedFile(action.reported_source.file),
            }
          }
          note={writtenReason(action) || undefined}
          confirmedBy={confirmer && label(confirmer)}
        >
          {!confirmer && (
            <>
              {' · '}
              <button
                type="button"
                className="cursor-pointer underline disabled:opacity-60"
                disabled={sources.pending !== null}
                onClick={() => void sources.confirm(action.action_id)}
              >
                Confirm this is right
              </button>
            </>
          )}
        </ReportedSource>
        {sources.failed === action.action_id && (
          <p role="alert">Could not save your confirmation. Try again.</p>
        )}
      </li>
    );
  };
  return (
    <section aria-label="Reasons for this change">
      <h2 className="font-medium">Reasons for this change</h2>
      {unsourced > 0 && shown.length > 1 && (
        <p className="text-[var(--status-warning)]">
          {unsourced} of {shown.length} edits have no source.
        </p>
      )}
      <ul className="mt-1 space-y-3">{shown.slice(0, VISIBLE).map(row)}</ul>
      {shown.length > VISIBLE && (
        <details className="mt-2">
          <summary className="cursor-pointer">Earlier edits · {shown.length - VISIBLE}</summary>
          <ul className="mt-1 space-y-3">{shown.slice(VISIBLE).map(row)}</ul>
        </details>
      )}
    </section>
  );
}
