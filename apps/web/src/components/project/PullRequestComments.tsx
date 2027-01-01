import type { PullRequestComment } from '@t3x-dev/api-client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { StoryBy } from '@/components/changes/ValueStory';
import { NumberedWords } from '@/components/issues/NumberedWords';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { formatUserFacingError } from '@/domain/format/errors';
import { shortHash } from '@/domain/format/formatters';
import { valueText } from '@/domain/format/valueText';
import { placeName } from '@/domain/project/issues';
import {
  conversation,
  isRoutine,
  type PullRequestActivity,
} from '@/domain/project/pullRequestActivity';
import { getProjectIdHistoryPath } from '@/domain/project/repoPath';
import { useIssueViewer } from '@/hooks/projects/useIssueViewer';
import { useIssueNames } from '@/hooks/projects/useProjectIssues';
import { isNamedEvent, PullRequestEvents } from './PullRequestActivityPanel';
import styles from './PullRequestComments.module.css';

/** What a page can do with comments. Left out for a person who only reads. */
export interface CommentActions {
  /** With a change, the comment is about that change. */
  send: (body: string, changeId?: string) => Promise<void>;
  /** Left out for a visitor, who cannot close what others said. */
  resolve?: (commentId: string, resolved: boolean) => Promise<void>;
}

const NOTHING: PullRequestActivity[] = [];

/** The row of the change says it the same way. */
const shortPlace = ({ node, path }: NonNullable<PullRequestComment['about']>) =>
  placeName(node + path)
    .split(' › ')
    .slice(-2)
    .join(' › ');

/** What people said, oldest first. */
export function CommentList({
  projectId,
  repositoryPath,
  comments,
  label,
  actions,
  /** The list stands beside its change, so it does not name the place again. */
  here = false,
}: {
  projectId: string;
  repositoryPath?: string;
  comments: readonly PullRequestComment[];
  label: string;
  actions?: CommentActions;
  here?: boolean;
}) {
  const team = useIssueViewer() === 'team';
  const name = useIssueNames(
    comments.flatMap(({ author_id, resolved, answered }) => [
      author_id,
      ...(resolved ? [resolved.by] : []),
      ...(answered ? [answered.by] : []),
    ]),
    projectId
  );
  const [working, setWorking] = useState<string>();
  const [failed, setFailed] = useState<{ id: string; reason: string }>();
  const resolve = async ({ id, resolved }: PullRequestComment) => {
    setWorking(id);
    setFailed(undefined);
    try {
      await actions?.resolve?.(id, !resolved);
    } catch (error) {
      setFailed({ id, reason: formatUserFacingError(error, 'This was not saved.') });
    } finally {
      setWorking(undefined);
    }
  };
  return (
    <ul aria-label={label} className={styles.list}>
      {comments.map((comment) => {
        const { id, author_id, created_at, body, about, resolved, answered } = comment;
        return (
          <li key={id} data-resolved={resolved ? true : undefined}>
            <StoryBy
              who={name(author_id)}
              id={author_id}
              projectId={projectId}
              how={comment.from_visitor && team ? 'commented as a visitor' : 'commented'}
              at={created_at}
              title={author_id}
            />
            {about && !here && (
              <p className={styles.about}>
                On <strong>{shortPlace(about)}</strong>
                {about.value !== undefined && `, ${valueText(about.value)}`}
              </p>
            )}
            <p className={styles.words}>
              <NumberedWords text={body} repositoryPath={repositoryPath} />
            </p>
            {(actions?.resolve || resolved || answered) && (
              <div className={styles.foot}>
                {answered && (
                  <span title={answered.commit}>
                    Answered by {name(answered.by)} in{' '}
                    {team ? (
                      <Link
                        href={getProjectIdHistoryPath(projectId, {
                          repositoryPath,
                          commit: answered.commit,
                        })}
                      >
                        commit {shortHash(answered.commit)}
                      </Link>
                    ) : (
                      `commit ${shortHash(answered.commit)}`
                    )}
                  </span>
                )}
                {resolved && <span>Resolved by {name(resolved.by)}</span>}
                {actions?.resolve && (
                  <button
                    type="button"
                    disabled={working === id}
                    aria-label={`${resolved ? 'Unresolve' : 'Resolve'} comment by ${name(author_id)}`}
                    onClick={() => void resolve(comment)}
                  >
                    {resolved ? 'Unresolve' : 'Resolve'}
                  </button>
                )}
              </div>
            )}
            {failed?.id === id && (
              <p role="alert" className={styles.error}>
                {failed.reason}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function CommentForm({
  label,
  onSend,
  onCancel,
}: {
  label: string;
  onSend: (body: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const empty = !body.trim();
  const send = async () => {
    if (empty || sending) return;
    setSending(true);
    setError(undefined);
    try {
      await onSend(body);
      setBody('');
      onCancel?.();
    } catch (reason) {
      // The words stay in the box.
      setError(formatUserFacingError(reason, 'Your comment was not saved.'));
    } finally {
      setSending(false);
    }
  };
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <Textarea
        aria-label={label}
        placeholder={label}
        maxLength={10_000}
        value={body}
        autoFocus={!!onCancel}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void send();
          }
        }}
      />
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.buttons}>
        <Button type="submit" variant="outline" disabled={empty || sending}>
          Comment
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" disabled={sending} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

/** The talk about a pull request, with what happened in between. It never stops a merge. */
export function PullRequestComments({
  actions,
  activity = NOTHING,
  number,
  comments,
  ...place
}: {
  projectId: string;
  repositoryPath?: string;
  comments: readonly PullRequestComment[];
  actions?: CommentActions;
  /** Left out for a visitor. */
  activity?: PullRequestActivity[];
  number?: number;
}) {
  const routine = activity.filter(isRoutine);
  // A link can name one of them.
  const [all, setAll] = useState(() => routine.some(({ id }) => isNamedEvent(id)));
  const moments = useMemo(
    () => conversation(comments, all ? activity : activity.filter((event) => !isRoutine(event))),
    [comments, activity, all]
  );
  if (!moments.length && !actions) return null;
  return (
    <section aria-label={activity.length ? 'Conversation' : 'Comments'} className={styles.comments}>
      <header className={styles.heading}>
        <h2>{activity.length ? 'Conversation' : 'Comments'}</h2>
        {routine.length > 0 && (
          <button type="button" aria-pressed={all} onClick={() => setAll(!all)}>
            {all
              ? 'Hide automatic events'
              : `Show ${routine.length} automatic ${routine.length === 1 ? 'event' : 'events'}`}
          </button>
        )}
      </header>
      {moments.map((moment) =>
        moment.kind === 'comments' ? (
          <CommentList
            key={moment.id}
            {...place}
            comments={moment.comments}
            label="Comments"
            actions={actions}
          />
        ) : (
          <PullRequestEvents
            key={moment.id}
            {...place}
            number={number ?? 0}
            events={moment.events}
          />
        )
      )}
      {actions && <CommentForm label="Add a comment" onSend={(body) => actions.send(body)} />}
    </section>
  );
}

/** What people said about one change, below the story of that change. */
export function ChangeComments({
  changeId,
  name,
  comments,
  actions,
  ...list
}: {
  projectId: string;
  repositoryPath?: string;
  changeId: string;
  name: string;
  comments: readonly PullRequestComment[];
  actions?: CommentActions;
}) {
  const [writing, setWriting] = useState(false);
  const about = comments.filter((comment) => comment.about?.change_id === changeId);
  if (!about.length && !actions) return null;
  return (
    <div className={styles.change}>
      {about.length > 0 && (
        <CommentList
          {...list}
          here
          comments={about}
          label={`Comments on ${name}`}
          actions={actions}
        />
      )}
      {actions &&
        (writing ? (
          <CommentForm
            label={`Comment on ${name}`}
            onSend={(body) => actions.send(body, changeId)}
            onCancel={() => setWriting(false)}
          />
        ) : (
          <button
            type="button"
            className={styles.start}
            aria-label={`Comment on this change: ${name}`}
            onClick={() => setWriting(true)}
          >
            Comment on this change
          </button>
        ))}
    </div>
  );
}
