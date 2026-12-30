import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { expect, it } from 'vitest';
import type { NamedChange } from '@/domain/changes/changePresentation';
import { schemaSave } from '@/domain/schemas/schemaSave';

type DraftView = Parameters<typeof schemaSave>[1];

const added = (name: string): NamedChange => ({
  kind: 'added',
  crumbs: ['Trip', name],
  after: 'Text',
});

function draft(overrides: Partial<WorkspaceAuthoringView> = {}): DraftView {
  return {
    netDiff: [],
    base: {},
    current: {},
    moves: [],
    hasChanges: false,
    ...overrides,
  } as unknown as DraftView;
}

const budget = {
  hasChanges: true,
  netDiff: [{ nodeId: 'trip', path: 'trip', before: { budget: 4200 }, after: { budget: 4000 } }],
  base: { trip: { budget: 4200 } },
  current: { trip: { budget: 4000 } },
} as unknown as Partial<WorkspaceAuthoringView>;

it('has nothing to save without a change', () => {
  expect(schemaSave([], draft()).count).toBe(0);
  expect(schemaSave([]).count).toBe(0);
});

it('counts the schema and the values of the draft together', () => {
  expect(schemaSave([added('Budget')], draft()).count).toBe(1);
  expect(schemaSave([added('Budget')], draft(budget)).count).toBe(2);
});

it('names a save after what it changes', () => {
  expect(schemaSave([added('Budget')], draft()).suggestedTitle).toMatch(/^Schema: .*Budget/);
  const both = schemaSave([added('Season')], draft(budget)).suggestedTitle;
  expect(both).toMatch(/Budget/i);
  expect(both).toMatch(/schema/i);
});

it('can save a change that no row shows, such as another version of a module', () => {
  expect(schemaSave([], draft(), true)).toEqual({ count: 1, suggestedTitle: 'Update Schema' });
  expect(schemaSave([], draft({ hasChanges: true, schemaHasChanges: true })).count).toBe(1);
  // A value that waits already explains why the draft differs.
  expect(schemaSave([], draft(budget), true).count).toBe(1);
});
