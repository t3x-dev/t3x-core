import type { PromptPolicyRelation } from './types';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeEndpoint(value: string): string {
  return value.replace(/^prompt\//, '').replace(/^\//, '');
}

export function recordsAt(
  tree: Record<string, unknown>,
  key: string
): Array<[string, Record<string, unknown>]> {
  const value = tree[key];
  if (!isRecord(value)) return [];
  return Object.entries(value)
    .filter((entry): entry is [string, Record<string, unknown>] => isRecord(entry[1]))
    .sort(([left], [right]) => left.localeCompare(right));
}

export function relationTargets(
  relations: readonly PromptPolicyRelation[],
  type: string,
  from: string
): string[] {
  const normalizedFrom = normalizeEndpoint(from);
  return [
    ...new Set(
      relations
        .filter(
          (relation) =>
            relation.type === type && normalizeEndpoint(relation.from) === normalizedFrom
        )
        .map((relation) => normalizeEndpoint(relation.to))
    ),
  ].sort();
}
