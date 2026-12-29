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

it('keeps Undo and the review direct and the rest in More', () => {
  const undo = vi.fn();
  const save = vi.fn();
  const compose = vi.fn();
  const review = vi.fn();
  render(
    <SchemaStudioSurface
      canEditDefinition
      onUndo={undo}
      canUndo
      onSave={save}
      canSave
      onCompose={compose}
      onReview={review}
      canReview
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Undo last change' }));
  expect(undo).toHaveBeenCalledOnce();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
  openMore();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Save now' }));
  expect(save).toHaveBeenCalledOnce();
  openMore();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open workspace' }));
  fireEvent.click(screen.getByRole('button', { name: 'Review changes' }));
  expect(compose).toHaveBeenCalledOnce();
  expect(review).toHaveBeenCalledOnce();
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

it('retains disabled reasons and guards after moving actions into groups', () => {
  const discard = vi.fn();
  const publish = vi.fn();
  render(
    <SchemaStudioSurface
      editorInvalid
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
  for (const name of [
    'Publish to public catalog…',
    'Discard unsaved changes',
    'Discard all schema changes…',
  ]) {
    const action = screen.getByRole('menuitem', { name });
    expect(action).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(action);
  }
  expect(screen.getByText('Save the schema before publishing.')).toBeVisible();
  expect(publish).not.toHaveBeenCalled();
  expect(discard).not.toHaveBeenCalled();
});

it('keeps field recovery compact and leaves error explanations out of the toolbar', () => {
  const locate = vi.fn();
  render(
    <SchemaStudioSurface
      editorInvalid
      saveStatus="Not saved · fix field errors"
      onLocateError={locate}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Show the error' }));
  expect(locate).toHaveBeenCalledOnce();
  expect(screen.getByText('Not saved · fix field errors')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Retry save' })).not.toBeInTheDocument();
});

it('offers only the first step until there is a schema', () => {
  render(<SchemaStudioSurface onUndo={vi.fn()} empty />);
  expect(screen.queryByRole('button', { name: 'Review changes' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Undo last change' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'More schema actions' })).toBeVisible();
});
