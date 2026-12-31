import { isDeepStrictEqual } from 'node:util';
import type { MergeChoice } from '@t3x-dev/core';
import type { AnyDB } from '@t3x-dev/storage';
import type { StoredMergeDecision } from './merge-draft-decisions';
import {
  decideRepositoryYOpsMerge,
  type RepositoryMergeReview,
  reviewRepositoryYOpsMerge,
} from './repository-state-transition';

type Merge = { projectId: string; sourceDigest: string; targetDigest: string };

/** Taking a change as it is says no more than that a person looked at it. */
export const takesAsItIs = (
  change: RepositoryMergeReview['changes'][number],
  choice: MergeChoice
) => choice === change.from || (change.from === 'both' && typeof choice === 'string');

/**
 * A pull request is taken as a whole, so only a conflict has an answer. This names the places where
 * a decision says something else about a change that merges by itself.
 */
export async function answersBesideConflicts(
  db: AnyDB,
  merge: Merge,
  decision: StoredMergeDecision
): Promise<string[]> {
  const { choices, conflictResolutions } = decision;
  const places = [
    ...(decision.keepRelationsFromSource ? [] : ['relations of the source branch']),
    ...(decision.keepRelationsFromTarget ? [] : ['relations of the target branch']),
  ];
  if (choices && !Object.keys(choices).length) return places;
  const { changes, nodes, prepared } = await reviewRepositoryYOpsMerge({ db, ...merge });
  if (choices)
    return [
      ...places,
      ...changes.flatMap((change) => {
        const choice = choices[change.id];
        return change.conflict || choice === undefined || takesAsItIs(change, choice)
          ? []
          : [change.node + change.path];
      }),
    ];
  places.push(
    ...prepared.onlyInSource.filter((path) => !decision.keepFromSource.includes(path)),
    ...prepared.onlyInTarget.filter((path) => !decision.keepFromTarget.includes(path))
  );
  const clean = await decideRepositoryYOpsMerge({ ...merge, db, choices: {} });
  const sections = new Map(nodes.map((node) => [node.path, node]));
  // A choice about a whole section covers all of its fields.
  const whole = new Set(
    changes.flatMap(({ conflict, node, path }) => (conflict && !path ? [node] : []))
  );
  for (const [path, resolution] of Object.entries(conflictResolutions)) {
    const section = sections.get(path);
    if (section?.status !== 'conflict') {
      if (!isDeepStrictEqual(resolution, clean.conflictResolutions[path])) places.push(path);
      continue;
    }
    if (typeof resolution === 'string' || whole.has(path)) continue;
    const written = ((resolution.edit as { slots?: unknown } | undefined)?.slots ?? {}) as Record<
      string,
      unknown
    >;
    const slots = new Map(section.slots.map((slot) => [slot.key, slot]));
    for (const key of new Set([...slots.keys(), ...Object.keys(written)])) {
      const slot = slots.get(key);
      if (!slot?.conflict && !isDeepStrictEqual(written[key], slot?.merged))
        places.push(`${path}/${key}`);
    }
  }
  return places;
}
