import { pathSteps } from '@/domain/changes/changePresentation';

/** Quotes around a step are optional, so compare without them. */
const steps = (path: string) => pathSteps(path).map((step) => step.replace(/\\?"/g, ''));

function overlap(left: readonly string[], right: readonly string[]) {
  const length = Math.min(left.length, right.length);
  return left.slice(0, length).every((step, index) => step === right[index]);
}

/**
 * The newest edit that wrote each changed field, a part of it, or the object that holds it.
 * `edits` are oldest first.
 */
export function editsByChange<Edit extends { paths?: readonly string[] }>(
  fields: readonly string[],
  edits: readonly Edit[]
): Map<string, Edit> {
  const newest = edits.map((edit) => ({ edit, paths: (edit.paths ?? []).map(steps) })).reverse();
  return new Map(
    fields.flatMap((field) => {
      const wanted = steps(field);
      const match = newest.find(({ paths }) => paths.some((path) => overlap(path, wanted)));
      return match ? [[field, match.edit] as const] : [];
    })
  );
}
