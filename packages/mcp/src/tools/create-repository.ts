import { T3xApiError } from '@t3x-dev/api-client';
import { withTransitionApi } from './transition/index.js';
import type { ToolDef, ToolHandler } from './types.js';

export const createRepositoryDef: ToolDef = {
  name: 't3x_create_repository',
  description: [
    'Create a private repository for the person, in their own account. It starts empty.',
    'Use it when the person asks for a new project. Say the name you chose.',
    'Then write the first version with t3x_propose_change, without ref and new_branch.',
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
    },
    required: ['name'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
};

export const createRepositoryHandler: ToolHandler = async ({ name, description }) =>
  withTransitionApi(async (client) => {
    if (typeof name !== 'string' || !name.trim())
      throw new T3xApiError('INVALID_ARGUMENT', 'name must be text.', 400);
    const project = await client.createProject({
      name: name.trim(),
      ...(typeof description === 'string' && description.trim()
        ? { metadata: { description: description.trim() } }
        : {}),
    });
    return {
      project_id: project.project_id,
      repository: project.canonical_path?.replace(/^\//, ''),
      visibility: project.visibility,
      page: project.canonical_path,
    };
  });
