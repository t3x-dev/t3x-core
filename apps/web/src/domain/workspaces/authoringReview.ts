import type {
  TransitionProtocolValue,
  WorkspaceAuthoringAction,
  WorkspaceAuthoringView,
} from '@t3x-dev/api-client';
import { type SemanticContent, SemanticContentSchema, yamlToTree } from '@t3x-dev/core';
import { REPOSITORY_SEMANTIC_CONTENT_DOMAIN } from '@t3x-dev/core/semantic-content-domain';
import type { WorkspaceYOpsValidationResult } from '@/types/workspaceYops';
import { composeValuesEqual } from './composeObjectChanges';

export type InspectedReviewDraft = Pick<
  WorkspaceAuthoringView,
  'workspaceRevision' | 'compositionRevision' | 'basis' | 'currentSchema'
>;

export function matchesReviewDraft(
  current: WorkspaceAuthoringView,
  expected: InspectedReviewDraft | { workspaceRevision?: number }
) {
  if (
    (current.synchronization &&
      (current.synchronization.required ||
        current.synchronization.currentRefHead !== current.basis.refHead)) ||
    (expected.workspaceRevision !== undefined &&
      current.workspaceRevision !== expected.workspaceRevision)
  )
    return false;
  return (
    !('basis' in expected) ||
    (current.compositionRevision === expected.compositionRevision &&
      current.basis.refName === expected.basis.refName &&
      current.basis.refHead === expected.basis.refHead &&
      current.basis.baseDigest === expected.basis.baseDigest &&
      current.basis.contentEpoch === expected.basis.contentEpoch &&
      current.currentSchema?.schemaHash === expected.currentSchema?.schemaHash &&
      current.currentSchema?.status === expected.currentSchema?.status)
  );
}

export function generatedActionReasons(action: WorkspaceAuthoringAction): string[] {
  const preparation = action.generation?.preparation;
  if (!preparation || typeof preparation !== 'object' || !('bindings' in preparation)) return [];
  if (!Array.isArray(preparation.bindings)) return [];
  return [
    ...new Set(
      preparation.bindings.flatMap((binding) =>
        binding &&
        typeof binding === 'object' &&
        typeof binding.reason === 'string' &&
        binding.reason.trim()
          ? [binding.reason]
          : []
      )
    ),
  ];
}

export function authoringSemanticContent(value: unknown): SemanticContent | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const document = value as Record<string, unknown>;
  if (document.domain !== REPOSITORY_SEMANTIC_CONTENT_DOMAIN) return null;
  const content = document.content;
  if (!content || typeof content !== 'object' || Array.isArray(content)) return null;
  const semantic = content as Record<string, unknown>;
  if (!Array.isArray(semantic.trees) || !Array.isArray(semantic.relations)) return null;
  return { trees: semantic.trees, relations: semantic.relations } as SemanticContent;
}

function reviewSemanticContent(value: TransitionProtocolValue | undefined): SemanticContent | null {
  const semantic = authoringSemanticContent(value);
  if (semantic) return semantic;

  // Older generated drafts saved the semantic tree without its document markers.
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (Object.keys(value).length !== 1) return null;
  const content = value.content;
  if (!content || typeof content !== 'object' || Array.isArray(content)) return null;
  if (Object.keys(content).some((key) => key !== 'trees' && key !== 'relations')) return null;
  const { trees, relations = [] } = content;
  if (!Array.isArray(trees)) return null;
  const normalized = { trees, relations };
  const parsed = SemanticContentSchema.safeParse(normalized);
  if (!parsed.success || !composeValuesEqual(normalized, parsed.data as TransitionProtocolValue))
    return null;
  return parsed.data as SemanticContent;
}

export function authoringReviewDocuments(
  view:
    | (Pick<WorkspaceAuthoringView, 'base' | 'current'> &
        Partial<Pick<WorkspaceAuthoringView, 'selected'>>)
    | null
    | undefined
): {
  baseline: SemanticContent;
  current: SemanticContent;
} | null {
  if (!view) return null;
  // This is a display projection only. Review still freezes and replays the
  // original document on the server; ordinary YAML never gains envelope paths.
  const project = (value: TransitionProtocolValue | undefined): SemanticContent | null => {
    const semantic = reviewSemanticContent(value);
    if (semantic) return semantic;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if ((value as Record<string, unknown>).domain === REPOSITORY_SEMANTIC_CONTENT_DOMAIN)
      return null;
    return {
      trees: Object.entries(value).map(([key, item]) => yamlToTree(key, item)),
      relations: [],
    };
  };
  const baseline = project(view.selected?.before ?? view.base);
  const current = project(view.selected?.after ?? view.current);
  return baseline && current ? { baseline, current } : null;
}

export function authoringDeterministicValidation(
  documents: { baseline: SemanticContent; current: SemanticContent },
  applied: number
): WorkspaceYOpsValidationResult {
  return {
    ok: true,
    applied,
    yops: [],
    baselineTrees: documents.baseline.trees as WorkspaceYOpsValidationResult['baselineTrees'],
    baselineRelations: documents.baseline.relations,
    previewTrees: documents.current.trees as WorkspaceYOpsValidationResult['previewTrees'],
    previewRelations: documents.current.relations,
  };
}
