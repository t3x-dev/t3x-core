/**
 * t3x_diff -- compare two commits and return a structured diff.
 *
 * The API loads both commits and compares their values.
 */

import { getApiClient } from '../../backend.js';
import { fail, ok, type ToolDef, type ToolHandler } from '../types.js';

// -- Tool definition --

export const diffDef: ToolDef = {
  name: 't3x_diff',
  description: [
    'Compare two commits and return a structured diff.',
    '',
    'Returns identical nodes, modified nodes (with slot-level diffs),',
    'nodes only in base, nodes only in target, and relation changes. Ordinary YOps documents return JSON Pointer changes with exact before/after values.',
    '',
    'Example:',
    '  { "base": "sha256:aaa", "target": "sha256:bbb" }',
  ].join('\n'),
  inputSchema: {
    type: 'object',
    properties: {
      base: {
        type: 'string',
        description: 'Commit hash of the base (older) commit.',
      },
      target: {
        type: 'string',
        description: 'Commit hash of the target (newer) commit.',
      },
      project_id: {
        type: 'string',
        description: 'Project ID required to resolve CommitV2 membership.',
      },
    },
    required: ['base', 'target', 'project_id'],
  },
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
  },
};

// -- Handler --

export const diffHandler: ToolHandler = async (args) => {
  const base = args.base as string | undefined;
  const target = args.target as string | undefined;
  const projectId = args.project_id as string | undefined;

  if (!base) {
    return fail('"base" is required.\nProvide the commit hash of the base (older) commit.');
  }
  if (!target) {
    return fail('"target" is required.\nProvide the commit hash of the target (newer) commit.');
  }
  if (!projectId) {
    return fail('"project_id" is required to resolve CommitV2 membership.');
  }

  return ok(
    await getApiClient().compareCommittedStates({
      base_commit_hash: base,
      target_commit_hash: target,
      project_id: projectId,
    })
  );
};
