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
  head: 'sha256:head' as string | null,
  prepared: true,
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
          authoringLedger: data.prepared ? {} : undefined,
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
    localStorage.clear();
    vi.clearAllMocks();
    data.uses.mockReturnValue({});
    data.savedEdit.mockReturnValue({});
    data.versions.mockReturnValue({ versions: [] });
    data.head = 'sha256:head';
    data.prepared = true;
    data.query = '';
    data.commit.mockReturnValue({ snapshot, loading: false });
    data.draft.mockReturnValue({ view, loading: false });
  });
  it('restores a chosen tab per project and lets field links open Structure only for that visit', () => {
    const reader = <SchemaReading projectId="p" canEdit />;
    const first = render(reader);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Rules' }), { button: 0 });
    first.unmount();
    data.query = new URLSearchParams({ schemaCommit: 'sha256:old', schemaField: field }).toString();
    const linked = render(reader);
    expect(screen.getByRole('tab', { name: 'Fields' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('treeitem', { selected: true })).toHaveTextContent('goal');
    linked.unmount();
    data.query = '';
    const another = render(<SchemaReading projectId="other" canEdit />);
    expect(screen.getByRole('tab', { name: 'Fields' })).toHaveAttribute('aria-selected', 'true');
    another.unmount();
    render(reader);
    expect(screen.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the three entry points usable with optional details and a local example', () => {
    data.head = null;
    data.prepared = false;
    data.draft.mockReturnValue({});
    render(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByRole('link', { name: 'Create schema' })).toHaveAttribute(
      'href',
      '/org/repo/branches/main/schemas?schemaMode=edit&schemaTab=structure&workspace=workspace%3A1'
    );
    expect(screen.getByRole('link', { name: 'Browse library' })).toHaveAttribute(
      'href',
      expect.stringContaining('workspace=workspace%3A1')
    );
    expect(screen.getByRole('link', { name: 'Combine modules' })).toHaveAttribute(
      'href',
      expect.stringContaining('schemaTools=modules')
    );
    expect(screen.queryByRole('link', { name: 'Edit schema' })).toBeNull();
    expect(screen.getByText(/Add the first section/)).not.toBeVisible();
    fireEvent.click(screen.getByText('Example · Task'));
    expect(screen.getByText('Text · Required')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Content' }));
    expect(screen.getByText('Write a test plan')).toBeVisible();
    expect(screen.getByText('Robin')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Schema' }));
    expect(screen.queryByText('Robin')).toBeNull();
    expect(data.commit).toHaveBeenCalledWith('p', null);
  });

  it.each([
    ['relations', 'No sections to connect'],
    ['rules', 'No fields to check'],
    ['changes', 'No changes yet'],
    ['versions', 'No draft yet'],
  ])('presents %s on an empty branch without reporting a read failure', (tab, text) => {
    data.head = null;
    data.query = 'schemaTab=' + tab;
    data.prepared = false;
    data.draft.mockReturnValue({});
    render(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByText(text)).toBeVisible();
    expect(screen.queryByText(/unavailable/i)).toBeNull();
    expect(screen.getAllByRole('tab')).toHaveLength(tab === 'rules' || tab === 'relations' ? 3 : 4);
    if (tab === 'versions') expect(screen.getByText('No published versions')).toBeVisible();
    else if (tab !== 'changes')
      expect(screen.getByRole('button', { name: 'Go to fields' })).toBeEnabled();
  });

  it('resumes a saved candidate separately from the adopted private definition before the first commit', () => {
    data.head = null;
    const candidate = {
      workspaceId: 'workspace:1',
      revision: 2,
      authoringDraft: { resultSchemaHash: 'other' },
    };
    data.savedEdit.mockReturnValue({ candidate });
    const ui = render(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByText('Schema in progress')).toBeVisible();
    expect(screen.queryByText(/r2/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Continue editing' })).toHaveAttribute(
      'href',
      expect.stringContaining('workspace=workspace%3A1')
    );
    expect(screen.queryByText('Start from scratch')).toBeNull();
    data.savedEdit.mockReturnValue({
      candidate: { ...candidate, authoringDraft: { resultSchemaHash: snapshot.schemaHash } },
    });
    ui.rerender(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByText('In your draft')).toBeVisible();
    expect(screen.getByRole('link', { name: 'View draft Schema' })).toHaveAttribute(
      'href',
      expect.stringContaining('schemaRevision=4')
    );
    expect(screen.getByRole('link', { name: 'Open Workspace' })).toHaveAttribute(
      'href',
      '/org/repo/workspace-shell'
    );
    expect(screen.queryByText('Schema in progress')).toBeNull();
  });

  it('does not infer adoption for an unchecked candidate or an unknown draft', () => {
    data.head = null;
    data.savedEdit.mockReturnValue({ candidate: { workspaceId: 'workspace:1', revision: 5 } });
    const ui = render(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByText('Schema in progress')).toBeVisible();
    expect(screen.queryByText('In your draft')).toBeNull();
    data.draft.mockReturnValue({ view: { ...view, currentSchema: { status: 'unknown' } } });
    ui.rerender(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be verified');
    expect(screen.queryByText('Start from scratch')).toBeNull();
  });

  it('does not offer setup when results are pending, unavailable or read-only', () => {
    data.head = null;
    data.draft.mockReturnValue({ loading: true });
    const ui = render(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByText('Checking the Workspace…')).toBeVisible();
    expect(screen.queryByText('Start from scratch')).toBeNull();
    data.draft.mockReturnValue({ error: 'Draft read failed' });
    ui.rerender(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByRole('alert')).toHaveTextContent('Draft read failed');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Create schema' })).toBeNull();
    data.draft.mockReturnValue({ view });
    ui.rerender(<SchemaReading projectId="p" canEdit={false} />);
    expect(screen.getByText('No committed Schema')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to State' })).toHaveAttribute(
      'href',
      '/org/repo'
    );
    expect(screen.queryByRole('link', { name: 'Create schema' })).toBeNull();
  });

  it('distinguishes an unapplied saved candidate only for the verified Workspace and binding', () => {
    data.query = new URLSearchParams(query).toString();
    const candidate = {
      workspaceId: 'workspace:1',
      revision: 2,
      authoringDraft: { resultSchemaHash: 'other' },
    };
    data.savedEdit.mockReturnValue({ candidate });
    const { rerender } = render(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByText('Newer changes are in the editor')).toBeVisible();
    for (const other of [
      null,
      { ...candidate, workspaceId: 'another' },
      { ...candidate, authoringDraft: { resultSchemaHash: snapshot.schemaHash } },
      { ...candidate, authoringDraft: {} },
    ]) {
      data.savedEdit.mockReturnValue({ candidate: other });
      rerender(<SchemaReading projectId="p" canEdit />);
      expect(screen.queryByText('Newer changes are in the editor')).not.toBeInTheDocument();
    }
  });
  it('opens for reading and says in one line that schema changes wait in the draft', () => {
    data.draft.mockReturnValue({ view: { ...view, schemaHasChanges: true }, loading: false });
    const { rerender } = render(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByRole('link', { name: 'Edit schema' })).toBeVisible();
    const line = /schema changes that are not saved yet/;
    expect(screen.getByText(line)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'See changes' }));
    data.query = window.location.search;
    rerender(<SchemaReading projectId="p" canEdit />);
    expect(screen.queryByText(line)).not.toBeInTheDocument();
    data.query = '';
    rerender(<SchemaReading key="reader" projectId="p" />);
    expect(screen.queryByText(line)).not.toBeInTheDocument();
    data.draft.mockReturnValue({ view, loading: false });
    rerender(<SchemaReading key="clean" projectId="p" canEdit />);
    expect(screen.queryByText(line)).not.toBeInTheDocument();
  });
  it('pins the requested version even after the branch advanced, then returns to the same field', () => {
    const back = '/org/repo/commits/5?view=structure&field=' + encodeURIComponent(field);
    data.query = new URLSearchParams({
      schemaCommit: 'sha256:old',
      returnTo: back,
      schemaField: field,
    }).toString();
    render(<SchemaReading projectId="p" canEdit />);
    expect(data.commit).toHaveBeenCalledWith('p', 'sha256:old');
    const row = screen.getByRole('treeitem', { selected: true });
    expect(row).toHaveTextContent('goal');
    expect(row).toHaveTextContent('Required');
    expect(screen.getByRole('link', { name: 'Back to State' })).toHaveAttribute('href', back);
    expect(screen.queryByRole('link', { name: 'Edit schema' })).toBeNull();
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
    render(<SchemaReading projectId="p" canEdit />);
    expect(data.commit).toHaveBeenCalledWith('p', 'sha256:old');
    expect(data.uses).toHaveBeenCalledWith('p', 'sha256:old');
    // The rules come first. Who set them and the values wait in a closed part.
    const more = screen.getByText('Who set this, and its values');
    expect(more.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(more);
    const usage = within(screen.getByRole('region', { name: 'Values' }));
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
    expect(screen.getByText('No matching fields')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    fireEvent.click(screen.getByRole('button', { name: 'Collapse items' }));
    expect(screen.queryByRole('treeitem', { selected: true })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand items' }));
    expect(screen.getByRole('treeitem', { selected: true })).toHaveTextContent('goal');
    fireEvent.click(screen.getByRole('button', { name: 'YAML' }));
    expect(screen.getByRole('button', { name: 'Copy YAML' })).toBeVisible();
    expect(screen.queryByRole('tree')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getByRole('link', { name: field })).toBeInTheDocument();
  });
  it('withholds a version if the address response belongs to a different number', () => {
    data.query = 'schemaCommit=6';
    render(<SchemaReading projectId="p" canEdit />);
    expect(data.commit).toHaveBeenCalledWith('p', null);
    expect(data.uses).toHaveBeenCalledWith('p', null);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be verified');
    expect(screen.queryByText('Weekly goals')).toBeNull();
  });
  it('inspects the exact Workspace revision without substituting the branch or saved candidate', () => {
    data.query = new URLSearchParams(query).toString();
    data.commit.mockReturnValue({ snapshot: null, loading: false });
    render(<SchemaReading projectId="p" canEdit />);
    expect(data.commit).toHaveBeenCalledWith('p', null);
    expect(data.draft).toHaveBeenCalledWith('p', 'workspace:1', 4, true);
    expect(screen.getByRole('treeitem', { name: /goal/, selected: true })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to Workspace' })).toHaveAttribute(
      'href',
      '/org/repo/workspace-shell'
    );
    const edit = new URL(
      screen.getByRole('link', { name: 'Edit schema' }).getAttribute('href')!,
      'http://local'
    );
    expect(edit.searchParams.get('workspace')).toBe('workspace:1');
    expect(edit.searchParams.get('definitionField')).toBe('items/goal');
    const more = screen.getByRole('button', { name: 'More schema actions' });
    more.focus();
    fireEvent.keyDown(more, { key: 'Enter' });
    const modules = new URL(
      screen.getByRole('menuitem', { name: 'Combine modules…' }).getAttribute('href')!,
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
    render(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.queryByRole('tree')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Edit schema' })).toBeNull();
  });
  it('keeps a missing or unbound snapshot distinct from a known draft', () => {
    data.commit.mockReturnValue({ snapshot: null, loading: false });
    const ui = render(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByText('This version has no schema to show')).toBeVisible();
    expect(screen.queryByText('Weekly goals')).not.toBeInTheDocument();
    data.commit.mockReturnValue({ snapshot: { status: 'unbound' }, loading: false });
    ui.rerender(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByText('No schema yet')).toBeVisible();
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
    render(<SchemaReading projectId="p" canEdit />);
    expect(screen.getAllByRole('tab')).toHaveLength(4);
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
    render(<SchemaReading projectId="p" canEdit />);
    expect(screen.getByRole('alert')).toHaveTextContent('Unavailable');
    expect(screen.queryByText('2.0')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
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
    render(<SchemaReading projectId="p" canEdit />);
    expect(screen.queryByRole('link', { name: 'Continue editing' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Publish to public catalog…' })).toBeNull();
    expect(screen.getByText('Not in use yet')).toBeVisible();
  });
});
