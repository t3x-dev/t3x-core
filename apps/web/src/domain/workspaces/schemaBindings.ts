import type { StudioSchemaEditCandidate } from '@t3x-dev/api-client';
import type { WorkspaceCandidate, WorkspaceSchemaBinding } from '@/types/workspaces';

export function hasUnappliedSchemaEdit(
  edit: StudioSchemaEditCandidate | null,
  workspace: WorkspaceCandidate,
  effectiveSchemaHash: string | null | undefined = workspace.schemaBindings[0]?.schemaHash
) {
  return Boolean(
    edit &&
      (!edit.authoringDraft?.resultSchemaHash ||
        edit.authoringDraft.resultSchemaHash !== effectiveSchemaHash)
  );
}

export function workspaceSchemaBindingsEqual(
  left: WorkspaceSchemaBinding | undefined,
  right: WorkspaceSchemaBinding | undefined
): boolean {
  if (!left || !right) return left === right;
  return (
    left.canonicalName === right.canonicalName &&
    left.schemaHash === right.schemaHash &&
    left.compositionId === right.compositionId &&
    left.compositionRevision === right.compositionRevision &&
    left.compositionHash === right.compositionHash &&
    left.schemaName === right.schemaName &&
    left.version === right.version
  );
}

export function rebindWorkspaceCandidate(
  candidate: WorkspaceCandidate,
  binding: WorkspaceSchemaBinding,
  updatedAt = candidate.updatedAt
): WorkspaceCandidate {
  if (workspaceSchemaBindingsEqual(candidate.schemaBindings[0], binding)) return candidate;

  const { commitOverride: _commitOverride, ...workspace } = candidate;
  const schemaLabel = `${binding.schemaName} ${binding.version}`;
  return {
    ...workspace,
    status: 'draft',
    updatedAt,
    schemaBindings: replaceCurrentWorkspaceBinding(candidate.schemaBindings, binding),
    schemaCandidate: {
      summary: `Schema binding changed to ${schemaLabel}. Ask the Workspace assistant to propose changes.`,
      fields: [],
    },
    schemaReview: {
      verdict: 'needs_review',
      summary: `The previous candidate was produced under a different Schema and is now stale.`,
      gaps: [`Propose changes against ${schemaLabel}.`],
    },
    yopsDraft: {
      ...candidate.yopsDraft,
      operations: [],
    },
  };
}

function replaceCurrentWorkspaceBinding(
  _bindings: WorkspaceSchemaBinding[],
  nextBinding: WorkspaceSchemaBinding
): WorkspaceSchemaBinding[] {
  return [nextBinding];
}
