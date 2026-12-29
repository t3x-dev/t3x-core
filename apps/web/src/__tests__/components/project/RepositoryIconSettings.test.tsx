// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { RepositoryIconSettings } from '@/components/project/settings/RepositoryIconSettings';

it('retains a rejected icon selection and submits a separate default reset', async () => {
  const onSave = vi
    .fn()
    .mockRejectedValueOnce(new Error('Update rejected'))
    .mockResolvedValue(null);
  render(
    <RepositoryIconSettings
      name="Example"
      icon={{ key: 'database', color: 'rose' }}
      canEdit
      onSave={onSave}
      onUpload={vi.fn()}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Change icon' }));
  const save = screen.getByRole('button', { name: 'Save icon' });
  expect(save).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByRole('button', { name: 'flask' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Color' }), { target: { value: 'teal' } });
  fireEvent.click(save);
  expect((await screen.findByRole('alert')).textContent).toBe('Update rejected');
  expect(screen.getByRole('button', { name: 'flask' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('combobox', { name: 'Color' })).toHaveProperty('value', 'teal');
  expect(onSave).toHaveBeenNthCalledWith(1, { key: 'flask', color: 'teal' });

  fireEvent.click(screen.getByRole('button', { name: 'Default' }));
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onSave).toHaveBeenNthCalledWith(2, null);
  expect(screen.getByText('Repository icon saved.')).toBeTruthy();
});

it('uploads a logo, shows it, and removes it again', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onUpload = vi.fn().mockRejectedValueOnce(new Error('Storage is full'));
  const settings = (image?: string) => (
    <RepositoryIconSettings
      name="Example"
      icon={image ? { key: 'image', color: 'slate', image } : null}
      canEdit
      onSave={onSave}
      onUpload={onUpload}
    />
  );
  const { container, rerender } = render(settings());
  const logo = new File(['x'], 'logo.png', { type: 'image/png' });
  const choose = () =>
    fireEvent.change(screen.getByLabelText('Choose a logo'), { target: { files: [logo] } });
  expect(screen.queryByRole('button', { name: 'Remove logo' })).toBeNull();
  choose();
  expect((await screen.findByRole('alert')).textContent).toBe('Storage is full');
  onUpload.mockResolvedValue(undefined);
  choose();
  expect(await screen.findByText('Logo saved.')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(onUpload).toHaveBeenLastCalledWith(logo);

  rerender(settings('projects/p/logo/abc'));
  const picture = container.querySelector('img');
  expect(picture?.getAttribute('src')).toBe('/api/v1/projects/p/logo/abc');
  // A logo that cannot be loaded leaves the first letter of the name.
  if (picture) fireEvent.error(picture);
  expect(container.querySelector('img')).toBeNull();
  expect(container.querySelector('[data-letter="E"]')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Remove logo' }));
  expect(await screen.findByText('Logo removed.')).toBeTruthy();
  expect(onSave).toHaveBeenCalledWith(null);
});
