import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { authoringSemanticContent } from './authoringReview';
import { type DraftYOp, draftPathSegment } from './draftStructure';
import { applyDraftOpsToCurrent } from './manualStaging';

function mapping(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Only offer the built-in definition for the single root supported by preparation.
export function hasSinglePrdRoot(current: unknown) {
  const semantic = authoringSemanticContent(current);
  if (semantic) return semantic.trees.length === 1 && semantic.trees[0]?.key === 'prd';
  return mapping(current) && Object.keys(current).length === 1 && Object.hasOwn(current, 'prd');
}

/** A manual relocation, never an implicit reinterpretation of the stored document. */
export function missingDraftRoot(
  view: WorkspaceAuthoringView,
  rootKey: string,
  definition: Record<string, unknown> | null
) {
  const before = view.current;
  if (
    !rootKey ||
    !mapping(before) ||
    Object.hasOwn(before, 'domain') ||
    Object.hasOwn(before, rootKey) ||
    !Object.keys(before).length ||
    !mapping(definition?.nodes)
  )
    return;
  const keys = Object.keys(before);
  const destinations = [rootKey];
  for (const [name, node] of Object.entries(definition.nodes)) {
    if (!mapping(node) || node.repeated || !mapping(node.slots)) continue;
    const slots = node.slots;
    if (keys.every((key) => Object.hasOwn(slots, key))) {
      destinations.push(rootKey + '/' + draftPathSegment(name));
    }
  }
  return { view, before, rootKey, destinations };
}

export type DraftRootPlacement = NonNullable<ReturnType<typeof missingDraftRoot>>;

export function previewDraftRoot(placement: DraftRootPlacement, destination: string) {
  const { before, rootKey, destinations } = placement;
  if (!destinations.includes(destination)) throw new Error('Choose a location in the Schema.');
  const operations: DraftYOp[] = [
    { assert: { path: rootKey, exists: false } },
    { define: { path: rootKey } },
  ];
  if (destination !== rootKey) operations.push({ define: { path: destination } });
  for (const key of Object.keys(before)) {
    const from = draftPathSegment(key);
    operations.push({ move: { from, to: destination + '/' + from } });
  }
  return { operations, after: applyDraftOpsToCurrent(before, operations) };
}
