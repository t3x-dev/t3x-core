// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { SchemaRules } from '@/components/schemas/SchemaRules';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';
import { edited } from './edited';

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
  expect(screen.getByText(/Minimum length: 1/)).toBeVisible();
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
        onAction={(action) => {
          const next = edited(schema, action);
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
  render(<SchemaRules definition={definition} onAction={vi.fn()} />);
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
it('fills in a condition as a sentence, and makes it a warning', () => {
  const changed = vi.fn();
  const trip = {
    nodes: {
      trip: {
        slots: {
          start: { type: 'string', format: 'date' },
          end: { type: 'string', format: 'date' },
          status: { type: 'string', enum: ['open', 'paid'] },
          code: { type: 'string' },
        },
      },
    },
    rules: [] as Record<string, unknown>[],
  };
  function Editor() {
    const [schema, setSchema] = useState<SchemaDefinition>(trip);
    return (
      <SchemaRules
        definition={schema}
        onAction={(action) => {
          const next = edited(schema, action);
          setSchema(next);
          changed(next);
        }}
      />
    );
  }
  render(<Editor />);
  const rule = () => (changed.mock.lastCall![0].rules as unknown[])[0];
  const choose = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
  choose('kind for rule new_rule', 'condition');
  expect(rule()).toEqual({
    id: 'new_rule',
    kind: 'condition',
    at: 'trip',
    check: 'on_or_after',
    fields: ['end', 'start'],
  });
  expect(screen.getByText('Compare: end on or after start')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Warning' }));
  expect(rule()).toMatchObject({ level: 'warn' });
  choose('Question for rule new_rule', 'needed_when');
  choose('First field for rule new_rule', 'code');
  choose('Second field for rule new_rule', 'status');
  fireEvent.click(screen.getByLabelText('paid'));
  expect(rule()).toEqual({
    id: 'new_rule',
    kind: 'needed_when',
    at: 'trip',
    field: 'code',
    when: 'status',
    is: ['paid'],
    level: 'warn',
  });
  expect(screen.getByText('Needed when: code, if status is paid')).toBeVisible();
});
it('shows an own function with its examples, and keeps a broken one from being saved', () => {
  const changed = vi.fn();
  const schema = {
    nodes: { trip: { slots: { goal: { type: 'string' } } } },
    rules: [{ id: 'goal', kind: 'condition', at: 'trip', check: 'filled', fields: ['goal'] }],
    functions: {
      filled: {
        says: 'The goal must not be empty.',
        takes: ['text'],
        check: { '!!': { var: 'text' } },
        examples: { fits: [['See Kyoto']], breaks: [['']] },
      },
    },
  };
  render(<SchemaRules definition={schema} onAction={changed} />);
  const own = within(screen.getByRole('region', { name: 'Own functions' }));
  fireEvent.click(own.getByText('filled'));
  expect(own.getByText('See Kyoto')).toBeVisible();
  expect(own.getByText('empty text')).toBeVisible();
  fireEvent.click(own.getByRole('button', { name: 'Edit function filled' }));
  expect(own.getByRole('button', { name: 'Remove function' })).toBeDisabled();
  const text = own.getByLabelText('Function filled');
  fireEvent.change(text, { target: { value: '{"says": "Broken"}' } });
  fireEvent.blur(text);
  expect(own.getByRole('alert')).toHaveTextContent('It is not saved yet.');
  expect(changed).not.toHaveBeenCalled();
});
