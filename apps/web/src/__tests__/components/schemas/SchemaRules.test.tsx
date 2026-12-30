// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { SchemaRules } from '@/components/schemas/SchemaRules';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';

const definition = {
  nodes: {
    tasks: {
      repeated: true,
      slots: { title: { type: 'string', minLength: 1 }, owner: { type: 'string' } },
      requiredSlots: ['title'],
    },
    project: {},
  },
  relationTypes: { belongs_to: { from: 'tasks/*', to: 'project' } },
  rules: [
    {
      id: 'needs_link',
      kind: 'required_relation',
      relationType: 'belongs_to',
      from: 'tasks/*',
      to: 'project',
    },
    { id: 'guidance', description: 'Check tasks/title and tasks/owner.' },
  ],
};
it('distinguishes required connections, written advice and constraints with exact Structure targets', () => {
  const go = vi.fn();
  const { rerender } = render(<SchemaRules definition={definition} onInspectField={go} />);
  const shared = within(screen.getByRole('region', { name: 'Shared rules' }));
  expect(
    shared.getByText(
      'Across all matching items, require at least one belongs_to connection from tasks/* to project.'
    )
  ).toBeVisible();
  expect(shared.getByText('Guideline')).toBeVisible();
  expect(shared.queryByRole('button', { name: /Edit rule/ })).not.toBeInTheDocument();
  fireEvent.click(shared.getByText('needs_link'));
  fireEvent.click(shared.getByRole('button', { name: 'Open tasks in the fields' }));
  expect(go).toHaveBeenCalledWith('tasks');
  expect(screen.getByText(/At least 1/)).toBeVisible();
  rerender(<SchemaRules definition={definition} ruleField="tasks/owner" onInspectField={go} />);
  expect(screen.queryByText('needs_link')).not.toBeInTheDocument();
  fireEvent.click(shared.getByText('guidance'));
  fireEvent.click(shared.getByRole('button', { name: 'Open tasks/title in the fields' }));
  expect(go).toHaveBeenCalledWith('tasks/title');
});
it('inserts an explicit path as text and can add or remove a checked connection without changing the existing rules', () => {
  const changed = vi.fn();
  function Editor() {
    const [schema, setSchema] = useState<SchemaDefinition>(definition);
    return (
      <SchemaRules
        definition={schema}
        onChange={(next) => {
          setSchema(next);
          changed(next);
        }}
      />
    );
  }
  render(<Editor />);
  fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
  fireEvent.change(screen.getByLabelText('Insert a field path in new_rule'), {
    target: { value: 'tasks/owner' },
  });
  expect(changed).toHaveBeenLastCalledWith({
    ...definition,
    rules: [...definition.rules, { id: 'new_rule', description: 'tasks/owner' }],
  });
  fireEvent.change(screen.getByLabelText('kind for rule new_rule'), {
    target: { value: 'required_relation' },
  });
  expect(screen.getByLabelText('From node for rule new_rule')).toHaveValue('tasks/*');
  expect(screen.getByLabelText('To node for rule new_rule')).toHaveValue('project');
  fireEvent.click(screen.getByRole('button', { name: 'Remove rule new_rule' }));
  expect(changed).toHaveBeenLastCalledWith(definition);
});
it('opens a rule to read it, and shows its inputs only after Edit', () => {
  render(<SchemaRules definition={definition} onChange={vi.fn()} />);
  const shared = within(screen.getByRole('region', { name: 'Shared rules' }));
  fireEvent.click(shared.getByText('guidance'));
  expect(shared.queryByRole('textbox')).not.toBeInTheDocument();
  fireEvent.click(shared.getByRole('button', { name: 'Edit rule guidance' }));
  expect(shared.getByLabelText('Description for rule guidance')).toBeVisible();
  fireEvent.click(shared.getByRole('button', { name: 'Done editing rule guidance' }));
  expect(shared.queryByRole('textbox')).not.toBeInTheDocument();
  // Another row opens to read as well.
  fireEvent.click(shared.getByRole('button', { name: 'Edit rule guidance' }));
  fireEvent.click(shared.getByText('needs_link'));
  expect(shared.queryByRole('textbox')).not.toBeInTheDocument();
  expect(shared.getByRole('button', { name: 'Edit rule needs_link' })).toBeVisible();
});
