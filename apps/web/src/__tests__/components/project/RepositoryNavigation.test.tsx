// @vitest-environment jsdom

import '@testing-library/jest-dom';
import type { RepositorySchemaStartup } from '@t3x-dev/api-client';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { RepositoryNavigation } from '@/components/project/RepositoryNavigation';
import { RepositoryViewData } from '@/components/project/RepositoryRouteContext';
import { useStudioPreview } from '@/hooks/schemas/useStudioPreview';
import { previewStudioSelection } from '@/infrastructure/schemaStudio';

const mocks = vi.hoisted(() => ({ workspaces: vi.fn() }));
vi.mock('next/link', () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({
    href,
    onNavigate,
    scroll: _scroll,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { onNavigate?: () => void; scroll?: boolean }) => (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.();
      }}
    />
  ),
}));
vi.mock('@/hooks/shared/useBranches', () => ({ useBranches: () => ({}) }));
vi.mock('@/hooks/workspaces/useProjectWorkspaces', () => ({
  useProjectWorkspaces: mocks.workspaces,
}));
vi.mock('@/infrastructure/schemaStudio', () => ({ previewStudioSelection: vi.fn() }));

const bound = {
  id: 'draft-1',
  revision: 7,
  targetBranch: 'main',
  status: 'draft',
  schemaBindings: [{ schemaHash: 'bound' }],
  schemaActivity: { hasEditCandidate: false, hasPendingTask: true },
};
const readPreview = vi.mocked(previewStudioSelection);

beforeEach(() => {
  readPreview.mockReset();
  mocks.workspaces.mockReturnValue({ workspaces: [bound], error: null });
});

function SelectedPreview() {
  const { data, loading } = useStudioPreview(
    'project',
    { candidateIds: [], workspaceId: bound.id },
    bound.revision,
    bound.targetBranch
  );
  return <output>{loading ? 'Waiting for preview' : data?.schemaHash}</output>;
}

function Repository({
  entered = false,
  initialSchema,
  workspaceId,
}: {
  entered?: boolean;
  initialSchema?: RepositorySchemaStartup;
  workspaceId?: string;
}) {
  return (
    <RepositoryViewData
      active
      projectId="project"
      initialSchema={initialSchema}
      schemaBranch={entered ? 'main' : undefined}
    >
      <RepositoryNavigation
        repoPath="/team/repo"
        settingsHref="/team/repo/settings"
        onSettingsNavigate={() => {}}
        activeTab={entered ? 'schemas' : 'state'}
        projectIdNavigation={false}
        workspaceId={workspaceId}
      />
      {entered && <SelectedPreview />}
    </RepositoryViewData>
  );
}

it('starts the exact bound preview on Schema navigation and shares it with the destination', async () => {
  let finish: (data: Awaited<ReturnType<typeof previewStudioSelection>>) => void = () => {};
  readPreview.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const { rerender } = render(<Repository />);
  expect(readPreview).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('link', { name: 'Schema' }));
  expect(readPreview).toHaveBeenCalledExactlyOnceWith('project', {
    candidateIds: [],
    workspaceId: bound.id,
  });
  rerender(<Repository entered />);
  expect(screen.getByText('Waiting for preview')).toBeVisible();
  expect(readPreview).toHaveBeenCalledTimes(1);

  await act(async () =>
    finish({
      schemaHash: 'bound',
      workspace: { id: bound.id, revision: bound.revision, boundSchema: { nodes: {} } },
    } as Awaited<ReturnType<typeof previewStudioSelection>>)
  );
  expect(screen.getByText('bound')).toBeVisible();
  expect(readPreview).toHaveBeenCalledTimes(1);
});

it('leaves preview selection to recovery when a saved edit has pending changes', () => {
  mocks.workspaces.mockReturnValue({
    error: null,
    workspaces: [{ ...bound, schemaActivity: { ...bound.schemaActivity, hasEditCandidate: true } }],
  });
  render(<Repository />);

  fireEvent.click(screen.getByRole('link', { name: 'Schema' }));
  expect(readPreview).not.toHaveBeenCalled();
});

it('prefetches an explicitly selected Workspace on the same branch as the startup snapshot', () => {
  const other = { ...bound, id: 'draft-2' };
  mocks.workspaces.mockReturnValue({ workspaces: [bound, other], error: null });
  readPreview.mockReturnValueOnce(new Promise(() => {}));
  render(
    <Repository
      initialSchema={{ workspace: bound } as RepositorySchemaStartup}
      workspaceId={other.id}
    />
  );

  fireEvent.click(screen.getByRole('link', { name: 'Schema' }));
  expect(readPreview).toHaveBeenCalledExactlyOnceWith('project', {
    candidateIds: [],
    workspaceId: other.id,
  });
});
