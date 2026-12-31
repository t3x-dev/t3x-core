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

const mocks = vi.hoisted(() => ({ workspaces: vi.fn(), reviews: vi.fn() }));
vi.mock('@/queries/reviews', () => ({ fetchProjectReviews: mocks.reviews }));
vi.mock('next/link', () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({
    href,
    onNavigate,
    prefetch,
    scroll: _scroll,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    onNavigate?: () => void;
    prefetch?: boolean;
    scroll?: boolean;
  }) => (
    <a
      {...props}
      href={href}
      data-prefetch={prefetch}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.();
      }}
    />
  ),
}));
vi.mock('@/components/search/ProjectSearch', () => ({
  ProjectSearch: () => <p>Search opened</p>,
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

it('prefetches Schema in view and other common routes on pointer or keyboard intent', () => {
  render(<Repository workspaceId="draft-1" />);
  const tab = (name: string) => screen.getByRole('link', { name });

  expect(tab('State')).toHaveAttribute('data-prefetch', 'false');
  expect(tab('Schema')).toHaveAttribute('data-prefetch', 'true');
  expect(tab('Schema')).toHaveAttribute('href', '/team/repo/schemas?workspace=draft-1');
  for (const name of ['Workspace', 'Run', 'Reviews', 'Community', 'Settings']) {
    expect(tab(name)).toHaveAttribute('data-prefetch', 'false');
  }

  for (const name of ['Workspace', 'Reviews']) {
    fireEvent.mouseEnter(tab(name));
    expect(tab(name)).toHaveAttribute('data-prefetch', 'true');
  }
  fireEvent.focus(tab('Run'));
  expect(tab('Run')).toHaveAttribute('data-prefetch', 'true');
  fireEvent.mouseEnter(tab('Settings'));
  expect(tab('Settings')).toHaveAttribute('data-prefetch', 'false');
  expect(readPreview).not.toHaveBeenCalled();
});

it.each([
  ['workspace_branch:trip', '/team/repo/branches/trip/schemas'],
  ['workspace_branch:trip%2Fkyoto:human:u_1', '/team/repo/branches/trip%2Fkyoto/schemas'],
])('opens Schema for reading on the branch of a branch draft (%s)', (draft, href) => {
  render(<Repository workspaceId={draft} />);
  expect(screen.getByRole('link', { name: 'Schema' })).toHaveAttribute('href', href);
});

it('keeps the tabs when the draft in the address is damaged', () => {
  render(<Repository workspaceId="workspace_branch:%" />);
  expect(screen.getByRole('link', { name: 'Schema' })).toHaveAttribute(
    'href',
    '/team/repo/schemas?workspace=workspace_branch%3A%25'
  );
});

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

it('shows how many reviews wait, and only to people who can decide', async () => {
  const counts = { open: 4, done: 0, needs_decision: 2, blocked: 1, ready: 1 };
  mocks.reviews.mockResolvedValue({ reviews: [], counts, finished: [], next_cursor: null });
  const tabs = (projectId: string, canDecide: boolean) => (
    <RepositoryNavigation
      activeTab="state"
      repoPath="/team/repo"
      settingsHref="/team/repo/settings"
      onSettingsNavigate={() => {}}
      projectId={projectId}
      canDecide={canDecide}
      projectIdNavigation={false}
    />
  );
  const view = render(tabs('reader', false));
  expect(screen.getByRole('link', { name: 'Reviews' })).toBeVisible();
  expect(mocks.reviews).not.toHaveBeenCalled();
  view.rerender(tabs('waiting', true));
  expect(await screen.findByRole('link', { name: 'Reviews, 3 waiting' })).toHaveTextContent('3');

  mocks.reviews.mockResolvedValue({
    reviews: [],
    counts: { ...counts, needs_decision: 0, ready: 0 },
    finished: [],
    next_cursor: null,
  });
  view.rerender(tabs('nothing', true));
  expect(await screen.findByRole('link', { name: 'Reviews' })).toBeVisible();
});

it('opens the search of the project with its button or a slash, but not while typing', async () => {
  mocks.reviews.mockResolvedValue({ reviews: [], counts: { needs_decision: 0, ready: 0 } });
  const nav = (projectId?: string) => (
    <>
      <input aria-label="Note" />
      <RepositoryNavigation
        repoPath="/team/repo"
        settingsHref="/team/repo/settings"
        onSettingsNavigate={() => {}}
        activeTab="state"
        projectId={projectId}
        projectIdNavigation={false}
      />
    </>
  );
  const view = render(nav());
  expect(screen.queryByRole('button', { name: 'Search this project' })).not.toBeInTheDocument();
  view.rerender(nav('project'));
  fireEvent.keyDown(screen.getByLabelText('Note'), { key: '/' });
  expect(screen.queryByText('Search opened')).not.toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: '/' });
  expect(await screen.findByText('Search opened')).toBeInTheDocument();
});
