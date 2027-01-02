// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { SchemaRelations } from '@/components/schemas/SchemaRelations';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';
import { relationEndpoints } from '@/domain/schemas/schemaRelations';
import { edited } from './edited';

const tasks = {
  nodes: { tasks: { repeated: true }, project: {} },
  relationTypes: {
    depends_on: {
      from: 'tasks/*',
      to: 'tasks/*',
      acyclic: true,
      description: 'Wait for another task.',
      contentGuidance: 'Resolve prerequisites first.',
    },
    belongs_to: { from: 'tasks/*', to: 'project' },
  },
  rules: [
    {
      id: 'needs_link',
      kind: 'required_relation',
      relationType: 'belongs_to',
      from: 'tasks/*',
      to: 'project',
    },
  ],
};
it('explains the direction and affected rules without exposing controls in a read-only version', () => {
  const { rerender } = render(<SchemaRelations definition={tasks} />);
  fireEvent.click(screen.getByText('depends_on'));
  expect(screen.getByText('Wait for another task.')).toBeVisible();
  expect(screen.getByText('Resolve prerequisites first.')).toBeVisible();
  fireEvent.click(screen.getByText('belongs_to'));
  expect(screen.getByText(/Required by needs_link/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /Add|Edit|Remove/ })).not.toBeInTheDocument();
  rerender(<SchemaRelations definition={{}} />);
  expect(screen.getByText('No relations')).toBeVisible();
  rerender(<SchemaRelations definition={{}} onAction={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Add relation' })).toBeDisabled();
});

it('distinguishes a collection from its members and only changes the selected type', () => {
  expect(relationEndpoints(tasks).sort()).toEqual(['project', 'tasks', 'tasks/*']);
  const update = vi.fn();
  function Editor() {
    const [definition, setDefinition] = useState<SchemaDefinition>(tasks);
    return (
      <SchemaRelations
        definition={definition}
        onAction={(action) => {
          const next = edited(definition, action);
          setDefinition(next);
          update(next);
        }}
      />
    );
  }
  render(<Editor />);
  fireEvent.click(screen.getByText('depends_on'));
  expect(screen.getByText('Wait for another task.')).toBeVisible();
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit relation depends_on' }));
  fireEvent.change(screen.getByLabelText('from for relation depends_on'), {
    target: { value: 'tasks' },
  });
  fireEvent.change(screen.getByLabelText('acyclic for relation depends_on'), {
    target: { value: 'false' },
  });
  expect(update).toHaveBeenLastCalledWith({
    ...tasks,
    relationTypes: {
      ...tasks.relationTypes,
      depends_on: { ...tasks.relationTypes.depends_on, from: 'tasks', acyclic: false },
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add relation' }));
  expect(screen.getByLabelText('Relationship type name new_relation')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Remove relationship type new_relation' }));
  expect(screen.queryByText('new_relation')).not.toBeInTheDocument();
});
it('refuses to overwrite a different relationship', () => {
  const rename = (to: string) =>
    edited(tasks, { action: 'rename_relation', name: 'belongs_to', to });
  expect(() => rename('depends_on')).toThrow('already in use');
  const renamed = rename('owned_by');
  // The page shows these rules before the change, and a person decides about them.
  expect(renamed.rules).toEqual(tasks.rules);
  expect(renamed.relationTypes).toEqual({
    depends_on: tasks.relationTypes.depends_on,
    owned_by: tasks.relationTypes.belongs_to,
  });
});
