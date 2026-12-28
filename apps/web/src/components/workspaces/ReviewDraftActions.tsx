import type { ReviewedDraftAction } from '@t3x-dev/api-client';
import Link from 'next/link';
import { activityChannelLabel } from '@/domain/composeActivity';
import { delegatedActorLabel } from '@/domain/composePresentation';
import { formatDate } from '@/domain/format/formatters';
import { repositoryConversationSourceHref } from '@/domain/sourceEvidenceNavigation';
import { writtenReason } from '@/domain/workspaces/manualStaging';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';

const VISIBLE = 3;

/** Who changed the reviewed Draft and why. Manual edits need a written reason to appear. */
export function ReviewDraftActions({
  actions = [],
  projectId,
  returnTo,
  newTab,
}: {
  actions?: ReviewedDraftAction[];
  projectId: string;
  returnTo: string;
  /** Beside the chat, a link must not replace the Workspace. */
  newTab?: boolean;
}) {
  const shown = actions
    .filter((action) => writtenReason(action) || action.channel !== 'manual')
    .reverse();
  const label = useActorLabel(
    shown.flatMap(({ actor }) => [actor.id, actor.delegator?.id]),
    projectId
  );
  if (!shown.length) return null;
  const row = (action: ReviewedDraftAction) => (
    <li key={action.action_id}>
      <p className="text-sm text-[var(--text-primary)] [overflow-wrap:anywhere]">
        {writtenReason(action) || 'No reason given'}
      </p>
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
    </li>
  );
  return (
    <section aria-label="Reasons for this change">
      <h2 className="font-medium">Reasons for this change</h2>
      <ul className="mt-1 space-y-2">{shown.slice(0, VISIBLE).map(row)}</ul>
      {shown.length > VISIBLE && (
        <details className="mt-2">
          <summary className="cursor-pointer">Earlier edits · {shown.length - VISIBLE}</summary>
          <ul className="mt-1 space-y-2">{shown.slice(VISIBLE).map(row)}</ul>
        </details>
      )}
    </section>
  );
}
