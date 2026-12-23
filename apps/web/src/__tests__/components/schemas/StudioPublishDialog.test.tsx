// @vitest-environment jsdom
import '@testing-library/jest-dom';
import type { StudioPreview, StudioPublishInput } from '@t3x-dev/api-client';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StudioPublishDialog } from '@/components/schemas/StudioPublishDialog';

const mocks = vi.hoisted(() => ({ publish: vi.fn(), preview: vi.fn(), close: vi.fn() }));
vi.mock('@/hooks/schemas/usePublishStudioSchema', () => ({
  usePublishStudioSchema: () => mocks.publish,
}));
vi.mock('@/hooks/schemas/usePreviewStudioPublication', () => ({
  usePreviewStudioPublication: () => mocks.preview,
}));
vi.mock('@/hooks/explore/useExploreData', () => ({
  usePublicCatalogTags: () => ({ data: { items: ['planning', 'research'] } }),
}));
const hash = `sha256:${'a'.repeat(64)}`;
const artifactHash = `sha256:${'b'.repeat(64)}`;
const preview = {
  reviewHash: hash,
  schemaHash: hash,
  report: { valid: true },
  adoption: { allowed: true },
  impact: { canPublish: true },
  workspace: { id: 'w', revision: 3 },
  freshness: { candidateId: 'edit', candidateRevision: 2 },
} as StudioPreview;
const props = {
  projectId: 'p',
  workspaceId: 'w',
  preview,
  candidateIds: ['base'],
  currentReviewHash: hash,
  onOpenChange: mocks.close,
};
const receipt = {
  source: {
    projectId: null,
    canonicalName: 'projects/p/custom',
    version: '1.0.0',
    artifactVersionId: 'release-v1',
    hash: artifactHash,
  },
  schemaHash: hash,
  kind: 'schema',
  visibility: 'community',
};
const publicPreview = {
  canonicalName: 'projects/p/my-schema',
  version: '1.0.0',
  artifactHash,
  schemaHash: hash,
  title: 'My Schema',
  description: '',
  publisher: 'publisher-space',
  tags: [],
  license: 'Apache-2.0',
  releaseNotes: '',
  definition: { nodes: { goal: { slots: { title: { type: 'string' } } } } },
  contentCases: [],
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.publish.mockResolvedValue(receipt);
  mocks.preview.mockImplementation(async (input: StudioPublishInput) => ({
    ...publicPreview,
    canonicalName: input.canonicalName,
    version: input.version,
    title: input.title,
    description: input.description,
    releaseNotes: input.releaseNotes,
    tags: input.tags,
    license: input.license,
  }));
});

async function previewCurrent() {
  const name = screen.getByLabelText<HTMLInputElement>('Schema identifier');
  if (!name.value) fireEvent.change(name, { target: { value: 'team/my-schema' } });
  const title = screen.getByLabelText<HTMLInputElement>('Display name');
  if (!title.value) fireEvent.change(title, { target: { value: 'My Schema' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview as visitor' }));
  await waitFor(() =>
    expect(screen.getByRole('region', { name: 'Visitor preview' })).toBeVisible()
  );
}

it('publishes only on explicit submit, pins the checked revision and opens the exact Browse release', async () => {
  render(<StudioPublishDialog {...props} />);
  expect(mocks.publish).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Schema identifier'), {
    target: { value: receipt.source.canonicalName },
  });
  await previewCurrent();
  const button = screen.getByRole('button', { name: 'Publish publicly' });
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() =>
    expect(screen.getByRole('link', { name: 'View published version' })).toBeInTheDocument()
  );
  expect(mocks.publish).toHaveBeenCalledTimes(1);
  expect(mocks.publish).toHaveBeenCalledWith({
    visibility: 'community',
    candidateIds: ['base'],
    schemaEditCandidate: { candidateId: 'edit', revision: 2 },
    ifRevision: 3,
    reviewHash: hash,
    canonicalName: receipt.source.canonicalName,
    version: '1.0.0',
    title: 'My Schema',
    description: '',
    releaseNotes: '',
    license: 'Apache-2.0',
    tags: [],
    expectedArtifactHash: artifactHash,
  });
  const url = new URL(screen.getByRole('link').getAttribute('href')!, 'http://localhost');
  expect(url.pathname).toBe(`/explore/schemas/${receipt.source.canonicalName}/1.0.0`);
  expect(url.search).toBe('');
});
it('disables stale or blocked previews without attempting a write', () => {
  const { rerender } = render(<StudioPublishDialog {...props} currentReviewHash={undefined} />);
  expect(screen.getByRole('button', { name: 'Publish publicly' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('stale');
  rerender(
    <StudioPublishDialog
      {...props}
      preview={{ ...preview, impact: { ...preview.impact!, canPublish: false } }}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Publish publicly' }));
  rerender(<StudioPublishDialog {...props} candidateIds={[]} />);
  const publish = screen.getByRole('button', { name: 'Publish publicly' });
  expect(publish).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('requires at least one Schema source');
  fireEvent.click(publish);
  expect(mocks.publish).not.toHaveBeenCalled();
});
it('discloses public retention and submits the selected reuse license explicitly', async () => {
  render(<StudioPublishDialog {...props} />);
  expect(screen.getByText(/immutable release survives repository deletion/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('License'), { target: { value: 'MIT' } });
  await previewCurrent();
  fireEvent.click(screen.getByRole('button', { name: 'Publish publicly' }));
  await waitFor(() =>
    expect(mocks.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        visibility: 'community',
        license: 'MIT',
      })
    )
  );
});
it('keeps public tags in the preview and requires a fresh preview after edits', async () => {
  render(<StudioPublishDialog {...props} />);
  fireEvent.change(screen.getByLabelText('Tags'), { target: { value: 'planning' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  fireEvent.change(screen.getByLabelText('Tags'), { target: { value: 'PLANNING' } });
  await previewCurrent();
  expect(mocks.preview).toHaveBeenCalledWith(expect.objectContaining({ tags: ['planning'] }));
  expect(screen.getByRole('region', { name: 'Visitor preview' })).toHaveTextContent(
    'Published by publisher-space'
  );
  fireEvent.change(screen.getByLabelText('Description'), {
    target: { value: 'New public summary' },
  });
  expect(screen.getByRole('button', { name: 'Publish publicly' })).toBeDisabled();
  await previewCurrent();
  fireEvent.click(screen.getByRole('button', { name: 'Publish publicly' }));
  await waitFor(() => expect(mocks.publish).toHaveBeenCalledOnce());
  expect(mocks.publish).toHaveBeenCalledWith(
    expect.objectContaining({
      description: 'New public summary',
      tags: ['planning'],
      expectedArtifactHash: artifactHash,
    })
  );
});
it('keeps metadata after conflicts and retries only when the user asks', async () => {
  mocks.publish.mockRejectedValueOnce(new Error('Immutable version conflict'));
  render(<StudioPublishDialog {...props} />);
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Weekly plan' } });
  fireEvent.change(screen.getByLabelText('Release notes'), { target: { value: 'First release' } });
  await previewCurrent();
  fireEvent.click(screen.getByRole('button', { name: 'Publish publicly' }));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('Immutable version conflict')
  );
  expect(screen.getByLabelText('Version')).toHaveValue('1.0.0');
  expect(screen.getByLabelText('Display name')).toHaveValue('Weekly plan');
  expect(screen.getByLabelText('Release notes')).toHaveValue('First release');
  expect(mocks.publish).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText('Version'), { target: { value: '1.1.0' } });
  await previewCurrent();
  mocks.publish.mockResolvedValue({ ...receipt, source: { ...receipt.source, version: '1.1.0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Publish publicly' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('@1.1.0'));
});
it('validates metadata and ignores a response after the dialog is unmounted', async () => {
  let finish!: (value: unknown) => void;
  mocks.publish.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const { unmount } = render(<StudioPublishDialog {...props} />);
  expect(screen.getByText('Schema candidate r2 · Workspace r3')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Version'), { target: { value: 'not-semver' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview as visitor' }));
  expect(screen.getByLabelText('Version')).toHaveAccessibleDescription(
    'Enter a version such as 1.0.0 or 1.0.0-beta.1.'
  );
  expect(mocks.publish).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Version'), { target: { value: '1.0.0' } });
  await previewCurrent();
  fireEvent.click(screen.getByRole('button', { name: 'Publish publicly' }));
  expect(screen.getByRole('button', { name: 'Publishing…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  unmount();
  await act(async () => finish(receipt));
  expect(mocks.close).not.toHaveBeenCalled();
});

it('keeps private identifiers out of public suggestions and requires explicit, valid details', () => {
  render(<StudioPublishDialog {...props} projectId="private-repo" />);
  expect(screen.getByLabelText('Schema identifier')).toHaveValue('');
  expect(screen.getByLabelText('Display name')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: 'Preview as visitor' }));
  expect(screen.getByLabelText('Schema identifier')).toHaveAccessibleDescription(/3–160 lowercase/);
  expect(screen.getByLabelText('Display name')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('dialog')).not.toHaveTextContent('private-repo');
  expect(mocks.preview).not.toHaveBeenCalled();
});
it('never submits from a field or a stale, previously verified visitor preview', async () => {
  const onPublished = vi.fn();
  const { rerender } = render(<StudioPublishDialog {...props} onPublished={onPublished} />);
  await previewCurrent();
  const search = screen.getByRole('searchbox');
  expect(search.closest('form')).toBeNull();
  fireEvent.keyDown(search, { key: 'Enter' });
  rerender(
    <StudioPublishDialog {...props} onPublished={onPublished} currentReviewHash={artifactHash} />
  );
  expect(screen.queryByRole('region', { name: 'Visitor preview' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Publish publicly' })).toBeDisabled();
  expect(mocks.publish).not.toHaveBeenCalled();
  expect(onPublished).not.toHaveBeenCalled();
});
