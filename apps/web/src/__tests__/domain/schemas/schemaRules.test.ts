import { expect, it } from 'vitest';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';
import {
  fieldChecks,
  nextRuleId,
  replaceSharedRule,
  rulePaths,
} from '@/domain/schemas/schemaRules';

const rows = schemaFieldRows({
  nodes: {
    tasks: {
      repeated: true,
      slots: { title: { type: 'string' }, owner: { type: 'string', const: false } },
    },
    project: { slots: { owner: { type: 'string' } } },
  },
});
it('links exact path mentions, including punctuation, without resolving partial names, unknown nodes or URL fragments', () => {
  expect(
    rulePaths({ description: 'Check tasks/title, tasks/title and project/owner.' }, rows)
  ).toEqual(['tasks/title', 'project/owner']);
  expect(
    rulePaths(
      {
        description:
          'owner Owner /tasks/title tasks/titles https://x/tasks/owner project/missing tasks/*',
      },
      rows
    )
  ).toEqual([]);
  expect(rulePaths({ kind: 'required_relation', from: 'tasks/*', to: 'project/*' }, rows)).toEqual([
    'tasks',
  ]);
  expect(rulePaths({ kind: 'required_relation', from: 'tasks/*', to: 'tasks/*' }, rows)).toEqual([
    'tasks',
  ]);
  expect(fieldChecks(rows.find((r) => r.semanticPath === 'tasks/owner')!)).toContain(
    'Fixed value: false'
  );
});
it('qualifies field requirements by their owning node', () => {
  const rows = schemaFieldRows({
    nodes: {
      tasks: { repeated: true, requiredSlots: ['title'], slots: { title: {} } },
      list: { requiredSlots: ['name'], slots: { name: {} } },
    },
  });
  expect(fieldChecks(rows[1], rows[0])).toEqual(['Required for each item']);
  expect(fieldChecks(rows[3], rows[2])).toEqual(['Required when list is present']);
});
it('does not normalize other YAML entries or reuse an existing rule identifier', () => {
  const rules = [{ id: 'new_rule_2' }, { id: 'new_rule' }];
  expect(nextRuleId(rules)).toBe('new_rule_3');
  expect(replaceSharedRule({ rules: [false, ...rules] }, 1, { id: 'r' }).rules).toEqual([
    false,
    { id: 'r' },
    rules[1],
  ]);
});
