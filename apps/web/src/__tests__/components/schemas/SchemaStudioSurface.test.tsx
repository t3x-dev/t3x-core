// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SchemaStudioSurface } from '@/components/schemas/SchemaStudioSurface';

const openMore = () => {
  const trigger = screen.getByRole('button', { name: 'More schema actions' });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  return screen.getByRole('menu');
};

it('keeps Undo direct and the rest in More', () => {
  const undo = vi.fn();
  const compose = vi.fn();
  render(<SchemaStudioSurface canEditDefinition onUndo={undo} canUndo onCompose={compose} />);
  fireEvent.click(screen.getByRole('button', { name: 'Undo last change' }));
  expect(undo).toHaveBeenCalledOnce();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  // The page has one Save, and it is not in this header.
  expect(screen.queryByRole('button', { name: /Save|Review/ })).not.toBeInTheDocument();
  openMore();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Classic workspace' }));
  expect(compose).toHaveBeenCalledOnce();
});

it('keeps discard scopes distinct and does not duplicate YAML', async () => {
  const discard = vi.fn();
  const discardSaved = vi.fn();
  render(
    <SchemaStudioSurface
      canEditDefinition
      onPublish={vi.fn()}
      onDiscard={discard}
      canDiscard
      onDiscardSaved={discardSaved}
      canDiscardSaved
    />
  );
  const menu = openMore();
  expect(within(menu).getAllByRole('menuitem', { name: 'Edit as YAML' })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Edit as YAML' })).not.toBeInTheDocument();
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Discard unsaved changes' }));
  expect(discard).toHaveBeenCalledOnce();
  expect(discardSaved).not.toHaveBeenCalled();
  openMore();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Discard all schema changes…' }));
  expect(discardSaved).toHaveBeenCalledOnce();
  openMore();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'More schema actions' })).toHaveFocus()
  );
});

it('keeps the reason beside a blocked action and leaves out what has nothing to discard', () => {
  const discard = vi.fn();
  const publish = vi.fn();
  render(
    <SchemaStudioSurface
      contextLocked
      onPublish={publish}
      publishBlocker="Save the schema before publishing."
      onDiscard={discard}
      onDiscardSaved={vi.fn()}
    />
  );
  expect(screen.queryByRole('button', { name: 'Edit as YAML' })).not.toBeInTheDocument();
  openMore();
  const yaml = screen.getByRole('menuitem', { name: 'Edit as YAML' });
  expect(yaml).toHaveAttribute('aria-disabled', 'true');
  const publishing = screen.getByRole('menuitem', { name: 'Publish to public catalog…' });
  expect(publishing).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(publishing);
  expect(screen.queryByRole('menuitem', { name: /Discard/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: /workspace/i })).not.toBeInTheDocument();
  expect(screen.getByText('Save the schema before publishing.')).toBeVisible();
  expect(publish).not.toHaveBeenCalled();
  expect(discard).not.toHaveBeenCalled();
});

it('offers only the first step until there is a schema', () => {
  render(<SchemaStudioSurface onUndo={vi.fn()} empty />);
  expect(screen.queryByRole('button', { name: 'Undo last change' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'More schema actions' })).toBeVisible();
});
