// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SchemaReading } from '@/components/schemas/SchemaReading';

const data = vi.hoisted(() => ({
  query: '',
  commit: vi.fn(),
  draft: vi.fn(),
  savedEdit: vi.fn(),
  versions: vi.fn(),
  uses: vi.fn(),
  head: 'sha256:head',
}));
vi.mock('@/hooks/projects/useRepositoryObjectAddress', () => ({
  useRepositoryObjectAddress: (_p: string, _kind: string, number: string) =>
    number ? { data: { id: 'sha256:old', number: '5' } } : {},
}));
vi.mock('@/hooks/schemas/useSchemaContent', () => ({ useSchemaContent: data.uses }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/org/repo/branches/main/schemas',
  useSearchParams: () => new URLSearchParams(data.query),
}));
vi.mock('@/components/project/RepositoryRouteContext', () => ({
  useRepositoryViewData: () => ({
    branches: { branchHeads: { main: data.head }, branches: ['main'] },
    workspaces: {
      workspaces: [
        {
          projectId: 'p',
          id: 'workspace:1',
          targetBranch: 'main',
          revision: 4,
          authoringLedger: {},
          status: 'draft',
        },
      ],
    },
  }),
}));
vi.mock('@/hooks/commits/useCommittedSchema', () => ({ useCommittedSchema: data.commit }));
vi.mock('@/hooks/schemas/useSchemaDraftStatus', () => ({ useSchemaDraftStatus: data.draft }));
vi.mock('@/hooks/schemas/useStudioSchemaEditCandidate', () => ({
  useStudioSchemaEditCandidate: data.savedEdit,
}));
vi.mock('@/hooks/schemas/useProjectYSchemaVersions', () => ({
  useProjectYSchemaVersions: data.versions,
}));
const snapshot = {
  status: 'bound',
  bindings: [{ rootKey: 'candidate', version: 'v1' }],
  schemaHash: 'sha256:version',
  definition: {
    name: 'Weekly goals',
    nodes: {
      items: { repeated: true, slots: { goal: { type: 'string' } }, requiredSlots: ['goal'] },
    },
  },
};
const view = { workspaceRevision: 4, basis: { refName: 'main' }, currentSchema: snapshot };
const field = 'candidate/items/test/goal';
const query = {
  workspace: 'workspace:1',
  schemaHash: snapshot.schemaHash,
  schemaRevision: '4',
  schemaField: field,
  returnTo: '/org/repo/workspace-shell',
};
describe('Read a specific Schema version', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    data.uses.mockReturnValue({});
    data.savedEdit.mockReturnValue({});
    data.versions.mockReturnValue({ versions: [] });
    data.head = 'sha256:head';
    data.query = '';
    data.commit.mockReturnValue({ snapshot, loading: false });
    data.draft.mockReturnValue({ view, loading: false });
  });
  it('distinguishes an unapplied saved candidate only for the verified Workspace and binding', () => {
    data.query = new URLSearchParams(query).toString();
    const candidate = {
      workspaceId: 'workspace:1',
      revision: 2,
      authoringDraft: { resultSchemaHash: 'other' },
    };
    data.savedEdit.mockReturnValue({ candidate });
    const { rerender } = render(<SchemaReading projectId="p" />);
    expect(screen.getByText(/Candidate r2 saved, not applied/)).toBeVisible();
    for (const other of [
      null,
      { ...candidate, workspaceId: 'another' },
      { ...candidate, authoringDraft: { resultSchemaHash: snapshot.schemaHash } },
      { ...candidate, authoringDraft: {} },
    ]) {
      data.savedEdit.mockReturnValue({ candidate: other });
      rerender(<SchemaReading projectId="p" />);
      expect(screen.queryByText(/not applied/)).not.toBeInTheDocument();
    }
  });
  it('pins the requested version even after the branch advanced, then returns to the same field', () => {
    const back = '/org/repo/commits/5?view=structure&field=' + encodeURIComponent(field);
    data.query = new URLSearchParams({
      schemaCommit: 'sha256:old',
      returnTo: back,
      schemaField: field,
    }).toString();
    render(<SchemaReading projectId="p" />);
    expect(data.commit).toHaveBeenCalledWith('p', 'sha256:old');
    const detail = screen.getByRole('complementary', { name: 'Field definition' });
    expect(detail).toHaveTextContent('items/goal');
    expect(detail).toHaveTextContent('Required');
    expect(screen.getByRole('link', { name: 'Back to State at old' })).toHaveAttribute(
      'href',
      back
    );
    expect(screen.queryByRole('link', { name: 'Edit in Studio' })).toBeNull();
  });
  it('resolves commit numbers and only exposes verified locations from that snapshot', () => {
    data.query = 'schemaCommit=5&definitionField=items%2Fgoal';
    data.uses.mockReturnValue({
      data: {
        project_id: 'p',
        hash: 'sha256:old',
        address_number: '5',
        content: {
          trees: [
            {
              key: 'candidate',
              children: [
                { key: 'items', children: [{ key: 'test', slots: { goal: 'Review data' } }] },
              ],
            },
          ],
        },
      },
    });
    render(<SchemaReading projectId="p" />);
    expect(data.commit).toHaveBeenCalledWith('p', 'sha256:old');
    expect(data.uses).toHaveBeenCalledWith('p', 'sha256:old');
    const usage = within(screen.getByRole('complementary', { name: 'Field definition' }));
    const href = new URL(
      usage.getByRole('link', { name: field }).getAttribute('href')!,
      'http://local'
    );
    expect(href.pathname).toBe('/org/repo/commits/5');
    expect(href.searchParams.get('field')).toBe(field);
    expect(href.searchParams.get('returnTo')).toContain('schemaCommit=5');
    expect(usage.getByText('Review data')).toBeVisible();
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: '@@unknown' } });
    expect(screen.getByText('No matching fields.')).toBeVisible();
    fireEvent.click(usage.getByRole('button', { name: 'Clear search and show selected' }));
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.queryByRole('button', { name: 'Inspect items/goal' })).toBeNull();
    fireEvent.click(usage.getByRole('button', { name: 'Show selected in tree' }));
    expect(screen.getByRole('button', { name: 'Inspect items/goal' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'YAML' }));
    expect(screen.getByRole('button', { name: 'Copy YAML' })).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tree' }));
    expect(screen.getByRole('link', { name: field })).toBeVisible();
  });
  it('withholds a version if the address response belongs to a different number', () => {
    data.query = 'schemaCommit=6';
    render(<SchemaReading projectId="p" />);
    expect(data.commit).toHaveBeenCalledWith('p', null);
    expect(data.uses).toHaveBeenCalledWith('p', null);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be verified');
    expect(screen.queryByText('Weekly goals')).toBeNull();
  });
  it('inspects the exact Workspace revision without substituting the branch or saved candidate', () => {
    data.query = new URLSearchParams(query).toString();
    data.commit.mockReturnValue({ snapshot: null, loading: false });
    render(<SchemaReading projectId="p" />);
    expect(data.commit).toHaveBeenCalledWith('p', null);
    expect(data.draft).toHaveBeenCalledWith('p', 'workspace:1', 4, true);
    expect(
      within(screen.getByRole('region', { name: 'Schema version' })).getByText('Weekly goals')
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to Workspace' })).toHaveAttribute(
      'href',
      '/org/repo/workspace-shell'
    );
    const edit = new URL(
      screen.getByRole('link', { name: 'Edit in Studio' }).getAttribute('href')!,
      'http://local'
    );
    expect(edit.searchParams.get('workspace')).toBe('workspace:1');
    expect(edit.searchParams.get('definitionField')).toBe('items/goal');
    const modules = new URL(
      screen.getByRole('link', { name: 'Compose with modules' }).getAttribute('href')!,
      'http://local'
    );
    expect(modules.searchParams.get('schemaTools')).toBe('modules');
    expect(modules.searchParams.get('workspace')).toBe('workspace:1');
    expect(modules.searchParams.get('definitionField')).toBe('items/goal');
    expect(modules.searchParams.get('schemaMode')).toBe('edit');
  });
  it.each([
    { workspace: 'other' },
    { schemaRevision: '3' },
    { schemaHash: 'sha256:wrong' },
    { schemaCommit: 'sha256:unrelated' },
  ])('refuses a different target %o', (next) => {
    data.query = new URLSearchParams({ ...query, ...next }).toString();
    render(<SchemaReading projectId="p" />);
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Schema version' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Edit in Studio' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Compose with modules' })).toBeNull();
  });
  it('keeps a missing or unbound snapshot distinct from a known draft', () => {
    data.commit.mockReturnValue({ snapshot: null, loading: false });
    const ui = render(<SchemaReading projectId="p" />);
    expect(screen.getByText('Definition unavailable')).toBeVisible();
    expect(screen.queryByText('Weekly goals')).not.toBeInTheDocument();
    data.commit.mockReturnValue({ snapshot: { status: 'unbound' }, loading: false });
    ui.rerender(<SchemaReading projectId="p" />);
    expect(screen.getByText('No Schema bound')).toBeVisible();
  });

  it('allows browsing published definitions even without an applied binding or a current candidate', () => {
    data.query = 'schemaTab=versions';
    data.commit.mockReturnValue({ snapshot: { status: 'unbound' }, loading: false });
    const version = {
      canonicalName: 'team/tasks',
      title: 'Shared tasks',
      version: '1.0',
      artifactVersionId: 'v1',
      schema: { nodes: { tasks: {} } },
    };
    data.versions.mockReturnValue({
      versions: [version, { ...version, status: 'draft', version: '2.0', artifactVersionId: 'v2' }],
    });
    render(<SchemaReading projectId="p" />);
    expect(screen.getAllByRole('tab')).toHaveLength(5);
    expect(screen.queryByText('2.0')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View team/tasks · 1.0' }));
    expect(screen.queryByRole('link', { name: /View public version/ })).toBeNull();
    expect(screen.getByRole('region', { name: 'Published definition 1.0' })).toHaveTextContent(
      'tasks:'
    );
    expect(screen.queryByRole('button', { name: /Compare from/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Continue editing' })).toBeNull();
  });
  it('withholds stale records on failed refresh and allows retry without altering the binding', () => {
    data.query = 'schemaTab=versions';
    const refresh = vi.fn();
    data.versions.mockReturnValue({
      versions: [{ canonicalName: 'other', version: '2.0' }],
      error: 'Unavailable',
      refresh,
    });
    render(<SchemaReading projectId="p" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Unavailable');
    expect(screen.queryByText('2.0')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('does not allow editing a candidate from a historical commit', () => {
    data.query = 'schemaTab=versions&schemaCommit=5';
    data.savedEdit.mockReturnValue({
      candidate: {
        workspaceId: 'workspace:1',
        revision: 2,
        authoringDraft: { resultSchemaHash: 'other' },
      },
    });
    render(<SchemaReading projectId="p" />);
    expect(screen.queryByRole('link', { name: 'Continue editing' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Publish to public catalog…' })).toBeNull();
    expect(screen.getByText('Candidate r2')).toBeVisible();
  });
});
