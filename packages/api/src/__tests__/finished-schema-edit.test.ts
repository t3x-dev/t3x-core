import { expect, it } from 'vitest';
import { hasWaitingSchemaEdit, withoutFinishedSchemaEdit } from '../lib/finished-schema-edit';

const workspace = (edited: string | undefined, used: string, committed: string) => ({
  title: 'Main',
  schemaEditCandidate: { candidateId: 'edit', authoringDraft: { resultSchemaHash: edited } },
  schemaBindings: [{ schemaHash: used }],
  workspaceSchemaBase: { refHead: 'head', snapshot: { schemaHash: committed } },
});

it('drops an edit that the Workspace already used when a newer Schema arrives', () => {
  const finished = workspace('sha256:one', 'sha256:one', 'sha256:one');
  expect(hasWaitingSchemaEdit(finished)).toBe(false);
  const next = withoutFinishedSchemaEdit(finished, 'sha256:two');
  expect(next).not.toHaveProperty('schemaEditCandidate');
  expect(next).toMatchObject({ title: 'Main', schemaBindings: [{ schemaHash: 'sha256:one' }] });
  // The same Schema undoes nothing, so its record stays.
  expect(withoutFinishedSchemaEdit(finished, 'sha256:one')).toBe(finished);
});

it('keeps an edit that nobody used yet, and one that no Commit holds yet', () => {
  const unused = workspace('sha256:mine', 'sha256:one', 'sha256:one');
  expect(hasWaitingSchemaEdit(unused)).toBe(true);
  expect(withoutFinishedSchemaEdit(unused, 'sha256:two')).toBe(unused);
  expect(hasWaitingSchemaEdit(workspace('sha256:mine', 'sha256:mine', 'sha256:one'))).toBe(true);
  // An old record does not say what it led to.
  expect(hasWaitingSchemaEdit(workspace(undefined, 'sha256:one', 'sha256:one'))).toBe(true);
  expect(hasWaitingSchemaEdit({ schemaBindings: [] })).toBe(false);
});
