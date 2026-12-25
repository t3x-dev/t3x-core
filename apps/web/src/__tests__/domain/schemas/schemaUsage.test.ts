import type { WorkspaceSchemaDefinitionSnapshot } from '@t3x-dev/api-client';
import { describe, expect, it } from 'vitest';
import { bindingFields } from '@/domain/schemas/schemaReading';
import { schemaUsage, usageLabels, visibleSchemaRows } from '@/domain/schemas/schemaUsage';

const binding: WorkspaceSchemaDefinitionSnapshot = {
  status: 'bound',
  schemaHash: 'sha256:test',
  bindings: [{ rootKey: 'candidate' }],
  definition: {
    nodes: {
      tasks: {
        repeated: true,
        slots: {
          done: { type: 'boolean' },
          title: { type: 'string', description: 'Heading' },
          extra: { type: 'json' },
        },
      },
      detail: { slots: { title: { type: 'string' } } },
    },
  },
};
const fields = bindingFields(binding);
const { rows } = fields;
const key = (name: string) => rows.find((r) => r.semanticPath === name)!.path;
const snapshot = {
  trees: [
    {
      key: 'candidate',
      slots: {},
      children: [
        {
          key: 'tasks',
          slots: {},
          children: [
            {
              key: 'first',
              slots: { done: false, title: 'Ada', extra: { done: true } },
              children: [],
            },
            { key: 'second', slots: { done: true }, children: [] },
          ],
        },
        { key: 'detail', slots: { title: 'Lin' }, children: [] },
      ],
    },
  ],
};
describe('Used locations in a bound snapshot', () => {
  it('counts instances, preserves false and never infers a missing or nested slot', () => {
    const uses = schemaUsage(fields, snapshot);
    expect(uses.get(key('tasks'))?.map((u) => u.path)).toEqual([
      'candidate/tasks/first',
      'candidate/tasks/second',
    ]);
    expect(uses.get(key('tasks/done'))?.map((u) => u.value)).toEqual([false, true]);
    expect(uses.get(key('tasks/title'))).toEqual([
      { path: 'candidate/tasks/first/title', value: 'Ada' },
    ]);
    expect(uses.get(key('detail/title'))).toEqual([
      { path: 'candidate/detail/title', value: 'Lin' },
    ]);
    expect(uses.get(key('tasks/extra'))?.[0].value).toEqual({ done: true });
    expect([...usageLabels(uses.get(key('tasks/done'))!).values()]).toEqual(['first', 'second']);
  });
  it('does not allow a duplicate address to open a possibly different value', () => {
    const duplicate = structuredClone(snapshot);
    const members = duplicate.trees[0].children[0].children;
    members.push(members[0]);
    const uses = schemaUsage(fields, duplicate);
    expect(uses.get(key('tasks/done'))).toEqual([
      { path: 'candidate/tasks/second/done', value: true },
    ]);
    expect(uses.has(key('tasks/title'))).toBe(false);
  });
  it('finds ancestors of matching fields without changing the collapsed set', () => {
    const closed = new Set([key('tasks')]);
    const visible = (q: string) => visibleSchemaRows(rows, q, closed).map((r) => r.semanticPath);
    expect(visible('  heading ')).toEqual(['tasks', 'tasks/title']);
    expect(visible('boolean')).toEqual(['tasks', 'tasks/done']);
    expect(visible('')).toEqual(['tasks', 'detail', 'detail/title']);
    expect(visible('unrelated')).toEqual([]);
  });
});
