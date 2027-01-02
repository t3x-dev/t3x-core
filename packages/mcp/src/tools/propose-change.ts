import { createHash } from 'node:crypto';
import {
  type ReportedChangeSourceInput,
  T3xApiError,
  type T3xClient,
  type TransitionProtocolValue,
  type WorkspaceAuthoringView,
} from '@t3x-dev/api-client';
import { changeLine, changeLines } from './change-line.js';
import { prepareDraftReview } from './draft-review.js';
import { describePullRequest, refreshPullRequest } from './pull-request.js';
import { findApiBranch } from './repository-location.js';
import { withTransitionApi } from './transition/index.js';
import type { ToolDef, ToolHandler } from './types.js';

/** Marks Draft actions written by this tool, whoever's credential it used. */
const ACTION_PREFIX = 'propose:';
const MAX_REQUEST_ID = 150;

export const proposeChangeDef: ToolDef = {
  name: 't3x_propose_change',
  description: [
    'Make a change in one call: save it, run the checks and commit it to a branch, never straight to main. status says what happened: committed, check_failed when a value does not fit the Schema and you correct it, or needs_decision when a person has to commit it.',
    'Main does not change. It takes your work through a pull request: t3x_create_pull_request. Only the first version of an empty project goes to main itself: leave out new_branch and ref.',
    'Always say which branch the change is on: the result names it.',
    'Use it as soon as the person settles or changes something this repository records.',
    'Read the current values first with t3x_read, so that paths match, and its schema, so that values fit. Then read the open comments of that branch with t3x_context.',
    'warnings are rules of the Schema that only warn. They never stop a commit: tell the person about each one that your change caused, and offer to correct it.',
    'The result lists every change in the Review as one line: "~ place: before → after", "+ place: new" or "- place: old". Show those lines and the link to the person. With includes_earlier_changes, some lines were already waiting in the Draft; say so.',
  ].join('\n'),
  inputSchema: {
    type: 'object',
    properties: {
      repository: { type: 'string', description: 'Repository address, owner/name.' },
      ref: {
        type: 'string',
        description:
          'Branch to change. Default main. Go on with the branch of your last change while it is the same piece of work.',
      },
      new_branch: {
        type: 'string',
        description:
          'Name of a branch to start from ref for this work, such as "japan-trip-in-spring". Use it the first time, and send that name as ref after that.',
      },
      request_id: {
        type: 'string',
        maxLength: MAX_REQUEST_ID,
        description: 'A new ID for each change. Send the same ID and values again only to retry.',
      },
      operations: {
        type: 'array',
        minItems: 1,
        items: { type: 'object' },
        description:
          'The steps in order. A place is a path from t3x_read with "/" in front, such as /trip/days/2/cost. Items count from 0, and an item that has a key is [key=its key]. {"set":place,"to":value} changes what is there. {"add":value,"in":place,"name":field} puts in a field that is not there yet. {"add":value,"in":place} adds to the end of a list, or beside an item with "before" or "after": the place of that item. A new item has the form of the items beside it: only in a "children" list is that {"key","slots","children":[]}. {"remove":place} takes out a value or an item. {"rename":place,"to":name} and {"move":place,"in":place} keep the value and its history, and move with only "before" or "after" changes the order. Never remove something and add it again elsewhere. Change only what the person decided, never set a whole list again.',
      },
      quote: {
        type: 'string',
        maxLength: 4000,
        description:
          'The exact words in which the person decided this, or the words of the comment, file or web page that the value comes from. Copy them; never paraphrase or invent them.',
      },
      file: {
        type: 'object',
        description:
          'The file that the value comes from, when the person asked you to take it from there. The quote is then the exact words of that file, and T3X refuses words that are not in it.',
        properties: {
          material_id: { type: 'string', description: 'From t3x_read files.' },
          page: { type: 'integer', minimum: 1, description: 'The page, for a file with pages.' },
        },
        required: ['material_id'],
        additionalProperties: false,
      },
      url: {
        type: 'string',
        maxLength: 2000,
        description:
          'The web page that the value comes from, when the person asked you to take it from there. The quote is then the exact words of that page.',
      },
      comment: {
        type: 'object',
        description:
          'The open comment that this change answers, from t3x_context. The quote is then the words of that comment. Only when the person agreed to act on it, or asked you to bring this branch to the merge.',
        properties: {
          id: { type: 'string' },
          pull_request_number: { type: 'integer' },
        },
        required: ['id', 'pull_request_number'],
        additionalProperties: false,
      },
      why: {
        type: 'string',
        maxLength: 2000,
        description: 'The reason, only if the person gave one. Do not ask for it.',
      },
      include_existing_edits: {
        type: 'boolean',
        description:
          'Set true only after the person agrees that the edits already in their Draft go into the same Review.',
      },
    },
    required: ['repository', 'request_id', 'operations', 'quote'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
};

type PreparedView = Awaited<ReturnType<typeof prepareDraftReview>>['prepared']['view'];

const text = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

function invalid(message: string): never {
  throw new T3xApiError('INVALID_ARGUMENT', message, 400);
}

/** Stored JSON does not keep key order, so compare without it. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item
  );
}

/** Every action in the Draft, newest page first. */
async function draftActions(
  workspaces: T3xClient['workspaces'],
  projectId: string,
  workspaceId: string,
  view: WorkspaceAuthoringView
) {
  const actions = [...view.actions];
  let next = view.nextBeforeSequence;
  while (next !== null) {
    const page = await workspaces.authoring.read(projectId, workspaceId, { before_sequence: next });
    actions.push(...page.actions);
    if (page.nextBeforeSequence !== null && page.nextBeforeSequence >= next) break;
    next = page.nextBeforeSequence;
  }
  return actions;
}

/** A branch for this request only. The API also answers with a branch that was there before. */
async function startBranch(
  client: T3xClient,
  projectId: string,
  origin: { name: string; head_commit_hash: string | null },
  name: string,
  requestId: string
) {
  if (!origin.head_commit_hash)
    throw new T3xApiError(
      'NO_COMMITS',
      `${origin.name} has no commits yet, so there is nothing to start a branch from. Nothing was saved. Leave out new_branch and send ref ${origin.name} for the first version.`,
      409
    );
  const taken = new T3xApiError(
    'BRANCH_EXISTS',
    `There is already a branch called ${name}. Nothing was saved. Choose another name for new_branch. To go on with that branch, leave out new_branch and send ref ${name}, if the person wants the change there.`,
    409
  );
  // Asking again after a lost answer finds the branch that the first call made.
  const description = `Started by t3x_propose_change, request ${requestId}`;
  const branch = await client
    .createBranch({ project_id: projectId, name, parent_branch: origin.name, description })
    .catch((error: unknown) => {
      throw error instanceof T3xApiError && error.code === 'CONFLICT' ? taken : error;
    });
  if (branch.description !== description) throw taken;
  return branch;
}

/** What the checks of this Review found, with the place, so that the app can correct it. */
function failedChecks({ transition: { checks } }: PreparedView) {
  return checks.validation.runs.flatMap(({ predicate }) =>
    predicate.outcome === 'failed'
      ? [...predicate.errors, ...predicate.gaps].map(({ path, message }) => ({
          check: 'Schema',
          path,
          message,
        }))
      : []
  );
}

/** Rules that only warn. They never stop a commit, so the person has to hear about them. */
function brokenWarnings({ transition: { checks } }: PreparedView) {
  return checks.validation.runs.flatMap(({ predicate }) =>
    // A field that the Schema does not name is allowed, so it is no warning.
    ('warnings' in predicate ? (predicate.warnings ?? []) : [])
      .filter(({ code }) => code !== 'UNDECLARED_FIELD')
      .map(({ path, message }) => ({ path, message }))
  );
}

/** Commit the saved Review to a branch other than main, or say why a person has to. */
async function commitReview(
  client: T3xClient,
  projectId: string,
  actionId: string,
  { transition_id: transitionId, precondition }: PreparedView
): Promise<{ commit: string } | { reason: string }> {
  const { policy_digest } = precondition;
  if (policy_digest === null)
    return { reason: 'This branch has no rule that says who may commit.' };
  try {
    const { decision_digest } = await client.decideTransition(projectId, transitionId, {
      request_id: `${actionId}:decide:${transitionId}`,
      outcome: 'accepted',
      precondition: { ...precondition, policy_digest },
    });
    const { commit_digest } = await client.commitTransition(projectId, transitionId, {
      request_id: `${actionId}:commit:${transitionId}`,
      decision_digest,
      expected_head: precondition.ref_head,
    });
    return { commit: commit_digest };
  } catch (error) {
    // A failed check, somebody else's edit in the Draft, or a rule on this branch.
    if (error instanceof T3xApiError && [403, 409].includes(error.status))
      return { reason: error.message };
    throw error;
  }
}

export const proposeChangeHandler: ToolHandler = async (args, options) =>
  withTransitionApi(async (client) => {
    const {
      repository,
      request_id,
      operations,
      quote,
      comment,
      file,
      url,
      why,
      include_existing_edits,
      new_branch,
    } = args;
    const from = args.ref ?? 'main';
    const address =
      typeof repository === 'string' ? repository.match(/^\/?([^/\s]+)\/([^/\s]+)$/) : null;
    if (!address || address.slice(1).some((part) => part === '.' || part === '..'))
      invalid('repository must be an owner/name address.');
    if (!text(from)) invalid('ref must be a branch name.');
    if (new_branch !== undefined && !text(new_branch))
      invalid('new_branch must be a branch name. Leave it out to stay on ref.');
    if (!text(request_id) || request_id.trim().length > MAX_REQUEST_ID)
      invalid(`request_id must be 1 to ${MAX_REQUEST_ID} characters.`);
    if (!Array.isArray(operations) || operations.length === 0)
      invalid('operations must be a non-empty array.');
    if ([comment, file, url].filter((source) => source !== undefined).length > 1)
      invalid('Send only one of comment, file and url. Make one change for each source.');
    if (!text(quote)) invalid('quote must hold the exact words in which the person decided this.');
    if (why !== undefined && !text(why)) invalid('Leave out why when there is no reason.');

    const { workspaces } = client;
    const requestId = request_id.trim();
    const actionId = ACTION_PREFIX + requestId;
    const { project_id: projectId } = await client.resolveRepository(address[1], address[2]);
    const origin = await findApiBranch(
      client,
      projectId,
      from,
      options?.skipMainBranchInitialization
    );
    if (!origin) throw new T3xApiError('BRANCH_NOT_FOUND', `Branch ${from} not found.`, 404);
    const { commits_on_branches: commits } = await client.getCredentialContext(projectId);
    if (commits && !new_branch && from === 'main' && origin.head_commit_hash)
      throw new T3xApiError(
        'NEW_BRANCH_REQUIRED',
        'Nothing was saved. Your work goes on a branch, never straight to main. Name it in new_branch, or send the branch of this piece of work as ref.',
        400
      );
    const branch = new_branch
      ? await startBranch(client, projectId, origin, new_branch.trim(), requestId)
      : origin;
    const ref = branch.name;
    const { workspace_id: workspaceId } = await workspaces.open(projectId, {
      ref,
      expected_head: branch.head_commit_hash,
      request_id: `${actionId}:open`,
    });

    const read = () => workspaces.authoring.read(projectId, workspaceId);
    let draft = await read();
    const actions = await draftActions(workspaces, projectId, workspaceId, draft);
    // A retry after a lost answer finds its own action and goes on to the Review.
    const saved = actions.find((action) => action.actionId === actionId);
    const publish = (expected: {
      expected_workspace_revision: number;
      expected_revision: number;
      expected_ref_head: string | null;
    }) =>
      workspaces.authoring.publish(projectId, workspaceId, {
        request_id: actionId,
        ...expected,
        operations: operations as TransitionProtocolValue[],
        source: {
          quote,
          ...(comment ? { comment: comment as ReportedChangeSourceInput['comment'] } : {}),
          ...(file ? { file: file as ReportedChangeSourceInput['file'] } : {}),
          ...(text(url) ? { url } : {}),
        },
        ...(text(why) ? { reason: why } : {}),
      });
    if (saved && stable(saved.operations) !== stable(operations)) {
      const different = new T3xApiError(
        'IDEMPOTENCY_CONFLICT',
        'This request_id already saved a different change. Use a new request_id.',
        409
      );
      if (!saved.precondition) throw different;
      // T3X may have placed these edits at other paths. Only the server can tell if they match.
      await publish({
        expected_workspace_revision: saved.precondition.workspaceRevision,
        expected_revision: saved.beforeRevision,
        expected_ref_head: saved.precondition.refHead,
      }).catch((error: unknown) => {
        throw error instanceof T3xApiError && error.status < 500 ? different : error;
      });
    }

    const kept = saved ? 'This change is already in the Draft.' : 'Nothing was saved.';
    const hasEdits = draft.hasChanges ?? draft.netDiff.length > 0;
    const others = actions.filter(
      ({ actionId: id, channel }) => channel !== 'mcp' && !id.startsWith(ACTION_PREFIX)
    );
    if (hasEdits && others.length > 0 && include_existing_edits !== true)
      throw new T3xApiError(
        'DRAFT_HAS_OTHER_EDITS',
        `The person has edits in this Draft that are not committed yet, and a Review covers the whole Draft. ${kept} Ask whether to put them in the same Review. If yes, call again with include_existing_edits true. If no, they can finish or discard them in T3X first.`,
        409
      );

    if (draft.synchronization?.required) {
      if (hasEdits)
        throw new T3xApiError(
          'DRAFT_BEHIND_BRANCH',
          `The branch moved on while this Draft held edits. ${kept} Use t3x_edit sync_preview, or ask the person to update the Draft in T3X.`,
          409
        );
      // Nothing to lose: an unchanged Draft follows the branch.
      await workspaces.authoring.reconcile(projectId, workspaceId, {
        request_id: `${actionId}:sync:${draft.workspaceRevision}`,
        expected_workspace_revision: draft.workspaceRevision,
        expected_ref_head: branch.head_commit_hash,
      });
      draft = await read();
    }

    if (!saved) {
      const outcome = await publish({
        expected_workspace_revision: draft.workspaceRevision,
        expected_revision: draft.compositionRevision,
        expected_ref_head: draft.basis.refHead,
      }).catch((error: unknown) => {
        if (!new_branch || !(error instanceof T3xApiError) || error.status >= 500) throw error;
        throw new T3xApiError(
          error.code,
          `${error.message.replace(/[^.!?]$/, '$&.')} Nothing was saved, but the branch ${ref} is there now. Send the corrected change with ref ${ref} and a new request_id, without new_branch.`,
          error.status,
          error.details,
          error.requestId
        );
      });
      if (outcome.kind === 'no_change')
        return {
          status: 'no_change',
          branch: ref,
          message: `These values are already on ${ref}. There is nothing to review.`,
        };
      draft = await read();
    }

    // Apps number their requests from one in every chat, and a project knows a Review by this id alone.
    const facts = [workspaceId, draft.workspaceRevision, draft.basis.refHead, operations, why];
    const reviewed = createHash('sha256').update(stable(facts)).digest('hex').slice(0, 32);
    const { prepared, review, page } = await prepareDraftReview(
      workspaces,
      projectId,
      workspaceId,
      {
        request_id: `${actionId}:review:${reviewed}`,
        expected_workspace_revision: draft.workspaceRevision,
        expected_revision: draft.compositionRevision,
        expected_ref_head: draft.basis.refHead,
        ...(text(why) ? { reason: why } : {}),
      }
    ).catch((error: unknown) => {
      if (!(error instanceof T3xApiError) || error.status >= 500) throw error;
      throw new T3xApiError(
        error.code,
        `The change is saved in the private Draft, but there is no Review yet. ${error.message} After fixing this, send the same request_id and values again.`,
        error.status,
        error.details,
        error.requestId
      );
    });
    const changes = changeLines((draft.writtenChanges ?? draft.netDiff).map(changeLine));
    const warnings = brokenWarnings(prepared.view);
    const about = {
      branch: ref,
      ...(warnings.length ? { warnings } : {}),
      ...(new_branch ? { started_from: from } : {}),
      review_page: page,
      ...changes,
    };
    const committed =
      // The first version has nothing to be compared with, so it goes to main itself.
      commits && (ref !== 'main' || !branch.head_commit_hash)
        ? await commitReview(client, projectId, actionId, prepared.view)
        : { reason: null };
    if ('commit' in committed) {
      const pull = await refreshPullRequest(client, projectId, ref).catch((error: unknown) => {
        // The commit stands. Whoever reads the pull request can run its checks again.
        if (error instanceof T3xApiError) return null;
        throw error;
      });
      return {
        status: 'committed',
        ...about,
        commit: committed.commit,
        ...(pull ? { pull_request: await describePullRequest(client, projectId, pull) } : {}),
        next_step:
          ref === 'main'
            ? 'Say that the project has its first version on main, and give the link. From now on your work goes on a branch: name it in new_branch.'
            : pull
              ? `Say what you committed to ${ref}. Pull request #${pull.number} has it already. An earlier yes to merge does not cover it: follow the next step of the pull request.`
              : `Say what you committed to ${ref}, and go on while there is more to do. When this piece of work is done, show the changes and the link and ask "Can I open a pull request?". If the person already asked for one, call t3x_create_pull_request without asking.`,
        project_id: projectId,
        workspace_id: workspaceId,
        transition_id: prepared.view.transition_id,
      };
    }
    const failed = failedChecks(prepared.view);
    if (failed.length)
      return {
        status: 'check_failed',
        ...about,
        failed_checks: failed,
        ...(hasEdits && !saved ? { includes_earlier_changes: true } : {}),
        next_step: `Nothing is committed. The change waits in the private Draft on the branch ${ref}. Read failed_checks and correct what your change caused: call t3x_propose_change again with ref ${ref}, a new request_id and the corrected values, without new_branch. Do not hand your own mistake to the person. Ask them only when the right value is theirs to choose, or when the problem was there before your change.`,
        project_id: projectId,
        workspace_id: workspaceId,
        transition_id: prepared.view.transition_id,
      };
    return {
      status: 'needs_decision',
      ...about,
      ...(committed.reason ? { not_committed_because: committed.reason } : {}),
      ...(hasEdits && !saved ? { includes_earlier_changes: true } : {}),
      next_step: `Say that the changes wait in the person's private Draft on the branch ${ref}, and show them with this ${review.review_url ? 'link' : 'path on their T3X site'}. The person opens it to commit to ${ref}. Only they can see the Draft. If ${ref} takes changes through a pull request, the page leads to one. ${ref} has not changed.`,
      project_id: projectId,
      workspace_id: workspaceId,
      transition_id: prepared.view.transition_id,
      snapshot_id: review.snapshot_id,
      checks: prepared.view.transition.checks,
    };
  });
