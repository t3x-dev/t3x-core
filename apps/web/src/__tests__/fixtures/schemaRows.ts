import { fireEvent, screen } from '@testing-library/react';

/** The row of a section or field in the list of fields, not the one among the rules. */
export function schemaRow(path: string) {
  const row = document
    .querySelector(`[aria-label="Schema fields"] [role="treeitem"] > [title="${path}"]`)
    ?.closest<HTMLElement>('[role="treeitem"]');
  if (!row) throw new Error(`No Schema row for ${path}`);
  return row;
}

/** Opens a row to read it. */
export function openSchemaRow(path: string) {
  if (schemaRow(path).getAttribute('aria-selected') !== 'true') fireEvent.click(schemaRow(path));
}

/** Opens a row and presses its Edit button, unless its inputs are already shown. */
export function editSchemaRow(path: string) {
  openSchemaRow(path);
  const edit = screen.queryByRole('button', { name: `Edit ${path}`, exact: true });
  if (edit) fireEvent.click(edit);
}
