// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { PublishContentButton } from '@/components/content/PublishContentButton';
import { ApiError } from '@/infrastructure/core';

const mocks = vi.hoisted(() => ({
  role: true,
  preview: vi.fn(),
  publish: vi.fn(),
  toast: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: mocks.toast } }));
vi.mock('@/hooks/accounts/useNamespaceAccounts', () => ({
  useNamespaceAccounts: () => ({
    accounts: [
      {
        namespace: { slug: 'studio' },
        current_membership: { membership_id: 'm' },
        authorized_actions: mocks.role ? ['content:manage'] : [],
      },
    ],
  }),
}));
vi.mock('@/infrastructure/contentSnapshots', () => ({
  previewContent: mocks.preview,
  publishContent: mocks.publish,
}));
const commitDigest = 'sha256:' + 'a'.repeat(64);
const publication = {
  title: 'Field notes',
  summary: 'First edition',
  tags: ['field'],
  publisher: { namespaceId: 'space', slug: 'studio' },
  bodyFormat: 't3x.semantic-content/v1',
  bodyHash: commitDigest,
  body: {
    trees: [{ key: 'garden', slots: { plant: 'Rose' }, children: [] }],
    relations: [{ from: 'garden', type: 'contains', to: 'rose' }],
  },
  schemaStatus: 'unknown',
  schemaRelease: null,
  sourceProject: null,
};
function mount() {
  return render(
    <PublishContentButton
      projectId="private-source"
      namespace="studio"
      commitDigest={commitDigest}
    />
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = true;
  mocks.preview.mockResolvedValue({ previewDigest: 'pinned', publication });
  mocks.publish.mockResolvedValue({ snapshotId: 'cs_one', status: 'published' });
});
async function openPreview() {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Publish Content' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), {
    target: { value: 'Field notes' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Preview public snapshot' }));
  await screen.findByRole('heading', { name: 'Review public snapshot' });
}
it('requires the repository namespace action before offering publication', () => {
  mocks.role = false;
  mount();
  expect(screen.queryByRole('button', { name: 'Publish Content' })).toBeNull();
});
it('shows public details, exact Commit and publishing space before a tagged preview', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Publish Content' }));
  expect(screen.getByText('Public details')).toBeInTheDocument();
  expect(screen.getByText('studio', { selector: 'strong' })).toBeInTheDocument();
  expect(screen.getByText(commitDigest)).toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), {
    target: { value: 'Field notes' },
  });
  fireEvent.change(screen.getByPlaceholderText('Choose or create a tag'), {
    target: { value: 'field' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  fireEvent.click(screen.getByRole('button', { name: 'Preview public snapshot' }));
  await screen.findByRole('heading', { name: 'Review public snapshot' });
  expect(mocks.preview).toHaveBeenCalledWith('private-source', {
    commitDigest,
    title: 'Field notes',
    summary: '',
    tags: ['field'],
  });
  expect(screen.getByText('Rose', { exact: true })).toBeVisible();
});
it('reviews the body and relations and links only after the confirmed receipt', async () => {
  await openPreview();
  expect(screen.getByText('Rose', { exact: true })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Relations' })).toBeVisible();
  expect(screen.queryByText('private-source')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Open published snapshot' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm publication' }));
  expect(await screen.findByRole('link', { name: 'Open published snapshot' })).toHaveAttribute(
    'href',
    '/explore/content/cs_one'
  );
  expect(mocks.publish).toHaveBeenCalledWith(
    'private-source',
    { commitDigest, title: 'Field notes', summary: '', tags: [] },
    'pinned'
  );
});
it('shows a rejected confirmation and permits a fresh preview without claiming publication', async () => {
  mocks.publish.mockRejectedValueOnce(new Error('Publishing permission revoked.'));
  await openPreview();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm publication' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Publishing permission revoked.');
  expect(screen.queryByRole('link', { name: 'Open published snapshot' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit and preview again' }));
  expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Field notes');
});

it('reports denied authority even when refreshing the session removes the publication dialog', async () => {
  mocks.publish.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Namespace access denied'));
  await openPreview();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm publication' }));
  await vi.waitFor(() =>
    expect(mocks.toast).toHaveBeenCalledWith('Publication was denied.', {
      description: 'Namespace access denied',
    })
  );
  expect(screen.queryByRole('link', { name: 'Open published snapshot' })).toBeNull();
});
