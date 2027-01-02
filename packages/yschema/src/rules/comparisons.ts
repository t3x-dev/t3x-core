/** The comparisons between two fields, and how a sentence says them. */
export const RULE_COMPARISONS: Readonly<
  Record<string, { says: string; holds: (order: number) => boolean }>
> = {
  on_or_after: { says: 'must be on or after', holds: (order) => order >= 0 },
  after: { says: 'must be after', holds: (order) => order > 0 },
  on_or_before: { says: 'must be on or before', holds: (order) => order <= 0 },
  before: { says: 'must be before', holds: (order) => order < 0 },
  at_least: { says: 'must be at least', holds: (order) => order >= 0 },
  more_than: { says: 'must be more than', holds: (order) => order > 0 },
  at_most: { says: 'must be at most', holds: (order) => order <= 0 },
  less_than: { says: 'must be less than', holds: (order) => order < 0 },
};
