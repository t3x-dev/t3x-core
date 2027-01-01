import type {
  AssistantSchemaSettingsInput,
  AssistantSchemaSettingsView,
} from '@t3x-dev/api-client';
import { describe, expect, it } from 'vitest';
import {
  isUndecided,
  proposalEffect,
  proposalHeadline,
  schemaProposals,
} from '@/domain/schemas/schemaProposals';

const change = (
  settings: Partial<AssistantSchemaSettingsInput>,
  view: Partial<AssistantSchemaSettingsView> = {}
): AssistantSchemaSettingsView => ({
  settingsId: settings.name ?? 'phone',
  revision: 1,
  status: 'pending',
  conversationId: 'chat',
  workspaceRevision: 2,
  schemaHash: 'hash',
  settings: {
    action: 'add_slot',
    nodePath: 'product',
    name: 'phone',
    definition: { type: 'string' },
    required: true,
    intent: 'Add a phone number',
    ...settings,
  },
  ...view,
});

describe('Schema changes proposed in a chat', () => {
  it('says a rule with its own function in the sentence of that function', () => {
    const [row] = schemaProposals(
      change({
        action: 'add_rule',
        nodePath: '',
        name: 'long_trip',
        definition: {
          kind: 'condition',
          check: 'rest_on_long_trip',
          fields: ['start', 'end'],
          function: { says: 'A long trip needs a rest day', takes: ['from', 'to'] },
        },
      })
    );
    expect(row).toMatchObject({
      kind: 'added',
      after: 'Own function: A long trip needs a rest day',
    });
  });

  it('says each kind of change in the words its own row uses', () => {
    const rows = [
      change({}),
      change(
        { action: 'edit_slot', definition: { type: 'number' }, required: false },
        { currentDefinition: { type: 'string', required: true } }
      ),
      change({ action: 'remove_slot', definition: {} }, { currentDefinition: { type: 'string' } }),
      change({ action: 'rename_slot', newName: 'mobile', definition: {} }),
      change({ action: 'move_slot', targetNodePath: 'contact', definition: {} }),
      change({
        action: 'add_relation',
        nodePath: '',
        name: 'needs',
        definition: { from: 'product', to: 'contact', acyclic: true },
      }),
    ].map((card) => schemaProposals(card)[0]!);
    expect(
      rows.map(({ kind, crumbs, before, after }) => ({ kind, crumbs, before, after }))
    ).toEqual([
      { kind: 'added', crumbs: ['Product', 'Phone'], before: undefined, after: 'Text · Required' },
      {
        kind: 'edited',
        crumbs: ['Product', 'Phone'],
        before: 'Text · Required',
        after: 'Number · Optional',
      },
      {
        kind: 'removed',
        crumbs: ['Product', 'Phone'],
        before: 'Text · Optional',
        after: undefined,
      },
      { kind: 'renamed', crumbs: ['Product', 'Mobile'], before: 'phone', after: 'mobile' },
      {
        kind: 'moved',
        crumbs: ['Contact', 'Phone'],
        before: 'product/phone',
        after: 'contact/phone',
      },
      {
        kind: 'added',
        crumbs: ['Needs'],
        before: undefined,
        after: 'product → contact · Prevents cycles',
      },
    ]);
  });

  it('opens one change at a time and names the one the others wait for', () => {
    const section = change({
      action: 'add_node',
      nodePath: '',
      name: 'contact',
      definition: { slots: {} },
    });
    const inside = change({ nodePath: 'contact', name: 'mail' }, { status: 'queued' });
    const other = change({ name: 'price' }, { status: 'queued' });
    const waiting = schemaProposals({ ...section, cards: [section, inside, other] });
    expect(waiting.map(({ state, waitsFor, dependents }) => [state, waitsFor, dependents])).toEqual(
      [
        ['open', undefined, 2],
        ['waiting', 'contact', 0],
        ['waiting', 'contact', 0],
      ]
    );

    const applied = { ...section, status: 'applied' as const };
    const next = schemaProposals({ ...applied, cards: [applied, inside, other] });
    expect(next.map(({ state }) => state)).toEqual(['applied', 'open', 'open']);
    expect(next.filter(isUndecided)).toHaveLength(2);
  });

  it('names the whole proposal once', () => {
    const section = change({
      action: 'add_node',
      nodePath: '',
      name: 'hotels',
      definition: { slots: {} },
    });
    const field = change({ nodePath: 'hotels', name: 'mail' }, { status: 'queued' });
    const other = change({ name: 'price' }, { status: 'queued' });
    const headline = (...cards: AssistantSchemaSettingsView[]) =>
      proposalHeadline(schemaProposals({ ...cards[0]!, cards }));
    expect(headline(other)).toBe('Add Price in Product');
    expect(headline(section, field)).toBe('Add Hotels with 1 field');
    expect(headline(section, field, other)).toBe('3 schema changes');
  });

  it('has nothing to decide in a declined proposal', () => {
    expect(schemaProposals(null)).toEqual([]);
    const [declined] = schemaProposals(change({}, { status: 'cancelled' }));
    expect(declined?.state).toBe('declined');
    expect(isUndecided(declined!)).toBe(false);
  });

  it('says what happens to values that are already in the draft', () => {
    const { settings } = change({
      action: 'remove_slot',
      contentMigration: [{ kind: 'remove', path: 'candidate/product/phone' }],
    });
    expect(proposalEffect(settings)).toEqual({
      text: 'This also removes 1 value from the draft.',
      paths: ['candidate/product/phone'],
    });
    expect(proposalEffect({ ...settings, contentMigration: [] })?.text).toBe(
      'The draft has no values to remove.'
    );
    expect(proposalEffect(change({}).settings)).toBeUndefined();
  });
});
