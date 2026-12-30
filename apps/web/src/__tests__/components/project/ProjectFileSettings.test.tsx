// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ProjectFileSettings } from '@/components/project/settings/ProjectFileSettings';

const mocks = vi.hoisted(() => ({ add: vi.fn(), download: vi.fn() }));
vi.mock('@/commands/projects/projectFile', () => ({
  addVersionsFromFile: mocks.add,
  downloadProjectFile: mocks.download,
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
beforeEach(() => vi.clearAllMocks());

const none = { versions: 0, conversations: 0, files: 0, conversations_left_out: 0, branches: [] };
const file = new File(['zip'], 'copy.t3x');
function open(canEdit = true) {
  render(
    <ProjectFileSettings
      canEdit={canEdit}
      projectId="p"
      projectName="Trip"
      reviewsHref="/ana/trip/pull-requests"
    />
  );
}
const choose = () =>
  fireEvent.change(screen.getByLabelText('Choose a file with newer versions'), {
    target: { files: [file] },
  });

it('says what came in, and nothing about branches that simply moved forward', async () => {
  mocks.add.mockResolvedValue({
    ...none,
    versions: 3,
    files: 1,
    branches: [{ name: 'main', outcome: 'moved', kept_as: 'main', head: 'h' }],
  });
  open();
  choose();
  expect(await screen.findByText('Added 3 versions and 1 source.')).toBeVisible();
  expect(mocks.add).toHaveBeenCalledWith('p', file);
  expect(screen.queryByRole('link')).toBeNull();
});

it('leads to a pull request when both sides have moved on', async () => {
  mocks.add.mockResolvedValue({
    ...none,
    versions: 1,
    branches: [{ name: 'main', outcome: 'apart', kept_as: 'main-imported', head: 'h' }],
  });
  open();
  choose();
  expect(
    await screen.findByText(
      'Both copies of main have new versions. The ones from the file are on the branch main-imported.'
    )
  ).toBeVisible();
  expect(screen.getByRole('link')).toHaveAttribute('href', '/ana/trip/pull-requests');
});

it('says when there is nothing new, and shows why a file was refused', async () => {
  mocks.add.mockResolvedValueOnce(none);
  open();
  choose();
  expect(await screen.findByText(/^Nothing new/)).toBeVisible();
  mocks.add.mockRejectedValueOnce(new Error('This file is from another project.'));
  choose();
  expect(await screen.findByRole('alert')).toHaveTextContent('another project');
});

it('lets a reader take the project along without offering to change it', () => {
  open(false);
  expect(screen.getByRole('button', { name: 'Download project file' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Choose file' })).toBeNull();
});
