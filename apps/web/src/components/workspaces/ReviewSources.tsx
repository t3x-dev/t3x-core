import type { ReviewedDraftAction } from '@t3x-dev/api-client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ReportedSource } from '@/components/changes/ReportedSource';
import { SourceBox, SourceLink } from '@/components/changes/SourceBox';
import boxStyles from '@/components/changes/SourceBox.module.css';
import { operationCrumbs } from '@/domain/changes/changePresentation';
import { activityChannelLabel } from '@/domain/composeActivity';
import { delegatedActorLabel } from '@/domain/composePresentation';
import { formatDate } from '@/domain/format/formatters';
import { repositoryConversationSourceHref } from '@/domain/sourceEvidenceNavigation';
import { type ChangedPlace, editsByChange, editsInPlace } from '@/domain/workspaces/changeEdits';
import { writtenReason } from '@/domain/workspaces/manualStaging';
import {
  describeReportedSource,
  lacksSource,
  reviewedFile,
} from '@/domain/workspaces/reportedSource';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { useConfirmChangeSource } from '@/hooks/workspaces/useConfirmChangeSource';

export interface ReviewSources {
  checked: number;
  total: number;
  needsPerson: (path: string) => boolean;
  line: (path: string) => ReactNode;
  details: (path: string, onVerified: () => void) => ReactNode;
  /** Edits that no remaining change shows, such as a value that a later edit replaced. */
  others: ReactNode;
}

/** What led to each reviewed change, so a person can go through them one by one. */
export function useReviewSources({
  actions = [],
  fields = [],
  projectId,
  workspaceId,
  returnTo,
  newTab,
  onVerified: afterVerified,
}: {
  actions?: ReviewedDraftAction[];
  fields?: readonly (string | ChangedPlace)[];
  projectId: string;
  workspaceId: string;
  returnTo: string;
  /** Beside the chat, a link must not replace the Workspace. */
  newTab?: boolean;
  onVerified?: () => void;
}): ReviewSources {
  const { confirm, confirmed, failed, pending } = useConfirmChangeSource(projectId, workspaceId);
  const verifier = ({ action_id, reported_source }: ReviewedDraftAction) =>
    reported_source?.confirmation?.actor_id ?? confirmed[action_id];
  const label = useActorLabel(
    actions.flatMap((edit) => [edit.actor.id, edit.actor.delegator?.id, verifier(edit)]),
    projectId
  );
  const edits = editsByChange(fields, actions);
  /** The newest edit comes first. A moved row belongs only to the edit that moved it. */
  const held = new Map(
    fields.map((field) => {
      const place = typeof field === 'string' ? { id: field, path: field } : field;
      const newest = edits.get(place.id);
      const inside = 'move' in place && place.move ? [] : editsInPlace(place.path, actions);
      return [place.id, [...new Set(newest ? [newest, ...inside] : inside)]] as const;
    })
  );
  const shown = new Set([...held.values()].flat());
  // T3X checked the words of its own conversations; every other source needs a person.
  const sourced = [...shown].filter((edit) => edit.reported_source || edit.source?.quotes?.length);
  const others = actions
    .filter((edit) => !shown.has(edit) && (writtenReason(edit) || edit.channel !== 'manual'))
    .reverse();

  const reportedBy = (edit: ReviewedDraftAction) =>
    edit.reported_source && {
      ...edit.reported_source,
      file: reviewedFile(edit.reported_source.file),
    };
  const conversation = (edit: ReviewedDraftAction, text: string) =>
    edit.source && (
      <Link
        prefetch={false}
        className="underline"
        href={repositoryConversationSourceHref({
          projectId,
          conversationId: edit.source.conversation_id,
          turnHash: edit.source.turn_hash,
          returnTo,
        })}
        target={newTab ? '_blank' : undefined}
        rel={newTab ? 'noopener noreferrer' : undefined}
      >
        {text}
      </Link>
    );

  /** T3X holds this conversation, so it checks the words itself and no person has to. */
  const chatBoxes = (edit: ReviewedDraftAction, note?: string) =>
    edit.source?.quotes?.map((quote, index) => (
      <SourceBox
        key={quote}
        kind="chat"
        name="Conversation in T3X"
        quote={quote}
        note={index === 0 ? note : undefined}
      >
        <p>T3X found these exact words in the conversation.</p>
        {conversation(edit, 'Open message')}
      </SourceBox>
    ));

  const line = (id: string): ReactNode => {
    const inside = held.get(id) ?? [];
    const [edit] = inside;
    if (!edit) return null;
    const sourced = inside.filter((item) => item.reported_source || item.source);
    if (sourced.length > 1) {
      const left = sourced.filter((item) => item.reported_source && !verifier(item)).length;
      return (
        <span className={boxStyles.line}>
          <span>{sourced.length} sources</span>
          <span>{left ? `A person needs to check ${left}` : 'All checked'}</span>
        </span>
      );
    }
    const source = reportedBy(edit);
    if (!source) {
      if (edit.source) return <>Source: {conversation(edit, 'Conversation in T3X')}</>;
      if (inside.every(({ channel, actor }) => channel === 'manual' && actor.kind === 'human'))
        return `From ${label(edit.actor.id).replace(/^You$/, 'you')}`;
      return lacksSource(edit, source) ? 'No source given' : null;
    }
    const { name, open } = describeReportedSource(projectId, source);
    const person = verifier(edit);
    return (
      <span className={boxStyles.line}>
        <span>Source: {open ? <SourceLink href={open.href}>{name}</SourceLink> : name}</span>
        <span>{person ? `Verified by ${label(person)}` : 'A person needs to check it'}</span>
      </span>
    );
  };

  const details = (edit: ReviewedDraftAction | undefined, onVerified?: () => void): ReactNode => {
    if (!edit) return null;
    const person = verifier(edit);
    const reason = writtenReason(edit);
    return (
      <>
        {!edit.reported_source && !edit.source?.quotes?.length && reason && (
          <p className="text-sm text-[var(--text-primary)]">{reason}</p>
        )}
        {chatBoxes(edit, reason)}
        <ReportedSource
          action={edit}
          projectId={projectId}
          source={reportedBy(edit)}
          note={reason}
          verifiedBy={person && label(person)}
        >
          <button
            type="button"
            disabled={pending !== null}
            onClick={async () => {
              if (!(await confirm(edit.action_id))) return;
              onVerified?.();
              afterVerified?.();
            }}
          >
            Mark as verified
          </button>
        </ReportedSource>
        {failed === edit.action_id && <p role="alert">Could not save this. Try again.</p>}
        <p>
          <span title={edit.actor.id}>{delegatedActorLabel(edit.actor, label)}</span> ·{' '}
          {activityChannelLabel(edit.channel)} ·{' '}
          <time dateTime={edit.published_at} title={edit.published_at}>
            {formatDate(edit.published_at)}
          </time>
          {edit.source && !edit.source.quotes?.length && (
            <> · {conversation(edit, 'Open conversation')}</>
          )}
        </p>
      </>
    );
  };

  return {
    checked: sourced.filter((edit) => !edit.reported_source || verifier(edit)).length,
    total: sourced.length,
    needsPerson: (path) =>
      !!held.get(path)?.some((edit) => edit.reported_source && !verifier(edit)),
    line,
    details: (path, onVerified) => {
      const inside = held.get(path) ?? [];
      if (inside.length < 2) return details(inside[0], onVerified);
      const left = inside.filter((edit) => edit.reported_source && !verifier(edit)).length;
      return (
        <ul className="space-y-4">
          {inside.map((edit) => (
            <li key={edit.action_id} className="space-y-2">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {changedFields(edit.paths)}
              </p>
              {/* Stay on this change until its last source is checked. */}
              {details(edit, left > 1 ? undefined : onVerified)}
            </li>
          ))}
        </ul>
      );
    },
    others: others.length > 0 && (
      <details className="text-xs text-[var(--text-secondary)]">
        <summary className="cursor-pointer">Other edits · {others.length}</summary>
        <ul className="mt-2 space-y-4">
          {others.map((edit) => (
            <li key={edit.action_id} className="space-y-2">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {changedFields(edit.paths)}
              </p>
              {details(edit)}
            </li>
          ))}
        </ul>
      </details>
    ),
  };
}

const NAMED_FIELDS = 2;

function changedFields(paths: readonly string[] = []) {
  const names = [...new Set(paths.map((path) => operationCrumbs(path).join(' › ')))];
  const more = names.length - NAMED_FIELDS;
  return names.slice(0, NAMED_FIELDS).join(', ') + (more > 0 ? ` and ${more} more` : '');
}
