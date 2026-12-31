// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ProjectWorkspacesTab } from '@/components/project/ProjectWorkspacesTab';

const mocks = vi.hoisted(() => ({
  query: 'tab=workspaces',
  workspaces: [] as { id: string; targetBranch: string }[],
  loading: false,
  error: null as string | null,
  replace: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/project/proj_test',
  useRouter: () => ({ replace: mocks.replace }),
  useSearchParams: () => new URLSearchParams(mocks.query),
}));
vi.mock('@/components/workspaces/WorkspaceSnapshotReview', () => ({
  WorkspaceSnapshotReview: ({
    snapshotId,
    workspaceId,
  }: {
    snapshotId: string;
    workspaceId: string;
  }) => (
    <section aria-label="Fixed review">
      {workspaceId} · {snapshotId}
    </section>
  ),
}));
vi.mock('@/hooks/shared/useSession', () => ({ useSessionUserId: () => 'user_a' }));
vi.mock('@/components/project/RepositoryRouteContext', () => ({
  useRepositoryViewData: () => ({
    workspaces: { workspaces: mocks.workspaces, loading: mocks.loading, error: mocks.error },
  }),
}));
beforeEach(() => {
  mocks.query = 'tab=workspaces';
  mocks.workspaces = [];
  mocks.loading = false;
  mocks.error = null;
  mocks.replace.mockReset();
});

function openLink(query: string) {
  mocks.query = 'tab=workspaces&' + query;
  render(<ProjectWorkspacesTab projectId="proj_test" />);
  const href = mocks.replace.mock.calls.at(-1)?.[0];
  return href && Object.fromEntries(new URL(href, 'http://localhost').searchParams);
}

it.each([
  ['', { tab: 'workspace-shell' }],
  ['branch=release', { tab: 'workspace-shell', branch: 'release' }],
  ['branch=release&workspaceMode=compose', { tab: 'workspace-shell', branch: 'release' }],
])('sends the old link "%s" to the same branch in Workspace', (query, target) => {
  expect(openLink(query)).toEqual(target);
});

it('opens the named draft on its own branch, also when the link names another branch', () => {
  mocks.workspaces = [
    { id: 'first', targetBranch: 'main' },
    { id: 'workspace_open:2', targetBranch: 'release' },
  ];
  expect(openLink('branch=main&workspace=workspace_open%3A2&workspaceMode=review')).toEqual({
    tab: 'workspace-shell',
    branch: 'release',
    draft: 'workspace_open:2',
    tool: 'review',
  });
});

it("opens a person's own draft without naming it, before it is saved", () => {
  expect(openLink('branch=release&workspace=workspace_branch%3Arelease%3Ahuman%3Auser_a')).toEqual({
    tab: 'workspace-shell',
    branch: 'release',
  });
});

it('does not open another draft when the named one is missing', () => {
  mocks.workspaces = [{ id: 'available', targetBranch: 'main' }];
  expect(openLink('workspace=missing')).toBeUndefined();
  expect(screen.getByRole('alert')).toHaveTextContent('This draft was not found');
  expect(screen.getByRole('link', { name: 'Open Workspace' })).toBeVisible();
});

it('waits for the list before it says that a draft is missing', () => {
  mocks.loading = true;
  expect(openLink('workspace=later')).toBeUndefined();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('loads an exact historical snapshot without mounting the live authoring workbench', () => {
  mocks.query = 'tab=workspaces&workspace=ws%3Amain&workspaceMode=review&reviewSnapshot=rvs_old';
  render(<ProjectWorkspacesTab projectId="proj_test" />);
  expect(screen.getByRole('region', { name: 'Fixed review' })).toHaveTextContent(
    'ws:main · rvs_old'
  );
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('does not silently fall back to a mutable draft for a malformed snapshot link', () => {
  mocks.query = 'tab=workspaces&reviewSnapshot=rvs_old';
  render(<ProjectWorkspacesTab projectId="proj_test" />);
  expect(screen.getByRole('alert')).toHaveTextContent('Workspace ID is required');
  expect(mocks.replace).not.toHaveBeenCalled();
});

it.each([
  'workspace=w&reviewSnapshot=',
  'workspace=w&reviewSnapshot=latest',
  'workspace=w&reviewSnapshot=..',
  'workspace=.&reviewSnapshot=rvs_saved',
  'workspace=w&reviewSnapshot=rvs_first&reviewSnapshot=rvs_other',
  'workspace=w&workspace=w2&reviewSnapshot=rvs_first',
])('does not issue live reads for an ambiguous or reserved fixed address %s', (query) => {
  mocks.query = 'tab=workspaces&' + query;
  render(<ProjectWorkspacesTab projectId="proj_test" />);
  expect(screen.getByRole('alert')).toHaveTextContent('Invalid fixed Review address');
  expect(screen.queryByRole('region', { name: 'Fixed review' })).toBeNull();
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('redirects a legacy Checks pane for a fixed snapshot to its exact check details', () => {
  mocks.query =
    'tab=workspaces&workspace=ws%3Amain&workspaceMode=review&reviewSnapshot=rvs_saved&reviewPane=checks';
  render(<ProjectWorkspacesTab projectId="proj_test" />);
  const href = new URL(mocks.replace.mock.calls.at(-1)![0], 'http://localhost');
  expect(href.pathname).toBe('/project/proj_test/checks/review%3Arvs_saved');
  const back = new URL(href.searchParams.get('returnTo')!, 'http://localhost');
  expect(back.searchParams.get('reviewSnapshot')).toBe('rvs_saved');
  expect(back.searchParams.has('reviewPane')).toBe(false);
});
