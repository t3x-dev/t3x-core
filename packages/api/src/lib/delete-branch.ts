import { isDeepStrictEqual } from 'node:util';
import { type DraftActionLedger, netDiffCards } from '@t3x-dev/application';
import {
  type AnyDB,
  acquireTransitionPolicyBindingLock,
  type Branch,
  deleteBranch,
  getTransitionPolicyBinding,
  isCommitOnAnotherBranch,
  listOpenWorkspaceDrafts,
  listPullRequestsByProject,
  lockBranch,
  type WorkspaceOwner,
} from '@t3x-dev/storage';

/** Why a branch stays. The message is for the person who wanted to delete it. */
export class BranchStaysError extends Error {
  constructor(
    readonly code:
      | 'NOT_FOUND'
      | 'BRANCH_IS_MAIN'
      | 'BRANCH_MOVED'
      | 'BRANCH_PROTECTED'
      | 'BRANCH_HAS_PULL_REQUEST'
      | 'BRANCH_HAS_DRAFT'
      | 'BRANCH_NOT_MERGED',
    message: string
  ) {
    super(message);
  }
}

/** Work in a draft that is in no commit yet. An empty draft has nothing to lose. */
function hasUncommittedWork(state: Record<string, unknown> | null | undefined): boolean {
  if (!state) return false;
  if (state.schemaEditCandidate || state.schemaPending) return true;
  const ledger = state.authoringLedger as DraftActionLedger | undefined;
  if (ledger && netDiffCards(ledger).length) return true;
  const base = (state.workspaceSchemaBase as { snapshot?: { bindings?: unknown[] } } | null)
    ?.snapshot?.bindings;
  return Boolean(base) && !isDeepStrictEqual(base, state.schemaBindings);
}

/**
 * Deletes the name of a branch, as in GitHub. No commit is changed or removed. It stops where work
 * could get lost, and it says what to do first.
 */
export async function deleteBranchSafely(
  db: AnyDB,
  input: {
    projectId: string;
    name: string;
    expectedHead: string | null;
    unmerged: boolean;
    owner: WorkspaceOwner | null;
  }
): Promise<Branch> {
  const { projectId, name } = input;
  if (name === 'main')
    throw new BranchStaysError('BRANCH_IS_MAIN', 'main is the main branch, so it stays.');
  return db.transaction(async (rawTx) => {
    const tx = rawTx as AnyDB;
    // A new pull request or draft waits for this, and then finds no branch.
    await acquireTransitionPolicyBindingLock(tx, projectId, name);
    const branch = await lockBranch(tx, projectId, name);
    if (!branch) throw new BranchStaysError('NOT_FOUND', `There is no branch called ${name}.`);
    if (branch.headCommitHash !== input.expectedHead)
      throw new BranchStaysError(
        'BRANCH_MOVED',
        `Somebody committed to ${name} in the meantime. Look at it again first.`
      );
    // The rule would go with the branch, and only an owner or admin may lift a rule.
    if (await getTransitionPolicyBinding(tx, projectId, name))
      throw new BranchStaysError(
        'BRANCH_PROTECTED',
        `${name} has a branch rule, so it stays. An owner or admin can lift the rule in Settings first.`
      );
    const active = await listPullRequestsByProject(tx, projectId, [
      'draft',
      'open',
      'checking',
      'ready',
      'blocked',
    ]);
    const open = active.find((item) => item.sourceBranch === name || item.targetBranch === name);
    if (open)
      throw new BranchStaysError(
        'BRANCH_HAS_PULL_REQUEST',
        `Pull request #${open.number} still needs ${name}. Merge or close it first.`
      );
    const drafts = await listOpenWorkspaceDrafts(tx, projectId, name);
    const { owner } = input;
    const waiting = drafts.filter((draft) => hasUncommittedWork(draft.workspace_state));
    const own = waiting.some(
      (draft) =>
        !owner ||
        !draft.owner_principal_id ||
        (draft.owner_principal_id === owner.id && draft.owner_principal_kind === owner.kind)
    );
    if (waiting.length)
      throw new BranchStaysError(
        'BRANCH_HAS_DRAFT',
        own
          ? `Your draft on ${name} has changes that are not committed. Commit or discard them first.`
          : `Somebody else has a draft on ${name} with changes that are not committed. Ask your team to commit or discard them first.`
      );
    if (
      !input.unmerged &&
      branch.headCommitHash &&
      !(await isCommitOnAnotherBranch(tx, projectId, name, branch.headCommitHash))
    )
      throw new BranchStaysError(
        'BRANCH_NOT_MERGED',
        `${name} has commits that are on no other branch.`
      );
    await deleteBranch(tx, projectId, name);
    return branch;
  });
}
