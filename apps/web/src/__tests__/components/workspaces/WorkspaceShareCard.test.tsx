// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { PinnedShareCard, ShareCardRepository } from '@/components/workspaces/WorkspaceShareCard';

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
