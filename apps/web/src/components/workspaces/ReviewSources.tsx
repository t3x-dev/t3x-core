import type { ReviewedDraftAction } from '@t3x-dev/api-client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ReportedSource } from '@/components/changes/ReportedSource';
import { SourceLink } from '@/components/changes/SourceBox';
import boxStyles from '@/components/changes/SourceBox.module.css';
import { operationCrumbs } from '@/domain/changes/changePresentation';
import { activityChannelLabel } from '@/domain/composeActivity';
import { delegatedActorLabel } from '@/domain/composePresentation';
import { formatDate } from '@/domain/format/formatters';
import { repositoryConversationSourceHref } from '@/domain/sourceEvidenceNavigation';
import { type ChangedPlace, editsByChange, typedByPerson } from '@/domain/workspaces/changeEdits';
import { writtenReason } from '@/domain/workspaces/manualStaging';
import {
  describeReportedSource,
  lacksSource,
  reviewedFile,
} from '@/domain/workspaces/reportedSource';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { useConfirmChangeSource } from '@/hooks/workspaces/useConfirmChangeSource';

export interface ReviewSources {
  verified: number;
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
}: {
  actions?: ReviewedDraftAction[];
  fields?: readonly (string | ChangedPlace)[];
  projectId: string;
  workspaceId: string;
  returnTo: string;
  /** Beside the chat, a link must not replace the Workspace. */
  newTab?: boolean;
}): ReviewSources {
  const { confirm, confirmed, failed, pending } = useConfirmChangeSource(projectId, workspaceId);
  const verifier = ({ action_id, reported_source }: ReviewedDraftAction) =>
    reported_source?.confirmation?.actor_id ?? confirmed[action_id];
  const label = useActorLabel(
    actions.flatMap((edit) => [edit.actor.id, edit.actor.delegator?.id, verifier(edit)]),
    projectId
  );
  const edits = editsByChange(fields, actions);
  const shown = new Set(edits.values());
  const reported = [...shown].filter((edit) => edit.reported_source);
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

  const line = (id: string): ReactNode => {
    const edit = edits.get(id);
    if (!edit) return null;
    const source = reportedBy(edit);
    if (!source) {
      if (edit.source) return <>Source: {conversation(edit, 'Conversation in T3X')}</>;
      const place = fields.find((field) => (typeof field === 'string' ? field : field.id) === id);
      const path = typeof place === 'object' ? place.path : id;
      if (edit.channel === 'manual' && edit.actor.kind === 'human' && typedByPerson(path, actions))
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
        {!edit.reported_source && reason && (
          <p className="text-sm text-[var(--text-primary)]">{reason}</p>
        )}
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
              if (await confirm(edit.action_id)) onVerified?.();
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
          {edit.source && <> · {conversation(edit, 'Open conversation')}</>}
        </p>
      </>
    );
  };

  return {
    verified: reported.filter(verifier).length,
    total: reported.length,
    needsPerson: (path) => {
      const edit = edits.get(path);
      return !!edit?.reported_source && !verifier(edit);
    },
    line,
    details: (path, onVerified) => details(edits.get(path), onVerified),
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
