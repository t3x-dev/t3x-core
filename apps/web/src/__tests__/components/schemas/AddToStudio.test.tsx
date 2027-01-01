// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AddToStudio } from '@/components/schemas/AddToStudio';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  add: vi.fn(),
  project: vi.fn(),
  startup: vi.fn(),
  pin: vi.fn(),
  preview: vi.fn(),
  save: vi.fn(),
  more: vi.fn(),
  hasMore: false,
  items: [] as unknown[],
  targets: [
    { projectId: 'target', name: 'Target' },
    { projectId: 'other', name: 'Other' },
  ],
}));
vi.mock('@/queries/project', () => ({ fetchProject: mocks.project }));
vi.mock('@/infrastructure/schemaStudio', () => ({
  readRepositorySchemaStartup: mocks.startup,
  addStudioCandidate: mocks.pin,
  previewStudioSelection: mocks.preview,
  saveStudioSchemaEditCandidate: mocks.save,
  readStudioSchemaEditCandidate: vi.fn().mockResolvedValue(null),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/hooks/explore/useExploreData', () => ({
  useSchemaTargets: () => ({
    data: { items: mocks.targets, has_more: mocks.hasMore },
    loadMore: mocks.more,
  }),
}));
vi.mock('@/hooks/accounts/useNamespaceAccounts', () => ({
  useNamespaceAccounts: () => ({ accounts: [{ namespace: { slug: 'ana' } }] }),
}));
vi.mock('@/hooks/schemas/useStudioCandidates', () => ({
  useStudioCandidates: () => ({ items: mocks.items, add: mocks.add }),
}));
beforeEach(() => {
  mocks.push.mockReset();
  mocks.add.mockReset().mockResolvedValue({
    id: 'saved',
    available: true,
    source: {
      projectId: source.sourceProjectId,
      canonicalName: source.canonicalName,
      version: source.version,
      hash: source.expectedHash,
    },
  });
  mocks.more.mockReset();
  mocks.hasMore = false;
  mocks.items = [];
  mocks.targets = [
    { projectId: 'target', name: 'Target' },
    { projectId: 'other', name: 'Other' },
  ];
});
const source = {
  sourceProjectId: 'publisher',
  canonicalName: 'team/definition',
  version: '2.0.0',
  expectedHash: 'sha256:exact',
};
function mount() {
  render(
    <AddToStudio
      source={source}
      title="Definition"
      defaultProjectId="target"
      defaultWorkspaceId="upgrade-work"
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Use Schema' }));
}
it('carries the reviewed Workspace to Studio without applying the definition', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Add to schema' }));
  await waitFor(() =>
    expect(mocks.push).toHaveBeenCalledWith(
      '/project/target?tab=schemas&schemaView=studio&candidate=saved&workspace=upgrade-work'
    )
  );
  expect(mocks.add).toHaveBeenCalledWith(source);
});
it('does not carry a Workspace ID into a different destination project', async () => {
  mount();
  fireEvent.change(screen.getByLabelText('Destination project'), { target: { value: 'other' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add to schema' }));
  await waitFor(() =>
    expect(mocks.push).toHaveBeenCalledWith(
      '/project/other?tab=schemas&schemaView=studio&candidate=saved'
    )
  );
});
it('does not reuse a same-name release from another source project', async () => {
  mocks.items = [
    {
      id: 'wrong-owner',
      source: {
        projectId: 'different',
        canonicalName: source.canonicalName,
        version: source.version,
        hash: source.expectedHash,
      },
    },
  ];
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Add to schema' }));
  await waitFor(() => expect(mocks.add).toHaveBeenCalledWith(source));
});

it('requires a deliberate destination selection on global Explore and retains the exact return URL', async () => {
  const returnTo =
    '/explore?catalogName=team%2Fdefinition&catalogVersion=2.0.0&catalogHash=sha256%3Aexact';
  render(
    <AddToStudio
      source={source}
      title="Definition"
      defaultProjectId="target"
      defaultWorkspaceId="w"
      branch="main"
      requireSelection
      returnTo={returnTo}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Use Schema' }));
  expect(screen.getByLabelText('Destination project')).toHaveValue('');
  expect(screen.queryByRole('button', { name: 'Add to schema' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Destination project'), { target: { value: 'target' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add to schema' }));
  await waitFor(() => expect(mocks.push).toHaveBeenCalled());
  const url = new URL(mocks.push.mock.calls[0][0], 'http://local');
  expect(url.searchParams.get('returnTo')).toBe(returnTo);
  expect(url.searchParams.get('workspace')).toBe('w');
  expect(url.searchParams.get('branch')).toBe('main');
});
it('offers creation without an editable target and preserves the release on the new-project link', () => {
  mocks.targets = [];
  render(
    <AddToStudio
      source={source}
      title="Definition"
      defaultProjectId=""
      requireSelection
      returnTo="/explore?catalogName=team%2Fdefinition"
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Use Schema' }));
  expect(screen.getByText('You don’t have an editable project yet.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /New project/ })).toHaveAttribute(
    'href',
    '/ana/new?returnTo=%2Fexplore%3FcatalogName%3Dteam%252Fdefinition'
  );
  expect(mocks.add).not.toHaveBeenCalled();
});
it('keeps paging when an authority-filtered page has no eligible projects', () => {
  mocks.targets = [];
  mocks.hasMore = true;
  mount();
  expect(screen.queryByText('You don’t have an editable project yet.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Load more projects' }));
  expect(mocks.more).toHaveBeenCalledOnce();
});
it('does not report success when the selected release becomes unavailable', async () => {
  mocks.add.mockResolvedValue({ id: 'saved', available: false, source: null });
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Add to schema' }));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This exact release is no longer available.'
    )
  );
  expect(mocks.push).not.toHaveBeenCalled();
});
it('revalidates an already-saved release at the server before opening Studio', async () => {
  mocks.items = [
    {
      id: 'saved',
      source: {
        projectId: 'publisher',
        canonicalName: source.canonicalName,
        version: source.version,
        hash: source.expectedHash,
      },
    },
  ];
  mocks.add.mockRejectedValue(new Error('Source no longer authorized'));
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Open schema' }));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('Source no longer authorized')
  );
  expect(mocks.add).toHaveBeenCalledWith(source);
  expect(mocks.push).not.toHaveBeenCalled();
});

const importTarget = { projectId: 'target', workspaceId: 'draft', branch: 'feature' };
const destination = {
  project: { project_id: 'target', namespace: 'team', name: 'Demo', can_edit: true },
  address: { canonical_path: '/team/Demo', redirect: false },
  branch: { name: 'feature' },
  workspace: {
    projectId: 'target',
    id: 'draft',
    targetBranch: 'feature',
    revision: 3,
    schemaBindings: [],
    schemaActivity: { hasEditCandidate: false, hasPendingTask: false },
  },
};
const pin = {
  projectId: 'publisher',
  canonicalName: source.canonicalName,
  version: source.version,
  hash: source.expectedHash,
  artifactVersionId: 'version-id',
};
function openProjectImport(startup = destination) {
  mocks.project.mockResolvedValue({ project_id: 'target', namespace: 'team', name: 'Demo' });
  mocks.startup.mockReset().mockResolvedValue(startup);
  mocks.pin
    .mockReset()
    .mockResolvedValue({ projectId: 'target', id: 'source-id', available: true, source: pin });
  mocks.preview.mockReset().mockResolvedValue({
    schema: { nodes: { list: {} } },
    schemaHash: 'compiled-hash',
    report: { valid: true },
    compositionConflicts: [],
    sources: [pin],
  });
  mocks.save.mockReset().mockResolvedValue({ candidate: { candidateId: 'edit', revision: 1 } });
  render(
    <AddToStudio
      title="Weekly goals"
      defaultProjectId="target"
      importTarget={importTarget}
      source={source}
      kind="module"
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Review import' }));
}
it('confirms a checked project and opens its saved definition without choosing a destination', async () => {
  openProjectImport();
  await screen.findByText('team / Demo · feature');
  expect(screen.getByRole('dialog')).toHaveTextContent('team/definition');
  expect(screen.getByRole('dialog')).toHaveTextContent('Weekly goals · 2.0.0 · module');
  expect(mocks.pin).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Destination project')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Import schema' }));
  await waitFor(() =>
    expect(mocks.push).toHaveBeenCalledWith('/team/Demo/branches/feature/schemas?workspace=draft')
  );
  expect(mocks.pin).toHaveBeenCalledWith('target', source);
  expect(mocks.preview).toHaveBeenCalledWith('target', { candidateIds: ['source-id'] });
  expect(mocks.save).toHaveBeenCalledWith(
    'target',
    'draft',
    expect.objectContaining({
      ifRevision: 0,
      ifWorkspaceRevision: 3,
      baseSchemaHash: 'compiled-hash',
      schemaDefinition: { nodes: { list: {} } },
      candidateIds: ['source-id'],
    })
  );
});
it.each([
  'hasEditCandidate',
  'hasPendingTask',
] as const)('opens composition without writing when the Workspace reports %s', async (flag) => {
  openProjectImport({
    ...destination,
    workspace: {
      ...destination.workspace,
      schemaActivity: { ...destination.workspace.schemaActivity, [flag]: true },
    },
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Save source and review' }));
  await waitFor(() =>
    expect(mocks.push).toHaveBeenCalledWith(
      '/team/Demo/branches/feature/schemas?workspace=draft&importSource=source-id'
    )
  );
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.preview).not.toHaveBeenCalled();
});
it('offers destination selection when the linked Workspace belongs to a different branch', async () => {
  openProjectImport({
    ...destination,
    workspace: { ...destination.workspace, targetBranch: 'other' },
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Workspace is no longer available');
  fireEvent.click(screen.getByRole('button', { name: 'Choose a project' }));
  expect(screen.getByLabelText('Destination project')).toBeInTheDocument();
  expect(mocks.pin).not.toHaveBeenCalled();
});
it('keeps the confirmed project source and reports a refused editor save', async () => {
  openProjectImport();
  await screen.findByText('team / Demo · feature');
  mocks.save.mockRejectedValue(new Error('The Workspace changed.'));
  fireEvent.click(screen.getByRole('button', { name: 'Import schema' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The Workspace changed.');
  expect(screen.getByText('This release is saved in the project’s sources.')).toBeInTheDocument();
  expect(mocks.push).not.toHaveBeenCalled();
});
