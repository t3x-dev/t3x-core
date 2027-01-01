import { describe, expect, it } from 'vitest';
import { checkSchemaFit, normalizeYSchemaObject } from '../src';

const schema = normalizeYSchemaObject({
  yschema: '0.1',
  name: 'plan',
  nodes: {
    goal: {
      required: true,
      requiredSlots: ['title'],
      slots: { title: { type: 'string' }, size: { type: 'number' } },
      children: {
        owner: { required: true, requiredSlots: ['name'], slots: { name: { type: 'string' } } },
      },
    },
    steps: { required: true, repeated: true, slots: { text: { type: 'string' } } },
  },
  relationTypes: { supports: { from: 'steps/*', to: 'goal' } },
  rules: [
    {
      id: 'a-step-supports-the-goal',
      kind: 'required_relation',
      relationType: 'supports',
      from: 'steps/*',
      to: 'goal',
    },
  ],
});

describe('checkSchemaFit', () => {
  it('lists everything an empty content needs, also inside missing sections', () => {
    const { wrong, missing, report } = checkSchemaFit({ schema, tree: {} });
    expect(wrong).toEqual([]);
    expect(report.valid).toBe(false);
    expect(missing.map(({ code, path }) => [code, path])).toEqual([
      ['REQUIRED_NODE_MISSING', 'steps'],
      ['REQUIRED_SLOT_MISSING', 'goal/owner/name'],
      ['REQUIRED_SLOT_MISSING', 'goal/title'],
      ['REQUIRED_RELATION_MISSING', '$relations'],
    ]);
  });

  it('names the entries that a missing link can connect', () => {
    const tree = { goal: { title: 'Go', owner: { name: 'Sam' } }, steps: { one: { text: 'a' } } };
    expect(checkSchemaFit({ schema, tree }).missing).toMatchObject([
      {
        relation: {
          rule: 'a-step-supports-the-goal',
          type: 'supports',
          fromChoices: ['steps/one'],
          toChoices: ['goal'],
        },
      },
    ]);
    const relations = [{ type: 'supports', from: 'steps/one', to: 'goal' }];
    expect(checkSchemaFit({ schema, tree, relations })).toMatchObject({
      wrong: [],
      missing: [],
      report: { valid: true, ready: true },
    });
  });

  it('keeps what does not fit apart from what is missing', () => {
    const { wrong, missing } = checkSchemaFit({
      schema,
      tree: { goal: { title: 'Go', size: 'big', owner: {} }, steps: { one: {} } },
      relations: [{ type: 'supports', from: 'steps/two', to: 'goal' }],
    });
    expect(wrong.map(({ code }) => code)).toEqual(['INVALID_TYPE', 'BROKEN_RELATION_ENDPOINT']);
    expect(missing.map(({ path }) => path)).toEqual(['goal/owner/name']);
  });
});
