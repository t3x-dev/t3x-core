// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { FieldRuleEditor } from '@/components/schemas/FieldRuleEditor';
import { RuleGroups } from '@/components/schemas/RuleCard';
import { placeRules } from '@/domain/schemas/placeRules';
import { type SchemaDefinition, schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';
import { edited } from './edited';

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

it('opens the values of a rule and a small example, without a description', () => {
  render(<RuleGroups rules={placeRules(rowOf(trip, 'trip/status'), 'guided')} />);
  const rule = screen.getByText('Allowed values').closest('details')!;
  expect(rule).not.toHaveAttribute('open');
  fireEvent.click(screen.getByText('Allowed values'));
  expect(rule).toHaveAttribute('open');
  expect(rule).toHaveTextContent(/^Allowed valuesto_bookbookedExampleto_bookpaidDocs$/);
  expect(within(rule).getByRole('link')).toHaveAttribute(
    'href',
    'https://docs.t3x.dev/schemas/rules/allowed-values'
  );
  // Optional says that there is no rule.
  expect(screen.queryByText('Optional')).not.toBeInTheDocument();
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
        onAction={(action) => {
          const next = edited(definition, action);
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
  expect(screen.getByTitle('Write the function in the Rules tab first.')).toBeDisabled();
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
  fireEvent.click(within(editor).getByRole('button', { name: 'Warning' }));
  expect(changed).toHaveBeenLastCalledWith([{ ...rule, is: ['to_book', 'booked'], level: 'warn' }]);
  fireEvent.click(within(editor).getByRole('button', { name: 'Error' }));
  expect(changed).toHaveBeenLastCalledWith([{ ...rule, is: ['to_book', 'booked'] }]);
  fireEvent.click(screen.getByRole('button', { name: 'Remove rule new_rule' }));
  expect(changed).toHaveBeenLastCalledWith([]);
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
});
