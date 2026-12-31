/**
 * t3x_admin -- manage projects, branches, and pins.
 *
 * Actions:
 *   create_project  -- create a new project
 *   create_branch   -- create a branch in a project
 *   create_pin      -- pin a conversation, turn, or import
 *   delete_pin      -- remove a pin
 */

import { getApiClient } from '../../backend.js';
import { fail, ok, type ToolDef, type ToolHandler } from '../types.js';

// -- Tool definition --

const ACTIONS = ['create_project', 'create_branch', 'create_pin', 'delete_pin'] as const;
const PIN_TYPES = ['conversation', 'conversation_turn', 'import'] as const;
type Action = (typeof ACTIONS)[number];

export const adminDef: ToolDef = {
  name: 't3x_admin',
  description: [
    'Manage projects, branches, and pins.',
    '',
    'Actions:',
    '  create_project  -- Create a personal repository with a human credential.',
    '  create_branch   -- Create a branch, optionally pinned to an exact Commit.',
    '  create_pin      -- Pin a source thread or import material for context.',
    '  delete_pin      -- Remove a pin by ID.',
    '',
    'Examples:',
    '  { "action": "create_project", "name": "My Project" }',
    '  { "action": "create_branch", "project_id": "proj_abc", "name": "feature-x" }',
    '  { "action": "create_pin", "project_id": "proj_abc", "type": "conversation", "ref_id": "conv_xyz" }',
    '  { "action": "delete_pin", "pin_id": "pin_abc" }',
  ].join('\n'),
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ACTIONS as unknown as string[],
        description: 'Admin action to perform.',
      },
      name: {
        type: 'string',
        description: 'Name (for create_project or create_branch).',
      },
      project_id: {
        type: 'string',
        description: 'Project ID (for create_branch, create_pin).',
      },
      parent_branch: {
        type: 'string',
        description: 'Parent branch name (optional, for create_branch).',
      },
      head_commit_hash: {
        type: 'string',
        minLength: 1,
        description:
          'Exact Commit digest in this repository to use as the initial branch head (optional, for create_branch).',
      },
      description: {
        type: 'string',
        description: 'Description (optional, for create_branch).',
      },
      type: {
        type: 'string',
        enum: PIN_TYPES,
        description: 'Pin type (for create_pin).',
      },
      ref_id: {
        type: 'string',
        description: 'Reference ID of the item to pin (for create_pin).',
      },
      pin_id: {
        type: 'string',
        description: 'Pin ID (for delete_pin).',
      },
    },
    required: ['action'],
  },
  annotations: {
    readOnlyHint: false,
    idempotentHint: false,
  },
};

// -- Handler --

export const adminHandler: ToolHandler = async (args) => {
  const action = args.action as Action | undefined;

  if (!action || !ACTIONS.includes(action as Action)) {
    return fail(`Missing or invalid "action". Must be one of: ${ACTIONS.join(', ')}.`);
  }

  switch (action) {
    case 'create_project':
      return handleCreateProject(args);
    case 'create_branch':
      return handleCreateBranch(args);
    case 'create_pin':
      return handleCreatePin(args);
    case 'delete_pin':
      return handleDeletePin(args);
  }
};

// -- Action handlers --

async function handleCreateProject(args: Record<string, unknown>) {
  const name = args.name as string | undefined;

  if (!name) return fail('"name" is required for create_project.');

  return ok(await getApiClient().createProject({ name }));
}

async function handleCreateBranch(args: Record<string, unknown>) {
  const projectId = args.project_id as string | undefined;
  const name = args.name as string | undefined;
  const parentBranch = args.parent_branch as string | undefined;
  const description = args.description as string | undefined;
  const headCommitHash = args.head_commit_hash;

  if (!projectId) return fail('"project_id" is required for create_branch.');
  if (!name) return fail('"name" is required for create_branch.');
  if (headCommitHash !== undefined && (typeof headCommitHash !== 'string' || !headCommitHash)) {
    return fail('"head_commit_hash" must be a nonempty Commit digest.');
  }

  const client = getApiClient();
  const input: Parameters<typeof client.createBranch>[0] = {
    project_id: projectId,
    name,
  };
  if (parentBranch !== undefined) input.parent_branch = parentBranch;
  if (description !== undefined) input.description = description;
  if (headCommitHash !== undefined) input.head_commit_hash = headCommitHash;
  return ok(await client.createBranch(input));
}

async function handleCreatePin(args: Record<string, unknown>) {
  const projectId = args.project_id as string | undefined;
  const requestedType = args.type;
  const refId = args.ref_id as string | undefined;

  if (!projectId) return fail('"project_id" is required for create_pin.');
  if (!requestedType) {
    return fail(
      '"type" is required for create_pin. Use "conversation", "conversation_turn", or "import".'
    );
  }
  if (!refId) return fail('"ref_id" is required for create_pin.');

  const type = PIN_TYPES.find((candidate) => candidate === requestedType);
  if (!type) {
    return fail(`Invalid pin type "${requestedType}". Must be one of: ${PIN_TYPES.join(', ')}.`);
  }

  return ok(await getApiClient().createPin(projectId, { type, ref_id: refId }));
}

async function handleDeletePin(args: Record<string, unknown>) {
  const pinId = args.pin_id as string | undefined;

  if (!pinId) return fail('"pin_id" is required for delete_pin.');

  return ok(await getApiClient().deletePin(pinId));
}
