// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ProjectDangerZone } from '@/components/project/settings/ProjectDangerZone';
import type { ProjectDetail } from '@/types/api';

const project: ProjectDetail = {
  project_id: 'proj_demo',
  name: 'demo',
  visibility: 'private',
  created_at: '2026-12-01T00:00:00Z',
  can_edit: true,
};

it.each([false, undefined])('blocks deletion with can_delete=%s even for editors', (can_delete) => {
  const onDelete = vi.fn();
  render(<ProjectDangerZone project={{ ...project, can_delete }} onDelete={onDelete} />);
  const button = screen.getByRole('button', { name: 'Delete repository' });
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onDelete).not.toHaveBeenCalled();
});

it('requires name confirmation and withdraws the dialog when delete access changes', () => {
  const onDelete = vi.fn().mockResolvedValue(undefined);
  const owner = (
    <ProjectDangerZone project={{ ...project, can_delete: true }} onDelete={onDelete} />
  );
  const view = render(owner);
  fireEvent.click(screen.getByRole('button', { name: 'Delete repository' }));
  const dialog = within(screen.getByRole('dialog'));
  const confirm = dialog.getByRole('button', { name: 'Delete repository' });
  expect(confirm).toBeDisabled();
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: project.name } });
  expect(confirm).toBeEnabled();
  view.rerender(
    <ProjectDangerZone project={{ ...project, can_delete: false }} onDelete={onDelete} />
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onDelete).not.toHaveBeenCalled();
});
