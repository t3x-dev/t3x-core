// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SchemaDefinitionReader } from '@/components/schemas/SchemaDefinitionReader';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('confirms the exact YAML in the same button and restarts its timeout on repeat copies', async () => {
  vi.useFakeTimers();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  render(<SchemaDefinitionReader definition={{ name: 'tasks', strict: false }} version="2.0.0" />);
  const button = screen.getByRole('button', { name: 'Copy YAML' });
  button.focus();
  await act(async () => {
    fireEvent.click(button);
  });
  expect(writeText).toHaveBeenCalledWith('name: tasks\nstrict: false');
  expect(button).toHaveTextContent('Copied');
  expect(button).toHaveFocus();
  expect(screen.getByRole('status')).toHaveTextContent('YAML copied');
  act(() => vi.advanceTimersByTime(1500));
  await act(async () => {
    fireEvent.click(button);
  });
  act(() => vi.advanceTimersByTime(1000));
  expect(button).toHaveTextContent('Copied');
  act(() => vi.advanceTimersByTime(1000));
  expect(button).toHaveTextContent('Copy YAML');
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

it('shows a failed copy in place, allows retry and clears feedback for another definition', async () => {
  const writeText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const view = render(<SchemaDefinitionReader compact definition={{ name: 'old' }} version="1" />);
  const button = screen.getByRole('button', { name: 'Copy YAML' });
  await act(async () => {
    fireEvent.click(button);
  });
  expect(button).toHaveTextContent('Copy failed');
  expect(screen.getByRole('status')).toHaveTextContent('Copy failed');
  await act(async () => {
    fireEvent.click(button);
  });
  expect(button).toHaveTextContent('Copied');
  view.rerender(<SchemaDefinitionReader compact definition={{ name: 'new' }} version="2" />);
  expect(screen.getByRole('button', { name: 'Copy YAML' })).toHaveTextContent('Copy YAML');
});

it('shows the exact constraint in structure and YAML while finding nested fields', () => {
  render(
    <SchemaDefinitionReader
      definition={{
        yschema: '0.1',
        nodes: {
          dataset: {
            required: true,
            slots: { name: { type: 'string', minLength: 1, enum: ['a', 'b'] } },
            children: {
              entry: { repeated: true, slots: { value: { type: 'number', minimum: 0 } } },
            },
          },
        },
      }}
      version="1.0.0"
    />
  );
  fireEvent.change(screen.getByRole('searchbox', { name: 'Find a section or field' }), {
    target: { value: 'minLength' },
  });
  expect(screen.getByText('name')).toBeVisible();
  expect(screen.getByText('minLength')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'YAML' }));
  expect(screen.getByText(/minLength: 1/)).toBeVisible();
  expect(screen.getByText(/minimum: 0/)).toBeVisible();
});

it('says what the schema does with fields it does not describe', () => {
  const { rerender } = render(<SchemaDefinitionReader definition={{ name: 'a' }} version="1" />);
  expect(screen.getByText('Other fields: Allowed')).toBeInTheDocument();
  rerender(<SchemaDefinitionReader definition={{ name: 'a', strict: true }} version="1" />);
  expect(screen.getByText('Other fields: Not allowed')).toBeInTheDocument();
});

it('shows each node mode and its restrictions by name', () => {
  const definition = {
    mode: 'strict',
    nodes: {
      spec: {
        slots: {
          containers: {
            type: 'array',
            itemKey: 'name',
            items: {
              type: 'object',
              requiredProperties: ['name'],
              properties: {
                name: { type: 'string' },
                port: { type: 'integer', minimum: 1, maximum: 65535 },
              },
            },
          },
        },
      },
      notes: { mode: 'free' },
      kind: { value: { type: 'string', const: 'Deployment' } },
    },
  };
  render(<SchemaDefinitionReader definition={definition} version="1" />);
  fireEvent.click(screen.getByRole('button', { name: 'Structure' }));
  expect(screen.getByText(/^Every rule is a warning/)).toBeInTheDocument();
  const list = screen.getByRole('list', { name: 'Restrictions for containers', hidden: true });
  expect([...list.children].map((item) => item.textContent)).toEqual([
    'List · Unique by: name',
    'item: Group · Required: name',
    'item.name: Text',
    'item.port: Whole number · Minimum: 1 · Maximum: 65535',
  ]);
  expect(
    screen.getByRole('list', { name: 'Restrictions for kind', hidden: true })
  ).toHaveTextContent('Text · Fixed value: Deployment');
});
