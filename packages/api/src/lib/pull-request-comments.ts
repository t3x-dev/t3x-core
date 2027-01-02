import type { PullRequestComment } from '@t3x-dev/api-client';
import { parseDraftActionLedger } from '@t3x-dev/application';
import {
  type AnyDB,
  addPullRequestActivity,
  findPullRequestByNumber,
  listActivePullRequestsFromBranch,
  listChangeSources,
  listPullRequestActivity,
  type PullRequest,
  type PullRequestActivity,
} from '@t3x-dev/storage';
import { standingActions } from './standing-actions';

/** Comments live in the activity of the pull request, where nothing is ever changed or removed. */
export function pullRequestComments(
  { number }: Pick<PullRequest, 'number'>,
  activity: readonly PullRequestActivity[]
): PullRequestComment[] {
  const comments = new Map<string, PullRequestComment>();
  for (const { activityId, actorId, type, message, details, createdAt } of activity) {
    const at = createdAt.toISOString();
    if (type === 'commented')
      comments.set(activityId, {
        id: activityId,
        pull_request_number: number,
        body: message,
        author_id: actorId,
        created_at: at,
        ...(details?.visitor === true && { from_visitor: true }),
        ...(/^(agent|service):/.test(actorId) && { from_app: true }),
        about: (details?.about as PullRequestComment['about']) ?? null,
        resolved: null,
        answered: null,
      });
    const known = comments.get(String(details?.comment_id));
    if (known && type === 'comment_answered')
      known.answered = { commit: String(details?.commit), by: actorId, at };
    if (known && type === 'comment_resolved') known.resolved = { by: actorId, at };
    // Whoever opens it again wants another answer.
    if (known && type === 'comment_reopened')
      Object.assign(known, { resolved: null, answered: null });
  }
  return [...comments.values()];
}

/**
 * What still waits for an answer on this branch, oldest first. An AI works from this list, so it
 * holds only what people with access wrote. Anyone can write a comment in a public project, and
 * the words of another AI are not what a person asked for.
 */
export async function openBranchComments(
  db: AnyDB,
  projectId: string,
  branch: string
): Promise<PullRequestComment[]> {
  const active = await listActivePullRequestsFromBranch(db, projectId, branch);
  const found = await Promise.all(
    active.map(async (pullRequest) =>
      pullRequestComments(pullRequest, await listPullRequestActivity(db, pullRequest.pullRequestId))
    )
  );
  return found
    .flat()
    .filter(
      ({ resolved, answered, from_visitor, from_app }) =>
        !resolved && !answered && !from_visitor && !from_app
    );
}

export interface CommentAddress {
  pullRequest: number;
  id: string;
}

/** The permanent address that a change keeps when it names a comment as its source. */
export const commentUri = (projectId: string, { pullRequest, id }: CommentAddress) =>
  `t3x://projects/${encodeURIComponent(projectId)}/pull-requests/${pullRequest}/comments/${encodeURIComponent(id)}`;

export function readCommentUri(projectId: string, uri: string): CommentAddress | null {
  const [, pullRequest, id] = uri.match(/\/pull-requests\/(\d+)\/comments\/([\w-]+)$/) ?? [];
  if (!pullRequest || !id) return null;
  const address = { pullRequest: Number(pullRequest), id };
  return commentUri(projectId, address) === uri ? address : null;
}

export async function findComment(
  db: AnyDB,
  projectId: string,
  { pullRequest: number, id }: CommentAddress
) {
  const pullRequest = await findPullRequestByNumber(db, projectId, number);
  if (!pullRequest) return null;
  const activity = await listPullRequestActivity(db, pullRequest.pullRequestId);
  const comment = pullRequestComments(pullRequest, activity).find((entry) => entry.id === id);
  return comment ? { pullRequest, comment } : null;
}

/** Writes beside each comment that a change in this commit names as its source. */
export async function answerComments(
  tx: AnyDB,
  input: {
    projectId: string;
    workspaceId: string;
    ledger: unknown;
    commit: string;
    actorId: string;
  }
): Promise<void> {
  const { projectId, workspaceId } = input;
  if (!input.ledger) return;
  // A change that was taken back in the draft is not in the commit, so it answers nothing.
  const actions = standingActions(parseDraftActionLedger(input.ledger));
  const reported = await listChangeSources(
    tx,
    { projectId, workspaceId },
    actions.map(({ actionId }) => actionId)
  );
  const cited = [
    ...[...reported.values()].flatMap(({ url }) => (url ? [url] : [])),
    // The chat puts a comment among the sources only when a person asked to act on it.
    ...actions.flatMap(
      ({ generation }) => generation?.preparation.context.sources.map(({ uri }) => uri) ?? []
    ),
  ];
  for (const uri of new Set(cited)) {
    const address = readCommentUri(projectId, uri);
    const found = address && (await findComment(tx, projectId, address));
    if (found)
      await addPullRequestActivity(tx, found.pullRequest.pullRequestId, {
        actorId: input.actorId,
        type: 'comment_answered',
        message: found.comment.body,
        details: { comment_id: found.comment.id, commit: input.commit },
      });
  }
}
