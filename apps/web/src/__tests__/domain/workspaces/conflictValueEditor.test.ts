import type { TransitionProtocolValue } from '@t3x-dev/api-client';
import { expect, it } from 'vitest';
import { conflictValueEditor } from '@/domain/workspaces/conflictValueEditor';

function editor(
  base: TransitionProtocolValue,
  ours: TransitionProtocolValue,
  theirs: TransitionProtocolValue
) {
  return conflictValueEditor({
    id: 'id',
    path: '/field',
    scope: 'content',
    kind: 'value',
    base: { source: 'base', present: true, value: base },
    ours: { source: 'workspace_draft', present: true, value: ours },
    theirs: { source: 'branch', present: true, value: theirs },
  })!;
}

it('keeps mixed types explicit and distinguishes null from text', () => {
  const field = editor(null, 'false', true);
  expect(field.initial).toBe('"false"');
  expect(field.parse(field.initial)).toBe('false');
  expect(field.parse('false')).toBe(false);
  expect(field.parse('null')).toBeNull();
  expect(() => field.parse('not JSON')).toThrow('Enter valid JSON.');
});

it('requires a complete array if several fields changed and rejects nonfinite members', () => {
  const field = editor([1, 2], [2, 3], [3, 4]);
  expect(field.parse('[4,5]')).toEqual([4, 5]);
  expect(() => field.parse('{}')).toThrow('Enter a JSON array.');
  expect(() => field.parse('[1e999]')).toThrow('JSON numbers must be finite.');
});

it('does not treat moved keys or deleted rows as a single editable leaf', () => {
  const a = { key: 'a', name: 'A' };
  const b = { key: 'b', name: 'B' };
  const moved = editor([a, b], [b, a], [a, { ...b, name: 'C' }]);
  expect(moved.parse(moved.initial)).toEqual([b, a]);
  const deleted = editor([a, b], [a], [a, { ...b, name: 'C' }]);
  expect(deleted.parse(deleted.initial)).toEqual([a]);
  expect(() => deleted.parse('"C"')).toThrow('Enter a JSON array.');
});
