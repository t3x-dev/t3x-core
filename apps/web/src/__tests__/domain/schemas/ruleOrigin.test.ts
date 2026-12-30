import type { AssistantSchemaSettingsView } from '@t3x-dev/api-client';
import { describe, expect, it } from 'vitest';
import {
  findRuleOrigin,
  type RuledCommit,
  recordedRules,
  ruleProposal,
} from '@/domain/schemas/ruleOrigin';

const schema = (maximum: number, required = true) =>
  ({
    status: 'bound',
    bindings: [],
    schemaHash: `sha256:${maximum}`,
    definition: {
      nodes: {
        trip: {
          slots: { budget: { type: 'integer', maximum }, title: { type: 'string' } },
          requiredSlots: required ? ['budget'] : [],
        },
      },
    },
  }) as unknown as Parameters<typeof recordedRules>[0];

const commit = (hash: string, parents: string[], rules: RuledCommit['rules']) =>
  ({ hash, parents, project_id: 'p', rules }) as RuledCommit;

const reader = (commits: RuledCommit[]) => async (hash: string) =>
  commits.find((item) => item.hash === hash) as RuledCommit;

describe('The commit behind a rule', () => {
  it('names the commit that last changed the rule, and not a later one', async () => {
    const commits = [
      commit('4', ['3'], recordedRules(schema(9000))),
      commit('3', ['2'], recordedRules(schema(9000))),
      commit('2', ['1'], recordedRules(schema(5000))),
      commit('1', [], recordedRules(schema(5000, false))),
    ];
    const find = (path: string, head = commits[0]) => findRuleOrigin(head, path, reader(commits));
    expect(await find('trip/budget')).toMatchObject({ kind: 'commit', commit: { hash: '3' } });
    expect(await find('trip/title')).toMatchObject({ commit: { hash: '1' } });
    // Required belongs to the field, so the section did not change with it.
    expect(await find('trip/budget', commits[2])).toMatchObject({ commit: { hash: '2' } });
    expect(await find('trip')).toMatchObject({ commit: { hash: '1' } });
  });

  it('counts a commit without a schema as one without the rule', async () => {
    const none = recordedRules({ status: 'unbound' } as Parameters<typeof recordedRules>[0]);
    const commits = [commit('2', ['1'], recordedRules(schema(1))), commit('1', [], none)];
    expect(await findRuleOrigin(commits[0], 'trip', reader(commits))).toMatchObject({
      commit: { hash: '2' },
    });
  });

  it('blames no commit when an earlier one has no record of its schema', async () => {
    const commits = [commit('2', ['1'], recordedRules(schema(1))), commit('1', [], undefined)];
    expect(recordedRules(null)).toBeUndefined();
    expect(await findRuleOrigin(commits[0], 'trip', reader(commits))).toEqual({
      kind: 'older',
      value: undefined,
    });
  });
});

it('finds the accepted proposal of a rule under its new name and place', () => {
  const card = (settings: object) => ({ settings }) as AssistantSchemaSettingsView;
  const cards = [
    card({ action: 'add_slot', nodePath: 'trip', name: 'budget', intent: 'First' }),
    card({
      action: 'rename_slot',
      nodePath: 'trip',
      name: 'cost',
      newName: 'budget',
      intent: 'Last',
    }),
    card({ action: 'remove_slot', nodePath: 'trip', name: 'budget', intent: 'Removed' }),
    card({ action: 'add_node', nodePath: '', name: 'days', intent: 'Days' }),
    { cards: [card({ action: 'add_rule', nodePath: '', name: 'days', intent: 'A rule' })] },
  ] as AssistantSchemaSettingsView[];
  expect(ruleProposal(cards, 'trip/budget')?.settings.intent).toBe('Last');
  expect(ruleProposal(cards, 'days')?.settings.intent).toBe('Days');
  expect(ruleProposal(cards, 'trip/cost')).toBeUndefined();
  expect(ruleProposal(undefined, 'days')).toBeUndefined();
});
