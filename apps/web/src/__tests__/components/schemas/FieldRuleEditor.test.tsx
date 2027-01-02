// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { FieldRuleEditor } from '@/components/schemas/FieldRuleEditor';
import { RuleGroups } from '@/components/schemas/RuleCard';
import { placeRules } from '@/domain/schemas/placeRules';
import { type SchemaDefinition, schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';

afterEach(cleanup);

const trip: SchemaDefinition = {
  nodes: {
    trip: {
      slots: {
        status: { enum: ['to_book', 'booked'] },
        reference: { type: 'string' },
      },
    },
  },
};
const rowOf = (definition: SchemaDefinition, path: string) =>
  schemaFieldRows(definition).find(({ semanticPath }) => semanticPath === path)!;

it('opens what a rule does, with the part of this schema and an example', () => {
  render(<RuleGroups rules={placeRules(rowOf(trip, 'trip/status'), 'guided')} />);
  const rule = screen.getByText('Allowed values: to_book, booked').closest('details')!;
  expect(rule).not.toHaveAttribute('open');
  fireEvent.click(screen.getByText('Allowed values: to_book, booked'));
  expect(rule).toHaveAttribute('open');
  expect(
    within(rule).getByText('The value has to be one of the values in this list.')
  ).toBeVisible();
  expect(within(rule).getByText('enum: [to_book, booked]')).toBeVisible();
  expect(within(rule).getByText('The value is not in the list.')).toBeVisible();
  expect(within(rule).getByRole('link')).toHaveAttribute(
    'href',
    'https://docs.t3x.dev/schemas/rules/allowed-values'
  );
  // Optional says that there is no rule.
  expect(screen.getByText('Optional').closest('details')).toBeNull();
});

it('adds, changes and removes a rule between two fields beside the field', () => {
  const changed = vi.fn();
  function Editor() {
    const [definition, setDefinition] = useState(trip);
    return (
      <FieldRuleEditor
        row={rowOf(definition, 'trip/reference')}
        rows={schemaFieldRows(definition)}
        definition={definition}
        onChange={vi.fn()}
        onDefinitionChange={(next) => {
          changed(next.rules);
          setDefinition(next);
        }}
      />
    );
  }
  render(<Editor />);
  fireEvent.click(screen.getByText('Add rule'));
  // A rule that cannot be added yet says why.
  expect(screen.getByRole('button', { name: /^Points to/ })).toBeDisabled();
  expect(screen.getByText('Write the function in the Rules tab first.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /^Needed when/ }));
  const rule = {
    id: 'new_rule',
    kind: 'needed_when',
    at: 'trip',
    field: 'reference',
    when: 'status',
    is: ['to_book'],
  };
  expect(changed).toHaveBeenLastCalledWith([rule]);
  const editor = screen.getByRole('article', { name: 'Rule new_rule' });
  fireEvent.click(within(editor).getByRole('checkbox', { name: 'booked' }));
  expect(changed).toHaveBeenLastCalledWith([{ ...rule, is: ['to_book', 'booked'] }]);
  fireEvent.click(screen.getByRole('button', { name: 'Remove rule new_rule' }));
  expect(changed).toHaveBeenLastCalledWith([]);
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
});
