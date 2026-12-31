import {
  type AnyDB,
  acquireTransitionPolicyBindingLock,
  bindTransitionPolicy,
  findBranchByName,
  getTransitionPolicyBinding,
  listProjectsWithSeveralEditors,
} from '@t3x-dev/storage';
import {
  INDEPENDENT_REVIEW_REF_POLICY,
  isPullRequestRule,
  PULL_REQUEST_REF_POLICY,
  SHARED_MAIN_POLICY_URI,
} from './transition-control-plane/applicable-policy';

const MAIN = 'main';

/** A rule that is already there stays. An owner may have chosen it. */
async function protect(db: AnyDB, projectId: string) {
  await acquireTransitionPolicyBindingLock(db, projectId, MAIN);
  if (await getTransitionPolicyBinding(db, projectId, MAIN)) return;
  await bindTransitionPolicy(db, {
    projectId,
    refName: MAIN,
    uri: SHARED_MAIN_POLICY_URI,
    policy: PULL_REQUEST_REF_POLICY.policy,
    actor: { kind: 'service', id: 'service:t3x-shared-main' },
  });
}

/**
 * Lets somebody in. Where that gives a project its second editor, main takes changes
 * through a pull request from now on. This happens once: a later editor does not bring back a rule that an owner lifted.
 */
export function letIn<Result>(
  db: AnyDB,
  place: { namespaceId: string } | { projectId: string },
  add: (db: AnyDB) => Promise<Result>
): Promise<Result> {
  return db.transaction(async (transaction) => {
    const tx = transaction as AnyDB;
    const already = new Set(await listProjectsWithSeveralEditors(tx, { ...place, branch: MAIN }));
    const result = await add(tx);
    for (const projectId of await listProjectsWithSeveralEditors(tx, { ...place, branch: MAIN }))
      if (!already.has(projectId)) await protect(tx, projectId);
    return result;
  });
}

/** The first commit on main cannot come from a branch, so a shared project gets the rule after it. */
export async function protectAfterFirstCommit(db: AnyDB, projectId: string, refName: string) {
  if (refName !== MAIN) return;
  if ((await listProjectsWithSeveralEditors(db, { projectId, branch: MAIN })).length)
    await protect(db, projectId);
}

/** Whether a direct commit on this branch is refused. The first commit has no branch to come from. */
export async function needsPullRequest(
  db: AnyDB,
  { projectId, refName }: { projectId: string; refName: string }
): Promise<boolean> {
  const binding = await getTransitionPolicyBinding(db, projectId, refName);
  // Another reviewer reads a pull request. Only a rule that somebody wrote by hand can differ.
  if (
    !isPullRequestRule(binding) &&
    binding?.resource.uri !== INDEPENDENT_REVIEW_REF_POLICY.resource.uri
  )
    return false;
  return !!(await findBranchByName(db, projectId, refName))?.headCommitHash;
}
