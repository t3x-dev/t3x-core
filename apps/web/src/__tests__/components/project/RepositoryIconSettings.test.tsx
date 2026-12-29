// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { RepositoryIconSettings } from '@/components/project/settings/RepositoryIconSettings';

const onSave = vi.fn();
const onUpload = vi.fn();
const settings = (icon: { key: string; color: string; image?: string } | null) => (
  <RepositoryIconSettings name="Example" icon={icon} canEdit onSave={onSave} onUpload={onUpload} />
);
const button = (name: string) => screen.getByRole('button', { name });
beforeEach(() => {
  onSave.mockReset().mockResolvedValue(undefined);
  onUpload.mockReset().mockResolvedValue(undefined);
  URL.createObjectURL = vi.fn(() => 'blob:chosen');
  URL.revokeObjectURL = vi.fn();
});

it('keeps a rejected ready-made logo, saves it, and goes back to the first letter', async () => {
  onSave.mockRejectedValueOnce(new Error('Update rejected'));
  const { rerender } = render(settings({ key: 'database', color: 'rose' }));
  fireEvent.click(button('Change logo'));
  expect(button('Save')).toHaveProperty('disabled', true);
  fireEvent.click(button('Cube'));
  fireEvent.click(button('Teal'));
  fireEvent.click(button('Save'));
  expect((await screen.findByRole('alert')).textContent).toBe('Update rejected');
  expect(button('Cube').getAttribute('aria-pressed')).toBe('true');
  expect(button('Teal').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(button('Save'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onSave).toHaveBeenLastCalledWith({ key: 'logo-cube', color: 'teal' });
  expect(screen.getByText('Logo saved.')).toBeTruthy();

  rerender(settings({ key: 'logo-cube', color: 'teal' }));
  fireEvent.click(button('Change logo'));
  expect(button('Cube').getAttribute('aria-pressed')).toBe('true');
  // Choosing what is already there is not a change.
  fireEvent.click(button('Cube'));
  expect(button('Save')).toHaveProperty('disabled', true);
  fireEvent.click(button('Use first letter'));
  fireEvent.click(button('Save'));
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(null));
});

it('uploads a picture, and shows the first letter when it cannot be loaded', async () => {
  const { container, rerender } = render(settings(null));
  fireEvent.click(button('Change logo'));
  expect(button('Use first letter')).toHaveProperty('disabled', true);
  const logo = new File(['x'], 'logo.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Choose a picture'), { target: { files: [logo] } });
  expect(document.querySelector('img[src="blob:chosen"]')).toBeTruthy();
  fireEvent.click(button('Save'));
  await waitFor(() => expect(onUpload).toHaveBeenCalledWith(logo));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  rerender(settings({ key: 'image', color: 'slate', image: 'projects/p/logo/abc' }));
  const picture = container.querySelector('img');
  expect(picture?.getAttribute('src')).toBe('/api/v1/projects/p/logo/abc');
  if (picture) fireEvent.error(picture);
  expect(container.querySelector('img')).toBeNull();
  expect(container.querySelector('[data-letter="E"]')).toBeTruthy();
});
