import { describe, expect, it } from 'vitest';
import { committedStateDiff } from '@/domain/diff/committedStateDiff';

const edge = { from: 'a', type: 'depends_on', to: 'b' };
const base = { trees: [], relations: [edge] };
describe('committed relation changes', () => {
  it.each([
    { to_project: 'another' },
    { from_project: 'elsewhere' },
    { type: 'contains' },
    { from: 'b', to: 'a' },
  ])('keeps endpoint identity, direction and type for %o', (changed) => {
    const after = { ...edge, ...changed };
    const diff = committedStateDiff(base, { ...base, relations: [after] });
    expect(diff.changes).toEqual([]);
    expect(diff.relations).toMatchObject([
      { kind: 'removed', edge },
      { kind: 'added', edge: after },
    ]);
  });
  it('pairs repeated edges once and does not count reordering as a change', () => {
    const next = { ...edge, to: 'c' };
    expect(
      committedStateDiff(
        { ...base, relations: [edge, next] },
        { ...base, relations: [next, edge, edge] }
      ).relations
    ).toMatchObject([{ kind: 'added', edge }]);
    expect(committedStateDiff(base, base)).toEqual({ changes: [], relations: [] });
  });
  it('marks incomplete relation data as unknown', () => {
    expect(committedStateDiff(base, { trees: [] } as unknown as typeof base).relations).toBeNull();
  });
});
