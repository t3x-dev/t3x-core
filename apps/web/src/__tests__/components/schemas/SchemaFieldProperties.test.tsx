// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import {
  SchemaFieldProperties,
  SchemaFieldValidation,
} from '@/components/schemas/SchemaDefinitionStructure';
import { editedField } from './edited';

function setup(initial: Record<string, unknown>, studio = false) {
  const save = vi.fn();
  function Harness() {
    const [value, setValue] = useState(initial);
    const [error, setError] = useState<string>();
    return (
      <>
        <SchemaFieldValidation onValidationChange={setError}>
          <SchemaFieldProperties
            kind="slot"
            path="task/title"
            value={value}
            onAction={(action) => setValue((now) => editedField(now, action))}
            studio={studio}
          />
        </SchemaFieldValidation>
        <button disabled={!!error} onClick={() => save(value)} type="button">
          Save
        </button>
      </>
    );
  }
  render(<Harness />);
  return save;
}
/** Every rule that can be added is a button with its name and what it does. */
function addRule(name: string) {
  fireEvent.click(screen.getByText('Add rule'));
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
}
it('reveals optional settings on request without inventing a value and keeps invalid JSON editable', () => {
  const save = setup({ type: 'string' });
  expect(screen.getByLabelText('Description for slot task/title')).toBeVisible();
  expect(screen.queryByLabelText('Default value for slot task/title')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Add a setting'), { target: { value: 'default' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
  expect(save).toHaveBeenLastCalledWith({ type: 'string' });
  fireEvent.change(screen.getByLabelText('Default value for slot task/title'), {
    target: { value: '{' },
  });
  expect(screen.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  expect(screen.getByLabelText('Default value for slot task/title')).toHaveValue('{');
  fireEvent.change(screen.getByLabelText('Default value for slot task/title'), {
    target: { value: '"Untitled"' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
  expect(save).toHaveBeenLastCalledWith({ type: 'string', default: 'Untitled' });
});
it('shows configured false, zero and null values and preserves untouched attributes', () => {
  const initial = {
    type: 'object',
    default: null,
    minimum: 0,
    provenanceRequired: false,
    extension: { keep: true },
  };
  const save = setup(initial);
  expect(screen.getByLabelText('Default value for slot task/title')).not.toBeVisible();
  fireEvent.click(screen.getByText('Advanced settings · 1'));
  expect(screen.getByLabelText('Default value for slot task/title')).toHaveValue('null');
  expect(screen.getByLabelText('Minimum for slot task/title')).toHaveValue('0');
  expect(screen.getByLabelText('Source required for slot task/title')).toHaveValue('false');
  fireEvent.change(screen.getByLabelText('Description for slot task/title'), {
    target: { value: 'Task title' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
  expect(save).toHaveBeenLastCalledWith({ ...initial, description: 'Task title' });
  fireEvent.change(screen.getByLabelText('Default value for slot task/title'), {
    target: { value: '' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
  expect(save.mock.lastCall?.[0]).not.toHaveProperty('default');
  expect(screen.getByLabelText('Add a setting')).toHaveTextContent('Default value');
});
it('retains configured operation hints inside the advanced disclosure', () => {
  const initial = { type: 'string', yopsHint: { preferredOp: 'set', path: 'task', slot: 'title' } };
  const save = setup(initial);
  expect(screen.getByLabelText('Target path for YOps hint task/title')).not.toBeVisible();
  fireEvent.click(screen.getByText('Advanced settings · 1'));
  expect(screen.getByLabelText('Target path for YOps hint task/title')).toHaveValue('task');
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
  expect(save).toHaveBeenLastCalledWith(initial);
});

it('groups Studio rule creation beside validation and keeps lower-frequency settings in Advanced', () => {
  const initial = { type: 'string', minLength: 5, default: 'Untitled' };
  const save = setup(initial, true);
  const rules = screen.getByRole('region', { name: 'Validation rules' });
  fireEvent.click(within(rules).getByText('Add rule'));
  expect(within(rules).getByRole('button', { name: /^Allowed values/ })).toBeVisible();
  expect(within(rules).queryByRole('button', { name: /^Default value/ })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Add a setting')).not.toBeVisible();
  const advanced = screen.getByText('Advanced settings · 1').closest('details')!;
  expect(rules.compareDocumentPosition(advanced) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByText('Advanced settings · 1'));
  const settings = screen.getByLabelText('Add a setting');
  expect(settings).toBeVisible();
  expect(within(settings).getByRole('option', { name: 'Format' })).toBeVisible();
  expect(
    within(settings).queryByRole('option', { name: 'Maximum length' })
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
  expect(save).toHaveBeenLastCalledWith(initial);
});

it('preserves invalid Studio rule input and blocks saving without exposing unrelated advanced settings', () => {
  setup({ type: 'string', default: 'Untitled' }, true);
  addRule('Maximum words');
  fireEvent.change(screen.getByLabelText('Maximum words for slot task/title'), {
    target: { value: 'many' },
  });
  expect(screen.getByLabelText('Maximum words for slot task/title')).toHaveValue('many');
  expect(screen.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  expect(screen.getByLabelText('Default value for slot task/title')).not.toBeVisible();
});

it('takes allowed values one by one, removes a rule, and offers only rules that fit the type', () => {
  const save = setup({ type: 'string' }, true);
  expect(screen.queryByRole('button', { name: /^MinimumT/ })).not.toBeInTheDocument();
  addRule('Allowed values');
  const values = screen.getByLabelText('Allowed values for slot task/title');
  for (const value of ['Graduates', ' Students ', 'Others']) {
    fireEvent.change(values, { target: { value } });
    fireEvent.keyDown(values, { key: 'Enter' });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Remove Others' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
  expect(save).toHaveBeenLastCalledWith({ type: 'string', enum: ['Graduates', 'Students'] });
  fireEvent.click(
    screen.getByRole('button', { name: 'Remove Allowed values for slot task/title' })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
  expect(save).toHaveBeenLastCalledWith({ type: 'string' });
  expect(screen.queryByLabelText('Allowed values for slot task/title')).not.toBeInTheDocument();
});

it('means a yes or no rule as soon as it is added', () => {
  const save = setup({ type: 'string' }, true);
  addRule('Source required');
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
  expect(save).toHaveBeenLastCalledWith({ type: 'string', provenanceRequired: true });
});
it('switches a limit from an error to a warning, and adds a second limit as an error', () => {
  const save = setup({ type: 'string', maxWords: 8 }, true);
  const saved = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
    return save.mock.lastCall?.[0];
  };
  const levels = () =>
    screen
      .getAllByRole('group', { name: 'Level of Maximum words for task/title' })
      .map((one) => within(one));
  expect(levels()[0].getByRole('button', { pressed: true })).toHaveTextContent('Error');
  fireEvent.click(levels()[0].getByRole('button', { name: 'Warning' }));
  expect(saved()).toEqual({ type: 'string', warn: { maxWords: 8 } });
  addRule('Maximum words');
  fireEvent.change(screen.getByLabelText('Maximum words for slot task/title'), {
    target: { value: '20' },
  });
  expect(saved()).toEqual({ type: 'string', maxWords: 20, warn: { maxWords: 8 } });
  // Each level has one place for a limit, so neither can take the place of the other.
  for (const level of levels())
    expect(level.getByRole('button', { pressed: false })).toBeDisabled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Remove Maximum words for slot task/title, warning' })
  );
  expect(saved()).toEqual({ type: 'string', maxWords: 20 });
});
it('explains a field and each of its choices', () => {
  const save = setup({ type: 'string', enum: ['open', 'paid'] }, true);
  fireEvent.change(screen.getByLabelText('Add meaning'), { target: { value: 'choices' } });
  fireEvent.change(screen.getByLabelText('Meaning of paid for slot task/title'), {
    target: { value: 'The money arrived' },
  });
  fireEvent.change(screen.getByLabelText('Add meaning'), { target: { value: 'synonyms' } });
  fireEvent.change(screen.getByLabelText('Synonyms for slot task/title'), {
    target: { value: 'state\nprogress' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
  expect(save).toHaveBeenLastCalledWith({
    type: 'string',
    enum: ['open', 'paid'],
    choices: { paid: 'The money arrived' },
    synonyms: ['state', 'progress'],
  });
});
