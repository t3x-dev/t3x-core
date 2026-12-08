// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { SchemaDefinitionReader } from '@/components/schemas/SchemaDefinitionReader';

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
  fireEvent.change(screen.getByRole('searchbox', { name: 'Find a node or field' }), {
    target: { value: 'minLength' },
  });
  expect(screen.getByText('name')).toBeVisible();
  expect(screen.getByText('minLength')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'YAML' }));
  expect(screen.getByText(/minLength: 1/)).toBeVisible();
  expect(screen.getByText(/minimum: 0/)).toBeVisible();
});
