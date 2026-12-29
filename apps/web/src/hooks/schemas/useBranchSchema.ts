'use client';

import { hasAuthoring } from '@/domain/workspaces/selectors';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { useSchemaDraftStatus } from './useSchemaDraftStatus';
import { useStudioSchemaEditCandidate } from './useStudioSchemaEditCandidate';

/** State and Schema must agree on what was saved and what the branch draft actually uses. */
export function useBranchSchema(workspace: WorkspaceCandidate | undefined, readCandidate: boolean) {
  const draft = useSchemaDraftStatus(
    workspace?.projectId ?? '',
    workspace?.id ?? '',
    workspace?.revision,
    hasAuthoring(workspace)
  );
  const target = readCandidate ? workspace : undefined;
  const edit = useStudioSchemaEditCandidate(
    target?.projectId ?? '',
    target?.id ?? '',
    target?.revision,
    target?.schemaActivity?.hasEditCandidate === false,
    target?.targetBranch
  );
  const effective =
    workspace && draft.view?.basis.refName === workspace.targetBranch
      ? draft.view.currentSchema
      : undefined;
  const candidate = target && edit.candidate?.workspaceId === target.id ? edit.candidate : null;
  const resultHash =
    candidate?.authoringDraft?.resultSchemaHash ?? candidate?.draftPreview?.saved.schemaHash;
  const hasCandidate = !!candidate && (!resultHash || resultHash !== effective?.schemaHash);
  const notAdopted =
    effective?.status === 'unbound' ||
    (effective?.status === 'bound' && !!resultHash && resultHash !== effective.schemaHash);
  const candidateDetail =
    candidate && hasCandidate ? (notAdopted ? 'Not in use yet' : 'Saved') : undefined;
  const error =
    draft.error ||
    edit.error ||
    (draft.view && !effective
      ? 'The draft definition could not be verified on this branch.'
      : edit.candidate && target && !candidate
        ? 'These changes belong to another draft.'
        : undefined);
  return {
    draft,
    edit,
    candidate,
    candidateDetail,
    notAdopted,
    effective,
    resultHash,
    hasCandidate,
    error,
    loading: draft.loading || edit.loading,
  };
}
