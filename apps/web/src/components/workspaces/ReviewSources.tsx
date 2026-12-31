import type { ReviewedDraftAction } from '@t3x-dev/api-client';
import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';
import type { DraftWords } from '@/components/changes/DraftStory';
import { ReportedSource } from '@/components/changes/ReportedSource';
import { SourceBox, SourceLink } from '@/components/changes/SourceBox';
import boxStyles from '@/components/changes/SourceBox.module.css';
import { channels, StoryBy, StoryCard, StoryRow } from '@/components/changes/ValueStory';
import storyStyles from '@/components/changes/ValueStory.module.css';
import { operationCrumbs } from '@/domain/changes/changePresentation';
import { delegatedActorLabel } from '@/domain/composePresentation';
import { repositoryConversationSourceHref } from '@/domain/sourceEvidenceNavigation';
import { type ChangedPlace, editsByChange, editsInPlace } from '@/domain/workspaces/changeEdits';
import { writtenReason } from '@/domain/workspaces/manualStaging';
import {
  describeReportedSource,
  lacksSource,
  needsVerification,
  reviewedFile,
} from '@/domain/workspaces/reportedSource';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { useConfirmChangeSource } from '@/hooks/workspaces/useConfirmChangeSource';

export interface ReviewSources {
  checked: number;
  total: number;
  needsPerson: (path: string) => boolean;
  line: (path: string) => ReactNode;
  story: (path: string, onVerified: () => void) => DraftWords;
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
  const waits = (edit: ReviewedDraftAction) =>
    needsVerification(edit.reported_source) && !verifier(edit);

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
  // T3X checked the words of its own conversations and comments; every other source needs a person.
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
        panel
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
      const left = sourced.filter((item) => waits(item)).length;
      return (
        <span className={boxStyles.line}>
          <span>{sourced.length} sources</span>
          <span>{left ? `${left} not verified yet` : 'All verified'}</span>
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
        {needsVerification(source) && (
          <span>{person ? `Verified by ${label(person)}` : 'Not verified yet'}</span>
        )}
      </span>
    );
  };

  const hasWords = (edit: ReviewedDraftAction) =>
    !!edit.reported_source || !!edit.source?.quotes?.length;

  /** The exact words, with the button that records a person's check. */
  const words = (edit: ReviewedDraftAction, onVerified?: () => void) => {
    const person = verifier(edit);
    const reason = writtenReason(edit);
    return (
      <>
        {chatBoxes(edit, reason)}
        {edit.reported_source && (
          <ReportedSource
            panel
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
        )}
        {failed === edit.action_id && <p role="alert">Could not save this. Try again.</p>}
      </>
    );
  };

  const author = (edit: ReviewedDraftAction) => {
    const reason = writtenReason(edit);
    return (
      <>
        <StoryBy
          who={delegatedActorLabel(edit.actor, label)}
          title={edit.actor.id}
          how={channels[edit.channel]}
          at={edit.published_at}
        />
        {!hasWords(edit) && reason && <p>{reason}</p>}
        {lacksSource(edit, reportedBy(edit)) && <p>No source given.</p>}
        {edit.source && !edit.source.quotes?.length && conversation(edit, 'Open conversation')}
      </>
    );
  };

  /** The words and the author of each edit. Several edits name the fields that they wrote. */
  const story = (inside: readonly ReviewedDraftAction[], onVerified?: () => void): DraftWords => {
    const quoted = inside.filter(hasWords);
    const name = (edit: ReviewedDraftAction) => inside.length > 1 && changedFields(edit.paths);
    // Stay on this change until its last source is checked.
    const left = inside.filter((edit) => waits(edit)).length;
    return {
      source:
        quoted.length > 0 &&
        quoted.map((edit) => (
          <div key={edit.action_id}>
            {name(edit) && <p className={storyStyles.side}>{name(edit)}</p>}
            {words(edit, left > 1 ? undefined : onVerified)}
          </div>
        )),
      author:
        inside.length > 0 &&
        inside.map((edit) => (
          <Fragment key={edit.action_id}>
            {!hasWords(edit) && name(edit) && <p className={storyStyles.quiet}>{name(edit)}</p>}
            {author(edit)}
          </Fragment>
        )),
    };
  };

  return {
    checked: sourced.filter((edit) => !waits(edit)).length,
    total: sourced.length,
    needsPerson: (path) => !!held.get(path)?.some((edit) => waits(edit)),
    line,
    story: (path, onVerified) => story(held.get(path) ?? [], onVerified),
    others: others.length > 0 && (
      <details className="text-xs text-[var(--text-secondary)]">
        <summary className="cursor-pointer">Other edits · {others.length}</summary>
        <ul className="mt-2 space-y-4">
          {others.map((edit) => (
            <li key={edit.action_id} className="space-y-2">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {changedFields(edit.paths)}
              </p>
              <StoryCard source={story([edit]).source}>
                <StoryRow name="Edit">{story([edit]).author}</StoryRow>
              </StoryCard>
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
