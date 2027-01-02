import { T3xApiError, type T3xClient } from '@t3x-dev/api-client';
import { getApiClient } from '../backend.js';
import { apiToolError, fail, ok, type ToolDef, type ToolHandler } from './types.js';

const BRANCH_PAGE_SIZE = 100;

export const REPOSITORY = { type: 'string', description: 'Repository address, owner/name.' };

export const repositoryLocationDef: ToolDef = {
  name: 't3x_resolve_repository',
  description:
    'Resolve an owner/name repository address and an explicit branch to the canonical path, stable project ID, and exact observed branch head. An existing empty branch has a null head. Requires the API backend.',
  inputSchema: {
    type: 'object',
    properties: {
      repository: { type: 'string', description: 'Current or historical owner/name address.' },
      ref: { type: 'string', description: 'Exact branch name, for example main or feature/docs.' },
    },
    required: ['repository', 'ref'],
  },
  annotations: { readOnlyHint: true, idempotentHint: true },
};

export const repositoryLocationHandler: ToolHandler = async ({ repository, ref }, options) => {
  if (typeof ref !== 'string' || ref.length === 0) {
    return fail('ref must be an explicit branch name.');
  }
  const client = getApiClient();

  try {
    const address = await findRepository(client, repository);
    const branch = await findApiBranch(
      client,
      address.project_id,
      ref,
      options?.skipMainBranchInitialization
    );
    if (branch) {
      return ok({
        project_id: address.project_id,
        canonical_path: address.canonical_path,
        ref: branch.name,
        head_commit_hash: branch.head_commit_hash,
      });
    }
    return fail(
      JSON.stringify({
        error: { code: 'BRANCH_NOT_FOUND', message: 'Branch not found.', status: 404 },
      })
    );
  } catch (error) {
    if (!(error instanceof T3xApiError)) throw error;
    return apiToolError(error);
  }
};

/** People say the name of a project, not its address. The app can look the address up by itself. */
const FIND_IT =
  'Do not ask the person for the address. List their projects with t3x_query target=projects, and send the canonical_path of the one they mean.';

/** The same for a public repository of somebody else. */
export const FIND_PUBLIC = 'Search for it with t3x_public action=find.';

export function repositoryAddress(
  repository: unknown,
  hint = FIND_IT
): [owner: string, name: string] {
  const parts =
    typeof repository === 'string' ? repository.match(/^\/?([^/\s]+)\/([^/\s]+)$/) : null;
  if (!parts || parts.slice(1).some((part) => part === '.' || part === '..'))
    throw new T3xApiError(
      'INVALID_ARGUMENT',
      `repository must be an owner/name address. ${hint}`,
      400
    );
  return [parts[1]!, parts[2]!];
}

/** What an owner/name address stands for. An app that guessed it learns where to look it up. */
export async function findRepository(client: T3xClient, repository: unknown) {
  const [owner, name] = repositoryAddress(repository);
  return client.resolveRepository(owner, name).catch((error: unknown) => {
    if (error instanceof T3xApiError && error.status === 404)
      throw new T3xApiError(
        error.code,
        `There is no repository ${owner}/${name} that this person can open. ${FIND_IT}`,
        404,
        error.details,
        error.requestId
      );
    throw error;
  });
}

/** The project behind an owner/name address. */
export async function repositoryProject(client: T3xClient, repository: unknown) {
  return (await findRepository(client, repository)).project_id;
}

/** The same, also where the person is only a visitor of a public project. */
export async function repositoryOrPublic(
  client: T3xClient,
  repository: unknown
): Promise<{ projectId: string; visitor: boolean }> {
  const [owner, name] = repositoryAddress(repository);
  try {
    return {
      projectId: (await client.resolveRepository(owner, name)).project_id,
      visitor: false,
    };
  } catch (error) {
    if (!(error instanceof T3xApiError) || ![403, 404].includes(error.status)) throw error;
    const found = await client
      .readPublicRepository(owner, name, { values: 'false' })
      .catch((missing: unknown) => {
        throw missing instanceof T3xApiError && missing.status === 404 ? error : missing;
      });
    return { projectId: found.project.projectId, visitor: true };
  }
}

/** One branch of an owner/name address. */
export async function repositoryBranch(
  client: T3xClient,
  repository: unknown,
  ref: unknown,
  options?: Parameters<ToolHandler>[1]
) {
  const projectId = await repositoryProject(client, repository);
  if (typeof ref !== 'string' || !ref.trim())
    throw new T3xApiError('INVALID_ARGUMENT', 'ref must be a branch name.', 400);
  const branch = await findApiBranch(client, projectId, ref, options?.skipMainBranchInitialization);
  if (!branch) throw new T3xApiError('BRANCH_NOT_FOUND', `Branch ${ref} not found.`, 404);
  return { projectId, branch };
}

export async function findApiBranch(
  client: T3xClient,
  projectId: string,
  ref: string,
  skipMainBranchInitialization?: true
) {
  for (let offset = 0; ; offset += BRANCH_PAGE_SIZE) {
    const { branches } = await client.listBranches(projectId, {
      limit: BRANCH_PAGE_SIZE,
      offset,
      ...(skipMainBranchInitialization ? { initialize_main: '0' } : {}),
    });
    const branch = branches.find((entry) => entry.name === ref);
    if (branch) return branch;
    if (branches.length < BRANCH_PAGE_SIZE) return null;
  }
}
