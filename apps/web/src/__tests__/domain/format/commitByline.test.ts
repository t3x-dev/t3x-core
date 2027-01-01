import { expect, it } from 'vitest';
import { commitByline } from '@/domain/format/formatters';

const maya = { kind: 'human' as const, id: 'user:m' };
const name = () => '@maya';

it('says that a person merged, where the record only calls it a decision', () => {
  const merge = { message: '', operation_count: 0, parents: ['a', 'b'], decided_by: maya };
  expect(commitByline(merge as never, name)).toBe('Merged by @maya');
  // Without a name it is the value of a filter, which keeps the recorded role.
  expect(commitByline(merge as never)).toBe('Decided by human user:m');
});

it('never credits a person who only decided with the commit', () => {
  const old = { message: '', operation_count: 0, parents: ['a'], decided_by: maya };
  expect(commitByline(old as never, name)).toBe('Decided by @maya');
});
