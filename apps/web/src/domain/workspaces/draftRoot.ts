import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { placeOfPath } from '@t3x-dev/yops';
import { placeOf, splitPlace } from './draftPlaces';
import { type DraftYOp, draftPathSegment } from './draftStructure';
import { applyDraftOpsToCurrent } from './manualStaging';

function mapping(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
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
  // Adding refuses a name that is already there.
  const operations: DraftYOp[] = [{ add: {}, in: '', name: rootKey }];
  if (destination !== rootKey) operations.push({ add: {}, ...splitPlace(destination) });
  const into = placeOfPath(destination);
  for (const key of Object.keys(before)) operations.push({ move: placeOf([key]), in: into });
  return { operations, after: applyDraftOpsToCurrent(before, operations) };
}
