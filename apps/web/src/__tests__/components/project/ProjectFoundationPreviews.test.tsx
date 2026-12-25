// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectSchemasTab } from '@/components/project/ProjectSchemasTab';
import { ProjectWorkspacesTab } from '@/components/project/ProjectWorkspacesTab';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';
import type { WorkspaceCandidate } from '@/types/workspaces';

const mocks = vi.hoisted(() => ({
  workspaces: [] as WorkspaceCandidate[],
  query: 'tab=workspaces',
}));

vi.mock('@/hooks/schemas/useSchemaCatalog', () => ({
  useSchemaCatalog: () => ({ data: { items: [], has_more: false }, loading: false }),
  useSchemaCollections: () => [],
  useSchemaIntroduction: () => ({ loading: false }),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/t3x-dev/test-project/workspaces',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(mocks.query),
}));

vi.mock('@/hooks/workspaces/useProjectWorkspaces', () => ({
  useProjectWorkspaces: () => ({
    workspaces: mocks.workspaces,
    loading: false,
    error: null,
    refresh: vi.fn(),
    revalidate: vi.fn(),
  }),
}));

describe('project foundation previews', () => {
  beforeEach(() => {
    mocks.workspaces = [];
    mocks.query = 'tab=workspaces';
  });

  it('renders a clean main Workspaces workbench for any project id during W1', async () => {
    render(<ProjectWorkspacesTab projectId="proj_other" />);

    expect(await screen.findByRole('button', { name: 'Open Draft' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Workspace detail' })).toHaveAccessibleDescription(
      'Main workspace'
    );
    expect(screen.queryByText('PRD audience handoff')).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Workspace candidates' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Chat' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toBeVisible();
    expect(screen.queryByRole('tablist', { name: 'Workspace stage' })).toBeNull();
  });

  it('opens Schema in reading mode until editing is requested', () => {
    mocks.query = 'tab=schemas';
    render(<ProjectSchemasTab projectId="proj_other" />);
    expect(screen.getByRole('heading', { name: 'Schema' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Schema Studio' })).toBeNull();
  });

  it('opens Schema Studio without applying a definition', () => {
    mocks.query = 'tab=schemas&schemaMode=edit';
    render(<ProjectSchemasTab projectId="proj_other" />);

    expect(screen.getByRole('region', { name: 'Schema Studio' })).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('shows the saved schema binding in the workspace preview', async () => {
    mocks.workspaces = [
      {
        ...getProjectWorkspaceStarterCandidate('proj_other'),
        revision: 1,
        schemaBindings: [{ schemaName: 'Docker Compose', version: 'v2', mode: 'pinned' }],
      },
    ];
    render(<ProjectWorkspacesTab projectId="proj_other" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Open Draft' }));
    fireEvent.click(screen.getByRole('button', { name: 'Structure', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Schema', exact: true }));
    expect((await screen.findAllByText('Docker Compose v2')).length).toBeGreaterThan(0);
  });
});
