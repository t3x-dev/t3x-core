import {
  type AnyDB,
  findWorkspaceDraft,
  getTransitionProposalMembership,
  getTransitionRefHead,
  readAgentDelegation,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { evaluateProjectAccess } from './project-access';
import {
  activeGrant,
  isRepositoryDelegationKey,
  type StoredDelegation,
} from './repository-agent-delegation';

/** The two-way diff is a read whose project is in the POST body. An invalid diff
 * must not fall back to the query string when choosing a connection's key. */
export async function delegatedDiffProject(c: Context, path: string) {
  if (c.req.method !== 'POST' || path !== 'diff/two-way') return undefined;
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  const project = body?.project_id;
  if (
    typeof project !== 'string' ||
    !project.trim() ||
    c.req.queries('project_id')?.some((id) => id !== project) ||
    ![body?.base_commit_hash, body?.target_commit_hash].every(
      (hash) => typeof hash === 'string' && /^sha256:[0-9a-f]{64}$/.test(hash)
    )
  )
    return null;
  return project;
}

/** A branch to make or delete names its project in the body, which may not disagree with the query. */
export async function delegatedBranchProject(c: Context, path: string) {
  if (!['POST', 'DELETE'].includes(c.req.method) || path !== 'branches') return undefined;
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  const project = body?.project_id;
  if (
    typeof project !== 'string' ||
    !project.trim() ||
    c.req.queries('project_id')?.some((id) => id !== project) ||
    // Commits that are on no other branch are for a person to give up.
    (c.req.method === 'DELETE' && body?.unmerged === true)
  )
    return null;
  return project;
}

/**
 * Whether this request decides a change on a branch, never on main. Only an app that was connected
 * for branch work has this right. Main takes its changes through a pull request. Only the first
 * version of an empty project goes to main itself, because there is nothing to compare it with.
 */
export async function decidesOnOwnBranch(c: Context, db: AnyDB, grant: StoredDelegation) {
  const path = c.req.path.replace(/^\/(?:api\/)?v1\//, '');
  const [, project, transition] = path.match(/^projects\/([^/]+)\/transitions\/([^/]+)\//) ?? [];
  if (!project || !transition || decodeURIComponent(project) !== grant.projectId) return false;
  const member = await getTransitionProposalMembership(
    db,
    grant.projectId,
    decodeURIComponent(transition)
  );
  if (member === null) return false;
  if (member.refName !== 'main') return true;
  // The decision and the commit both name the empty main, so neither holds once it has a version.
  const main = await getTransitionRefHead(db, { projectId: grant.projectId, refName: 'main' });
  return main !== null && main.head === null;
}

// A delegated credential represents ordinary repository work. In particular it cannot
// manage accounts, other credentials, branch protection, shared delivery or repository setup.
export async function allowsRepositoryDelegationRequest(c: Context, db: AnyDB, id: string) {
  const grant = await readAgentDelegation(db, id);
  if (grant === null && !isRepositoryDelegationKey(id)) return true;
  if (!activeGrant(grant) || !grant.projectId || !grant.userId) return false;
  c.set('managedRepositoryDelegation', true);
  const path = c.req.path.replace(/^\/(?:api\/)?v1\//, '');
  const method = c.req.method;
  const diffProject = await delegatedDiffProject(c, path);
  if (diffProject !== undefined && diffProject !== grant.projectId) return false;
  const read = method === 'GET' || method === 'HEAD';
  const project = path.match(/^projects\/([^/]+)(?:\/(.*))?$/);
  const target = project?.[2] ?? '';
  // Everyone who reads a project can write in its issues. The route decides who may close one.
  const writesIssue = method === 'POST' && /^issues(?:\/\d+\/events)?$/.test(target);
  const humanAccess = await evaluateProjectAccess(
    db,
    grant.projectId,
    { userId: grant.userId, projectId: null, principalKind: 'human' },
    read || diffProject || writesIssue ? 'project:read' : 'project:edit'
  );
  if (!humanAccess.allowed) return false;
  // The route verifies the membership of both commits in this exact project.
  if (diffProject) return true;
  const branchProject = await delegatedBranchProject(c, path);
  if (branchProject !== undefined)
    return (
      branchProject === grant.projectId &&
      grant.mode !== 'read' &&
      !grant.branchOnly &&
      (method === 'POST' || (grant.branchWork && grant.mode === 'commit'))
    );
  if (
    read &&
    (path === 'auth/me/credential' ||
      path === 'projects' ||
      path === 'yschema/catalog' ||
      path === 'explore/schema-release' ||
      path === 'llm/models' ||
      /^repositories\/[^/]+\/[^/]+$/.test(path))
  )
    return true;
  if (
    read &&
    /^(branches(?:\/current)?|conversations|commits(?:\/[^/]+(?:\/(?:export|history|operations))?)?)$/.test(
      path
    )
  )
    return c.req.query('project_id') === grant.projectId;
  if (read && /^(?:conversations\/[^/]+|turns(?:\/[^/]+(?:\/chain)?)?)$/.test(path)) return true;
  // These resource lookups perform their own exact project and Workspace owner checks.
  if (read && /^yschema-validation-runs\/[^/]+$/.test(path)) return true;
  if (!project || decodeURIComponent(project[1]!) !== grant.projectId) return false;
  if (read)
    return (
      target === '' ||
      target === 'yschema/catalog' ||
      /^(?:commits|workspaces|transitions|sources|source-ingestions|materials|schema-studio|yschema-validation|state-overview|branches|reading|pull-request-comments|pull-requests|issues|original)(?:\/|$)/.test(
        target
      )
    );
  if (grant.mode === 'read') return false;
  if (method === 'POST' && /^schema-studio\/(?:preview|preparation\/[^/]+\/preview)$/.test(target))
    return true;
  // A design only waits for a person, who sees it filled before anyone else does.
  if (method === 'PUT' && target === 'page-designs/proposed') return true;
  if (writesIssue) return true;
  // The changes of a copy, for the public project it came from. Its owner decides there.
  if (method === 'POST' && target === 'original/pull-requests')
    return grant.branchWork && grant.mode === 'commit' && !grant.branchOnly;
  // The whole life of a pull request. The merge also asks for the owner's switch.
  if (
    method === 'POST'
      ? /^pull-requests(?:\/\d+\/(?:checks\/rerun|update-branch|merge|close|reopen|comments(?:\/[^/]+\/resolution)?))?$/.test(
          target
        )
      : method === 'PATCH' && /^pull-requests\/\d+$/.test(target)
  )
    return grant.branchWork && grant.mode === 'commit' && !grant.branchOnly;
  const json = async () => {
    try {
      return (await c.req.raw.clone().json()) as Record<string, unknown>;
    } catch {
      return {};
    }
  };
  const permittedRef = (ref: unknown) =>
    typeof ref === 'string' && ref.length > 0 && (!grant.branchOnly || grant.branch === ref);
  const workspace = async (ws: unknown) => {
    if (typeof ws !== 'string') return false;
    const draft = await findWorkspaceDraft(db, grant.projectId!, ws);
    return draft !== null && permittedRef(draft.target_branch ?? 'main');
  };
  if (method === 'POST' && target === 'workspaces') return permittedRef((await json()).ref);
  if (method === 'POST' && /^(?:source-ingestions\/[^/]+|yschema-validation\/runs)$/.test(target))
    return true;
  if (method === 'POST' && /^(?:transitions|proposal-generations)$/.test(target))
    return workspace((await json()).workspace_id);
  const transition = target.match(/^transitions\/([^/]+)\/(verify|decisions|commits)$/);
  if (method === 'POST' && transition) {
    if (transition[2] !== 'verify' && grant.mode !== 'commit') return false;
    const member = await getTransitionProposalMembership(
      db,
      grant.projectId,
      decodeURIComponent(transition[1]!)
    );
    return member !== null && permittedRef(member.refName);
  }
  const draft = target.match(
    /^workspaces\/([^/]+)\/(authoring(?:\/(?:actions|schema-actions|reviews|content-restores|candidates\/[^/]+\/publication|reconciliation(?:\/preparations)?))?|extraction-proposals|transition\/review)$/
  );
  if (method === 'POST' && draft)
    return (
      (grant.schemaWrite || draft[2] !== 'authoring/schema-actions') &&
      workspace(decodeURIComponent(draft[1]!))
    );
  const edit = target.match(/^schema-studio\/edit-candidates\/([^/]+)$/);
  if (method === 'PUT' && edit && grant.schemaWrite) return workspace(decodeURIComponent(edit[1]!));
  return false;
}
