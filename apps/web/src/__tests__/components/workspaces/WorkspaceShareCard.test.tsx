// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  PinnedShareCard,
  ShareCardRepository,
  WorkspaceShareCard,
} from '@/components/workspaces/WorkspaceShareCard';

const mocks = vi.hoisted(() => ({
  commit: vi.fn(),
  schema: vi.fn(),
  yaml: vi.fn(),
  copy: vi.fn(),
  download: vi.fn(),
  export: vi.fn(),
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/team/settings/workspaces' }));
vi.mock('@/hooks/commits/useCommitByHash', () => ({
  useCommitByHash: () => ({ loadCommit: mocks.commit }),
}));
vi.mock('@/hooks/commits/useCommittedSchema', () => ({ useCommittedSchema: mocks.schema }));
vi.mock('@/hooks/shared/useClipboard', () => ({ useClipboard: () => ({ copy: mocks.copy }) }));
vi.mock('@/infrastructure/stateExport', () => ({
  supportsExactStateExport: () => true,
  fetchStateExport: mocks.yaml,
}));
vi.mock('@/infrastructure/export/stateArtifact', () => ({
  downloadArtifact: mocks.download,
  exportArtifactCard: mocks.export,
}));
const h1 = 'sha256:' + '1'.repeat(64);
const h2 = 'sha256:' + '2'.repeat(64);
const h3 = 'sha256:' + '3'.repeat(64);
const props = {
  projectId: 'p',
  branch: 'main',
  baseDigest: h2,
  hidden: false,
  loading: false,
  onHistory: vi.fn(),
  onRetry: vi.fn(),
};
const commit = (hash: string) => ({
  project_id: 'p',
  hash,
  address_number: hash === h1 ? '1' : '2',
  branch: 'main',
  content: { trees: [], relations: [] },
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.commit.mockImplementation(async (hash: string) => commit(hash));
  mocks.schema.mockImplementation((_: string, hash: string) => ({
    loading: false,
    snapshot: { bindings: [{ schemaName: hash === h1 ? 'Original' : 'Base schema' }] },
  }));
  mocks.yaml.mockImplementation(async (_: string, hash: string) => ({
    content: hash === h1 ? 'title: Earlier' : 'title: Baseline',
  }));
  mocks.copy.mockResolvedValue(true);
  mocks.export.mockResolvedValue(new Blob());
});
it.each([
  'html',
  'png',
] as const)('uses the same History revision for preview, Schema, copy and %s export', async (format) => {
  render(<WorkspaceShareCard {...props} historyDigest={h1} />);
  await screen.findByText('Earlier');
  expect(screen.getByText('Original')).toBeInTheDocument();
  expect(mocks.schema).toHaveBeenCalledWith('p', h1);
  expect(mocks.yaml).toHaveBeenCalledWith(
    'p',
    h1,
    'yaml',
    'full-state-value',
    expect.any(AbortSignal)
  );
  fireEvent.click(screen.getByRole('button', { name: 'Copy version link' }));
  expect(mocks.copy).toHaveBeenCalledWith(
    location.origin + '/team/settings/commits/1?view=structure&artifact=1'
  );
  fireEvent.keyDown(screen.getByRole('button', { name: 'Export' }), { key: 'Enter' });
  fireEvent.click(
    await screen.findByRole('menuitem', { name: format === 'html' ? /HTML/ : /PNG/ })
  );
  await waitFor(() =>
    expect(mocks.download).toHaveBeenCalledWith(expect.any(Blob), `state-111111111111.${format}`)
  );
  expect(mocks.export.mock.calls[0][0]).toHaveTextContent(h1);
  expect(mocks.export.mock.calls[0][0]).toHaveTextContent('Original');
  expect(mocks.export.mock.calls[0][0]).not.toHaveTextContent('Baseline');
});
it('pins the loaded Draft base, ignores a moving head and drops the old card on version switch', async () => {
  const ui = render(<WorkspaceShareCard {...props} />);
  await screen.findByText('Baseline');
  ui.rerender(<WorkspaceShareCard {...props} baseDigest={h3} />);
  expect(mocks.commit).toHaveBeenCalledExactlyOnceWith(h2, 'p');
  expect(screen.getByText('Base schema')).toBeInTheDocument();
  ui.rerender(<WorkspaceShareCard {...props} historyDigest={h1} />);
  expect(screen.queryByText('Baseline')).toBeNull();
  expect(screen.getByRole('button', { name: 'Copy version link' })).toBeDisabled();
  await screen.findByText('Earlier');
});
it('does not substitute the branch head for an empty base or a mismatched response', async () => {
  const ui = render(<WorkspaceShareCard {...props} baseDigest={null} />);
  fireEvent.click(screen.getByRole('button', { name: 'Choose from History' }));
  expect(props.onHistory).toHaveBeenCalledOnce();
  expect(mocks.commit).not.toHaveBeenCalled();
  mocks.commit.mockResolvedValueOnce(commit(h3));
  ui.rerender(<WorkspaceShareCard {...props} historyDigest={h1} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('does not match');
  expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  expect(mocks.yaml).not.toHaveBeenCalled();
});
it('keeps actions disabled on denied access', async () => {
  mocks.yaml.mockRejectedValueOnce(new Error('Forbidden'));
  render(<WorkspaceShareCard {...props} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load');
  expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Copy version link' })).toBeDisabled();
});

it.each([
  'html',
  'png',
])('exports the requested %s card from Shell without an active draft', async (format) => {
  render(
    <ShareCardRepository.Provider
      value={{ name: 'Launch notes', description: 'Current project description' }}
    >
      <PinnedShareCard
        projectId="p"
        branch="main"
        digest={h1}
        source="Committed"
        hidden={false}
        cardLabels
      />
    </ShareCardRepository.Provider>
  );
  await screen.findByText('Earlier');
  expect(screen.getByText('Launch notes')).toBeVisible();
  expect(screen.getByText('Current project description')).toBeVisible();
  expect(screen.getByText('Recipients need repository access.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Copy card link' }));
  expect(
    await screen.findByText('Card link copied. Recipients need repository access.')
  ).toBeVisible();
  expect(mocks.copy).toHaveBeenCalledWith(
    location.origin + '/team/settings/commits/1?view=structure&artifact=1'
  );
  fireEvent.keyDown(screen.getByRole('button', { name: 'Download card' }), { key: 'Enter' });
  fireEvent.click(
    await screen.findByRole('menuitem', { name: format === 'html' ? /HTML/ : /PNG/ })
  );
  await waitFor(() =>
    expect(mocks.download).toHaveBeenCalledWith(expect.any(Blob), 'state-111111111111.' + format)
  );
  expect(mocks.export.mock.calls[0][0]).toHaveTextContent('Current project description');
  expect(mocks.export.mock.calls[0][0]).toHaveTextContent(h1);
});
