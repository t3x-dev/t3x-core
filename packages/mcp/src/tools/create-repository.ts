import { T3xApiError } from '@t3x-dev/api-client';
import { repositoryAddress } from './repository-location.js';
import { withTransitionApi } from './transition/index.js';
import type { ToolDef, ToolHandler } from './types.js';

export const createRepositoryDef: ToolDef = {
  name: 't3x_create_repository',
  description: [
    'Create a private repository for the person, in their own account. It starts empty, or as a copy of a public repository.',
    'Use it when the person asks for a new project. Say the name you chose.',
    'To change a public repository of somebody else, make a copy with copy_of, commit there on a branch, and send the changes back with t3x_create_pull_request to_original.',
    'An empty one needs a first version: write it with t3x_propose_change, without ref and new_branch.',
  ].join('\n'),
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', maxLength: 100, description: 'Short, such as japan-trip.' },
      description: {
        type: 'string',
        maxLength: 500,
        description: 'What it is for, in a sentence.',
      },
      copy_of: {
        type: 'string',
        description: 'owner/name of the public repository to start from, with its content.',
      },
    },
    required: ['name'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
};

export const createRepositoryHandler: ToolHandler = async ({ name, description, copy_of }) =>
  withTransitionApi(async (client) => {
    if (typeof name !== 'string' || !name.trim())
      throw new T3xApiError('INVALID_ARGUMENT', 'name must be text.', 400);
    const from =
      copy_of === undefined
        ? null
        : (await client.readPublicRepository(...repositoryAddress(copy_of), { values: 'false' }))
            .use;
    if (copy_of !== undefined && !from?.content)
      throw new T3xApiError('NOT_FOUND', `${copy_of} does not share its content for a copy.`, 404);
    const project = await client.createProject({
      name: name.trim(),
      ...(from?.kind === 'project' && { copy: { project_id: from.projectId, with_content: true } }),
      ...(from?.kind === 'template' && {
        template: { name: from.name, version: from.version, hash: from.hash, with_content: true },
      }),
      ...(typeof description === 'string' && description.trim()
        ? { metadata: { description: description.trim() } }
        : {}),
    });
    return {
      project_id: project.project_id,
      repository: project.canonical_path?.replace(/^\//, ''),
      visibility: project.visibility,
      ...(from && { copy_of }),
      page: project.canonical_path,
    };
  });
