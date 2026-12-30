// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StateOverviewView } from '@/components/project/StateOverviewView';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';
import { historyTime } from '@/domain/format/formatters';
import type { ApiCommit } from '@/types/api';

const schema = vi.hoisted(() => ({
  draft: vi.fn((): unknown => ({})),
  candidate: vi.fn((): unknown => ({})),
}));
vi.mock('@/hooks/schemas/useSchemaDraftStatus', () => ({ useSchemaDraftStatus: schema.draft }));
vi.mock('@/hooks/schemas/useStudioSchemaEditCandidate', () => ({
  useStudioSchemaEditCandidate: schema.candidate,
}));

const overview = vi.hoisted(() => vi.fn());
const read = vi.hoisted(() => ({ commits: vi.fn(), since: vi.fn() }));
vi.mock('@/hooks/commits/useStateActivity', () => ({
  COMMITS_READ: 100,
  useCommitCount: read.commits,
}));
vi.mock('@/hooks/commits/useStateSince', () => ({ useStateSince: read.since }));
vi.mock('@/hooks/commits/useStateOverview', () => ({ useStateOverview: overview }));

vi.mock('@/hooks/projects/useProjects', () => ({
  useProjects: () => ({
    projects: [{ repository_profile: { tags: ['Existing'] } }],
    loading: false,
    error: null,
  }),
}));

const download = vi.hoisted(() => vi.fn());
vi.mock('@/utils/downloadTextFile', () => ({ downloadTextFile: download }));

function renderIntroduction(ui: Parameters<typeof render>[0]) {
  return render(ui);
}

const props = {
  projectId: 'p',
  commitDigest: `sha256:${'a'.repeat(64)}`,
  projectName: 'Evaluation schema',
  introductionSource: 'version' as const,
};
const commit = {
  hash: props.commitDigest,
  project_id: props.projectId,
  parents: ['sha256:before'],
  content: {
    trees: [
      {
        key: 'document',
        slots: { title: 'Hidden title', settings: { enabled: true } },
        children: [],
      },
    ],
    relations: [],
  },
} as ApiCommit;
beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  read.commits.mockReturnValue(undefined);
  read.since.mockReturnValue(null);
  overview.mockReturnValue({
    data: {
      author: {
        document: {
          description: 'Author description',
          tags: [],
          resources: [],
          readme:
            '# Guide\n\n<script>alert(1)</script>\n\n[Blocked](javascript:alert)\n\n[Good](https://example.test)\n\n![Remote](https://example.test/pixel.png)',
        },
      },
      summary: {
        items: [{ key: '', pointer: '/', type: 'string', childCount: null }],
        truncated: false,
      },
      render: {
        model: { value: { '': 'Empty-key content' } },
        recovery: { json: '{"":"Empty-key content"}' },
      },
    },
    loading: false,
    error: null,
  });
});
it('keeps author Markdown inert and prevents remote image requests', () => {
  const { container } = renderIntroduction(<StateOverviewView {...props} />);
  expect(screen.getByText('Author description')).toBeVisible();
  expect(container.querySelector('script')).toBeNull();
  expect(container.querySelector('img')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Blocked' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Good' })).toHaveAttribute('rel', 'noopener noreferrer');
});
it('opens with the State index and keeps the README contents reachable', async () => {
  render(<StateOverviewView {...props} />);
  expect(screen.queryByText('Empty-key content')).toBeNull();
  expect(screen.getByText('Directory unavailable')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Guide' })).toBeVisible();
  const introduction = screen.getByRole('region', { name: 'Version introduction' });
  expect(
    screen.getByRole('region', { name: 'Committed State' }).compareDocumentPosition(introduction) &
      Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  const sidebar = screen.getByRole('complementary', { name: 'State information' });
  expect(
    introduction.compareDocumentPosition(sidebar) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Expand rendered State' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Contents' }));
  fireEvent.click(screen.getByRole('button', { name: 'Guide' }));
  await waitFor(() => expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled());
  expect(screen.getByRole('heading', { name: 'Guide' })).toHaveFocus();
});
it('shows a retryable failure without showing old author content', () => {
  const retry = vi.fn();
  overview.mockReturnValue({ error: 'Revision unavailable', retry });
  renderIntroduction(<StateOverviewView {...props} />);
  expect(screen.queryByText('Author description')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
});

it('reads current committed content without requesting the overview again', () => {
  overview.mockReturnValue({ data: undefined, loading: false });
  render(<StateOverviewView {...props} introductionSource="repository" commit={commit} />);
  expect(overview).toHaveBeenCalledWith(props.projectId, null);
  expect(screen.getByText('document.yaml')).toBeVisible();
  expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
});

it.each([
  'repository',
  'version',
] as const)('labels the recorded decision maker on the %s State', (introductionSource) => {
  render(
    <StateOverviewView
      {...props}
      introductionSource={introductionSource}
      commit={{
        ...commit,
        committed_by: null,
        decided_by: { kind: 'human', id: 'reviewer' },
        operation_count: 1,
        message: 'Reviewed changes',
      }}
    />
  );
  const region = screen.getByRole('region', {
    name: introductionSource === 'version' ? 'Viewed version' : 'Current version',
  });
  expect(within(region).getByTitle('Decided by human reviewer')).toBeVisible();
  expect(region).toHaveTextContent('Reviewed changes');
});

it('keeps historical State readable while its introduction loads or fails', () => {
  const retry = vi.fn();
  overview.mockReturnValue({ data: undefined, loading: true, retry });
  const view = renderIntroduction(<StateOverviewView {...props} commit={commit} />);
  expect(overview).toHaveBeenCalledWith(props.projectId, props.commitDigest);
  expect(screen.getByText('document.yaml')).toBeVisible();
  expect(screen.getByText('Loading version introduction…')).toBeVisible();
  expect(screen.queryByText('Loading…')).not.toBeInTheDocument();

  overview.mockReturnValue({ error: 'Introduction unavailable', loading: false, retry });
  view.rerender(<StateOverviewView {...props} commit={commit} />);
  expect(screen.getByText('document.yaml')).toBeVisible();
  expect(screen.queryByText('This version did not load')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry introduction' }));
  expect(retry).toHaveBeenCalledOnce();
});

it('keeps the version introduction in its loading state while resolving the commit', () => {
  overview.mockReturnValue({ data: undefined, loading: false });
  render(<StateOverviewView {...props} commitDigest={null} stateLoading />);
  const readme = screen.getByRole('region', { name: 'Version introduction' });
  expect(within(readme).getByText('Loading version introduction…')).toBeVisible();
  expect(within(readme).queryByText('No README published for this revision.')).toBeNull();
});

it.each([
  { ...commit, hash: 'different-version' },
  { ...commit, project_id: 'other-project' },
])('never uses committed content from another version or repository', (staleCommit) => {
  overview.mockReturnValue({ data: undefined, loading: true });
  render(<StateOverviewView {...props} commit={staleCommit} />);
  expect(screen.queryByText('Settings')).not.toBeInTheDocument();
  expect(screen.getByText('Loading…')).toBeVisible();
});

it('shows repository identity once and retains committed values in Structure', () => {
  renderIntroduction(
    <StateOverviewView
      {...props}
      projectName="test-bug"
      projectOwner="Actual owner"
      projectVisibility="private"
      schemaName="Actual schema"
      historyHref="/history"
      historyReturnTo="/team/repo?branch=release%2Fcandidate"
      workspaceHref="/workspace"
      canEditRepository
      commits={[
        {
          hash: props.commitDigest,
          committed_at: '2026-09-09T00:00:00Z',
          message: 'Actual commit',
          branch: 'release/candidate',
        } as import('@/infrastructure/commits').ApiCommit,
      ]}
    />
  );
  expect(screen.getAllByText('Actual owner')).toHaveLength(1);
  expect(screen.getAllByText('Private')).toHaveLength(1);
  expect(screen.queryByText('Empty-key content')).toBeNull();
  expect(screen.getByText('Directory unavailable')).toBeVisible();
  expect(screen.queryByText('Monitoring enabled')).toBeNull();
  expect(screen.getByRole('link', { name: 'Propose change' })).toHaveAttribute(
    'href',
    '/workspace'
  );
});

it('renders an empty repository with its own metadata and no committed state', () => {
  overview.mockReturnValue({ data: undefined, loading: false });
  renderIntroduction(
    <StateOverviewView
      {...props}
      commitDigest={null}
      introductionSource="repository"
      projectName="ew"
      projectOwner="t3x-dev"
      projectVisibility="private"
      schemaName="t3x/state"
      workspaceHref="/project/empty?tab=workspaces"
      schemaHref="/project/empty?tab=schemas"
      canEditRepository
    />
  );
  expect(overview).toHaveBeenCalledWith('p', null);
  expect(screen.getByRole('heading', { name: 'ew' })).toBeVisible();
  expect(screen.queryByText('Release Control')).toBeNull();
  expect(screen.queryByText('Updated Sep 9')).toBeNull();
  expect(screen.queryByText('release-management')).toBeNull();
  expect(screen.getAllByText('t3x-dev').length).toBeGreaterThan(0);
  expect(screen.queryByText('Release with evidence')).toBeNull();
  expect(screen.getByText('No README added yet.')).toBeVisible();
  expect(screen.getByText('No commits yet')).toBeVisible();
  expect(
    within(screen.getByRole('region', { name: 'Committed State' })).getByRole('link', {
      name: 'Open Workspace',
    })
  ).toHaveAttribute('href', '/project/empty?tab=workspaces');
  expect(screen.getByRole('link', { name: 'Open Schema' })).toHaveAttribute(
    'href',
    '/project/empty?tab=schemas'
  );
  const summary = screen.getByText('Add content').closest('summary')!;
  expect(screen.getByText(/You can add a Schema later/)).not.toBeVisible();
  fireEvent.click(summary);
  expect(screen.getByText(/You can add a Schema later/)).toBeVisible();
  fireEvent.keyDown(summary, { key: 'Escape' });
  expect(screen.getByText(/You can add a Schema later/)).not.toBeVisible();
  expect(screen.queryByText(/Compose/)).toBeNull();
  expect(screen.queryByText('Committed')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Expand rendered State' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Propose change' })).toBeNull();
});

it('offers the same branch-scoped next steps with only a repository README', () => {
  overview.mockReturnValue({ data: undefined, loading: false });
  render(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      commitDigest={null}
      repositoryProfile={{ readme: '# Getting started', tags: [] }}
      canEditRepository
      schemaHref="/team/repo/branches/feature%2Fa/schemas"
      workspaceHref="/team/repo/branches/feature%2Fa/workspaces"
    />
  );
  expect(screen.getByRole('heading', { name: 'Getting started' })).toBeVisible();
  expect(screen.getByText('No commits yet')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Open Schema' })).toHaveAttribute(
    'href',
    '/team/repo/branches/feature%2Fa/schemas'
  );
  expect(screen.getByRole('link', { name: 'Open Workspace' })).toHaveAttribute(
    'href',
    '/team/repo/branches/feature%2Fa/workspaces'
  );
});

it('distinguishes the saved candidate from the definition in the current branch draft', () => {
  overview.mockReturnValue({ data: undefined, loading: false });
  const workspace = getProjectWorkspaceStarterCandidate('p');
  const view = {
    basis: { refName: workspace.targetBranch },
    currentSchema: { status: 'bound', schemaHash: 'active' },
  };
  const candidate = {
    workspaceId: workspace.id,
    revision: 3,
    authoringDraft: { resultSchemaHash: 'pending' },
  };
  schema.draft.mockReturnValue({ view });
  schema.candidate.mockReturnValue({ candidate });
  const content = () => (
    <StateOverviewView
      {...props}
      introductionSource="repository"
      commitDigest={null}
      canEditRepository
      branchWorkspace={workspace}
      schemaHref="/team/repo/branches/main/schemas"
      workspaceHref="/team/repo/workspace-shell"
    />
  );
  const ui = render(content());
  expect(screen.getByText('Not in use yet')).toBeVisible();
  expect(screen.getByText('Continue editing')).toBeVisible();
  schema.candidate.mockReturnValue({
    candidate: { ...candidate, authoringDraft: { resultSchemaHash: 'active' } },
  });
  ui.rerender(content());
  expect(screen.getByText('In use')).toBeVisible();
  expect(screen.queryByText('Not in use yet')).toBeNull();
  schema.draft.mockReturnValue({ view: { ...view, basis: { refName: 'other' } } });
  ui.rerender(content());
  expect(screen.getByText('Status unavailable')).toBeVisible();
  expect(screen.queryByText('In use')).toBeNull();
  schema.draft.mockReturnValue({});
  schema.candidate.mockReturnValue({});
});

it('explains read-only access without presenting setup or change links', () => {
  overview.mockReturnValue({ data: undefined, loading: false });
  render(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      commitDigest={null}
      schemaHref="/team/repo/branches/main/schemas"
      workspaceHref="/team/repo/branches/main/workspaces"
    />
  );
  expect(screen.getByRole('heading', { name: 'Edit access required' })).toBeVisible();
  expect(screen.getByText(/Contact a repository admin/)).toBeVisible();
  expect(screen.queryByText('Add content')).toBeNull();
  for (const name of ['Open Schema', 'Open Workspace', 'Propose change']) {
    expect(screen.queryByRole('link', { name })).toBeNull();
  }
});

it.each([
  'loading',
  'failed',
  'committed',
])('does not offer first-change guidance while State is %s', (state) => {
  overview.mockReturnValue({ data: undefined, loading: false });
  render(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      canEditRepository
      commitDigest={state === 'committed' ? commit.hash : null}
      commit={state === 'committed' ? commit : null}
      stateLoading={state === 'loading'}
      stateError={state === 'failed' ? 'Could not load State' : null}
      schemaHref="/team/repo/branches/main/schemas"
      workspaceHref="/team/repo/branches/main/workspaces"
    />
  );
  expect(screen.queryByRole('link', { name: 'Open Schema' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Open Workspace' })).toBeNull();
  expect(screen.queryByText('No commits yet')).toBeNull();
  if (state === 'failed')
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load State');
  if (state === 'committed') expect(screen.getByText('document.yaml')).toBeVisible();
});

it('renders the empty repository header instead of hiding it', () => {
  overview.mockReturnValue({ data: undefined, loading: false });
  renderIntroduction(
    <StateOverviewView {...props} commitDigest={null} headerOnly projectName="ew" />
  );
  expect(screen.getByRole('heading', { name: 'ew' })).toBeVisible();
});

it('groups unavailable badge runs and keeps ordinary adjacent images separate', () => {
  const readme =
    '![CI](https://img.shields.io/badge/ci-ok) ![Docs](https://badgen.net/badge/docs/ok)\n\n![One](one.png) ![Two](two.png)';
  const { container } = render(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      repositoryProfile={{ readme, tags: [] }}
    />
  );
  expect(screen.getAllByText('Badges unavailable')).toHaveLength(1);
  expect(screen.getByText('CI')).toBeVisible();
  expect(screen.getByText('Docs')).toBeVisible();
  expect(screen.getAllByText('Image unavailable')).toHaveLength(2);
  expect(container.querySelector('img')).toBeNull();
});

it('shows current repository information across heads without borrowing version content or resources', () => {
  const repository = {
    readme:
      '# Current repository\n\n![Missing](images/mark.png)\n\n<script>alert(1)</script>\n\n[Bad](javascript:alert)\n\n[Good](https://example.test)',
    tags: ['当前'],
  };
  const { rerender, container } = renderIntroduction(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      repositoryProfile={repository}
      projectDescription="Current description"
    />
  );
  expect(screen.getByRole('heading', { name: 'Current repository' })).toBeVisible();
  expect(screen.getByText('当前')).toBeVisible();
  expect(screen.getByText('Current description')).toBeVisible();
  expect(screen.queryByText('Author description')).toBeNull();
  expect(screen.getByText('Missing')).toBeVisible();
  expect(screen.getByText('Image unavailable')).toBeVisible();
  expect(container.querySelector('img, script')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Bad' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Good' })).toHaveAttribute('rel', 'noopener noreferrer');
  rerender(
    <StateOverviewView
      {...props}
      commitDigest="other-head"
      introductionSource="repository"
      repositoryProfile={repository}
    />
  );
  expect(screen.getByRole('heading', { name: 'Current repository' })).toBeVisible();
  rerender(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      repositoryProfile={{ readme: '', tags: [] }}
      projectName="test-bug"
    />
  );
  expect(screen.getByText('No README added yet.')).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Guide' })).toBeNull();
  expect(screen.getByRole('heading', { name: 'test-bug' })).toBeVisible();
  expect(screen.queryByText('Release Control')).toBeNull();
  expect(screen.queryByText('Release with evidence')).toBeNull();
});

it('keeps missing historical introductions empty even with current repository information', () => {
  const data = overview().data;
  overview.mockReturnValue({ data: { ...data, author: null }, loading: false });
  renderIntroduction(
    <StateOverviewView
      {...props}
      repositoryProfile={{ readme: '# Current repository', tags: ['Current tag'] }}
      projectDescription="Current description"
      canEditRepository
      onSaveRepositoryProfile={vi.fn()}
    />
  );
  expect(screen.getByRole('region', { name: 'Version introduction' })).toBeVisible();
  expect(screen.getByText('No README published for this revision.')).toBeVisible();
  expect(screen.queryByText('Current repository')).toBeNull();
  expect(screen.queryByText('Current description')).toBeNull();
  expect(screen.queryByText('Current tag')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add README' })).toBeNull();
});

it('offers authorized editing with no Commit and keeps failed input, cancellation and empty saves distinct', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('Save failed')).mockResolvedValue(undefined);
  overview.mockReturnValue({ data: undefined, loading: false });
  const repositoryProps = {
    ...props,
    introductionSource: 'repository' as const,
    commitDigest: null,
    repositoryProfile: { readme: 'Saved README', tags: ['Saved tag'] },
    canEditRepository: true,
    onSaveRepositoryProfile: save,
  };
  const { rerender } = renderIntroduction(<StateOverviewView {...repositoryProps} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit README' }));
  expect(screen.getByRole('textbox', { name: 'Repository README' })).toHaveValue('Saved README');
  fireEvent.change(screen.getByRole('textbox', { name: 'Repository README' }), {
    target: { value: 'Draft' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save README' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Save failed'));
  expect(screen.getByRole('textbox', { name: 'Repository README' })).toHaveValue('Draft');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(save).toHaveBeenCalledExactlyOnceWith({ readme: 'Draft' });
  fireEvent.click(screen.getByRole('button', { name: 'Edit README' }));
  expect(screen.getByRole('textbox', { name: 'Repository README' })).toHaveValue('Saved README');
  fireEvent.change(screen.getByRole('textbox', { name: 'Repository README' }), {
    target: { value: '' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save README' }));
  await waitFor(() =>
    expect(screen.queryByRole('textbox', { name: 'Repository README' })).toBeNull()
  );
  expect(save).toHaveBeenLastCalledWith({ readme: '' });
  rerender(
    <StateOverviewView
      {...repositoryProps}
      repositoryProfile={{ readme: '', tags: ['Saved tag'] }}
    />
  );
  expect(screen.getByRole('button', { name: 'Add README' })).toBeVisible();
  expect(screen.getByText('Saved tag')).toBeVisible();
});

it('saves only normalized tags and blocks duplicate submission while pending', async () => {
  let finish!: () => void;
  const save = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  overview.mockReturnValue({ data: undefined, loading: false });
  renderIntroduction(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      commitDigest={null}
      repositoryNamespace="design-team"
      canEditRepository
      onSaveRepositoryProfile={save}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add tags' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Existing' }));
  const input = screen.getByRole('textbox', { name: 'Tags', exact: true });
  for (const tag of ['中文', ' Dev ', '中文']) {
    fireEvent.change(input, { target: { value: tag } });
    fireEvent.keyDown(input, { key: 'Enter' });
  }
  fireEvent.change(input, { target: { value: 'Unfinished' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save tags' }));
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  fireEvent.submit(screen.getByRole('button', { name: 'Saving…' }).closest('form')!);
  expect(save).toHaveBeenCalledExactlyOnceWith({ tags: ['Existing', '中文', 'Dev', 'Unfinished'] });
  finish();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('prefills only an empty README draft from current repository metadata and persists only on Save', async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const repositoryProps = {
    ...props,
    introductionSource: 'repository' as const,
    projectName: 'Catalog',
    projectDescription: 'Repository description',
    repositoryProfile: { readme: '', tags: [] },
    canEditRepository: true,
    onSaveRepositoryProfile: save,
  };
  const { rerender } = renderIntroduction(<StateOverviewView {...repositoryProps} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add README', exact: true }));
  expect(screen.getByRole('form', { name: 'Edit repository README' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'Repository README' })).toHaveValue(
    '# Catalog\n\nRepository description\n'
  );
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('button', { name: 'Add README' })).toBeVisible();
  expect(save).not.toHaveBeenCalled();
  rerender(<StateOverviewView {...repositoryProps} projectName="Renamed" projectDescription="" />);
  fireEvent.click(screen.getByRole('button', { name: 'Add README', exact: true }));
  expect(screen.getByRole('textbox', { name: 'Repository README' })).toHaveValue('# Renamed\n');
  fireEvent.click(screen.getByRole('button', { name: 'Save README', exact: true }));
  await waitFor(() =>
    expect(screen.queryByRole('textbox', { name: 'Repository README' })).toBeNull()
  );
  expect(save).toHaveBeenCalledExactlyOnceWith({ readme: '# Renamed\n' });
});

it('keeps repository information visible when State fails, without executable viewer edit controls', () => {
  overview.mockReturnValue({
    data: undefined,
    loading: false,
    error: 'State request failed',
    retry: vi.fn(),
  });
  renderIntroduction(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      repositoryProfile={{ readme: '# Available', tags: [] }}
      onSaveRepositoryProfile={vi.fn()}
    />
  );
  expect(screen.getByRole('heading', { name: 'Available' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Edit README' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add tags' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
});

it('preserves an unsaved repository README when the viewed business Commit changes', () => {
  const ownProps = {
    ...props,
    introductionSource: 'repository' as const,
    repositoryProfile: { readme: 'Saved', tags: [] },
    canEditRepository: true,
    onSaveRepositoryProfile: vi.fn(),
  };
  const { rerender } = renderIntroduction(<StateOverviewView {...ownProps} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit README', exact: true }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Repository README' }), {
    target: { value: 'Unsaved work' },
  });
  rerender(<StateOverviewView {...ownProps} commitDigest="different-branch-head" />);
  expect(screen.getByRole('textbox', { name: 'Repository README' })).toHaveValue('Unsaved work');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
  expect(ownProps.onSaveRepositoryProfile).not.toHaveBeenCalled();
});

it.each([
  null,
  commit,
])('uses the same header-only README when empty with commit %s', (selected) => {
  const view = render(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      commit={selected}
      commitDigest={selected?.hash ?? null}
      repositoryProfile={{ readme: '  ', tags: [] }}
      onViewStructure={vi.fn()}
      canEditRepository
      onSaveRepositoryProfile={vi.fn()}
    />
  );
  const readme = screen.getByRole('region', { name: 'Repository information' });
  const header = within(readme).getByRole('heading', { name: 'README' }).closest('header')!;
  expect(readme.children).toHaveLength(1);
  expect(within(header).getByRole('button', { name: 'Add README' })).toBeVisible();
  expect(within(readme).queryByText('View in Structure')).toBeNull();
  view.rerender(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      commit={selected}
      commitDigest={selected?.hash ?? null}
      onSaveRepositoryProfile={vi.fn()}
    />
  );
  expect(readme.children).toHaveLength(1);
  expect(within(readme).getByText('No README added yet.').closest('header')).toBeTruthy();
  expect(within(readme).queryByRole('button')).toBeNull();
});

it('opens Structure from a populated README without selecting a directory', () => {
  const inspect = vi.fn();
  render(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      repositoryProfile={{ readme: 'Guide', tags: [] }}
      commit={commit}
      onViewStructure={inspect}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'View in Structure' }));
  expect(inspect).toHaveBeenCalledExactlyOnceWith();
});

it('lists everything directly below the root and navigates using full paths', () => {
  const inspect = vi.fn();
  const groups = {
    ...commit,
    content: {
      trees: [
        {
          key: 'candidate',
          slots: { count: 2, checks: { verify: { nested: true } }, items: ['b', 'a'] },
          children: [{ key: 'empty', slots: {}, children: [] }],
        },
      ],
      relations: [],
    },
  } as ApiCommit;
  const changed = { ...groups, committed_at: '2026-12-17T08:00:00Z' };
  render(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      commit={groups}
      changedBy={new Map([['candidate/items', changed]])}
      onViewStructure={inspect}
    />
  );
  const rows = within(screen.getByRole('list', { name: 'Project files' })).getAllByRole('listitem');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toHaveTextContent(/^candidate\.yaml Added/);
  // The newest change inside the file is the change of the file.
  expect(rows[0].querySelector('time')).toHaveAttribute('datetime', '2026-12-17T08:00:00Z');
  fireEvent.click(within(rows[0]).getByRole('button', { name: /^candidate/ }));
  expect(inspect).toHaveBeenCalledExactlyOnceWith('candidate');
});

it('shows content with several sections as one file, named like the project', () => {
  const inspect = vi.fn();
  const trees = ['first', 'second'].map((key) => ({
    key,
    slots: { checks: { ok: true } },
    children: [],
  }));
  render(
    <StateOverviewView
      {...props}
      commit={{ ...commit, content: { trees, relations: [] } }}
      onViewStructure={inspect}
    />
  );
  const [file, ...others] = within(
    screen.getByRole('list', { name: 'Project files' })
  ).getAllByRole('listitem');
  expect(others).toEqual([]);
  expect(file).toHaveTextContent(new RegExp(`^${props.projectName}\\.yaml`));
  fireEvent.click(within(file).getByRole('button', { name: /^Eval/ }));
  expect(inspect).toHaveBeenCalledExactlyOnceWith(undefined);
});

it('opens folders, finds a file by path and shows long lists in steps', () => {
  const inspect = vi.fn();
  const files = (names: string[]) =>
    names.map((key) => ({ key, slots: { kind: 'Service' }, children: [] }));
  const names = Array.from({ length: 30 }, (_, i) => `s${i}.yaml`);
  const trees = [
    { key: 'cluster', slots: {}, children: [{ key: 'prod', slots: {}, children: files(names) }] },
    ...files(Array.from({ length: 25 }, (_, i) => `root${i}.yaml`)),
  ];
  render(
    <StateOverviewView
      {...props}
      commit={{ ...commit, content: { trees, relations: [] } }}
      onViewStructure={inspect}
    />
  );
  const index = within(screen.getByRole('region', { name: 'Committed State' }));
  const folder = index.getByRole('button', { name: /^cluster\/prod\/ 30 files/ });
  expect(folder).toHaveAttribute('aria-expanded', 'false');
  expect(index.queryByRole('button', { name: /^root24\.yaml/ })).toBeNull();
  fireEvent.click(index.getByRole('button', { name: 'Show 6 more' }));
  expect(index.getByRole('button', { name: /^root24\.yaml/ })).toBeVisible();
  fireEvent.click(folder);
  expect(index.getByRole('button', { name: /^s7\.yaml/ })).toBeVisible();

  const search = index.getByRole('searchbox', { name: 'Find a file' });
  fireEvent.change(search, { target: { value: 'prod/s29' } });
  expect(index.getAllByRole('listitem')).toHaveLength(1);
  fireEvent.click(index.getByRole('button', { name: /^cluster\/prod\/s29\.yaml/ }));
  expect(inspect).toHaveBeenCalledExactlyOnceWith('cluster/prod/s29/yaml');
  fireEvent.change(search, { target: { value: 'missing' } });
  expect(index.getByText('No file path matches “missing”.')).toBeVisible();
});

it('puts the file that changed last at the top of a long list', () => {
  const files = Array.from({ length: 25 }, (_, i) => ({
    key: `team${i}.yaml`,
    slots: { kind: 'Service' },
    children: [],
  }));
  render(
    <StateOverviewView
      {...props}
      commit={{ ...commit, content: { trees: files, relations: [] } }}
      changedBy={new Map([['team24/yaml', { ...commit, committed_at: '2026-07-01T00:00:00Z' }]])}
    />
  );
  const index = within(screen.getByRole('region', { name: 'Committed State' }));
  const [first, second] = index.getAllByRole('listitem');
  expect(first).toHaveTextContent('team24.yaml');
  expect(second).toHaveTextContent('team0.yaml');
});

it('shows the files of a project with a schema at the top, and downloads one', async () => {
  const files = { key: 'app.yaml', slots: { kind: 'Service', port: '80' }, children: [] };
  const trees = [{ key: 'my_app', slots: {}, children: [files] }];
  render(
    <StateOverviewView
      {...props}
      commit={{ ...commit, content: { trees, relations: [], schemaRoot: 'my_app' } }}
    />
  );
  const index = within(screen.getByRole('region', { name: 'Committed State' }));
  expect(index.queryByText(/my_app/)).toBeNull();
  fireEvent.keyDown(index.getByRole('button', { name: 'Actions for app.yaml' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Download' }));
  await waitFor(() =>
    expect(download).toHaveBeenCalledExactlyOnceWith(
      'app.yaml',
      "kind: Service\nport: '80'\n",
      'application/yaml'
    )
  );
});

it('keeps single values out of the file level', () => {
  const inspect = vi.fn();
  const trees = [
    {
      key: 'document',
      slots: { title: 'Hidden title', count: 2, present: false, value: null },
      children: [],
    },
  ];
  render(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      commit={{ ...commit, content: { trees, relations: [] } }}
      onViewStructure={inspect}
    />
  );
  const index = screen.getByRole('region', { name: 'Committed State' });
  const rows = within(index).getAllByRole('listitem');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toHaveTextContent(/^document\.yaml/);
  expect(index).not.toHaveTextContent('Hidden title');
  expect(index).not.toHaveTextContent('No commits yet');
  fireEvent.click(within(rows[0]).getByRole('button', { name: /^document/ }));
  expect(inspect).toHaveBeenCalledExactlyOnceWith('document');
});

it('links the commit above the index and preserves the standalone History entry', () => {
  const reader = vi.fn(() => <p>Legacy preview</p>);
  render(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      commit={{ ...commit, message: 'Actual version' }}
      historyHref="/history?branch=main"
      reader={reader}
    />
  );
  const sidebar = screen.getByRole('complementary', { name: 'State information' });
  expect(within(sidebar).getByRole('link', { name: 'History' })).toHaveAttribute(
    'href',
    '/history?branch=main'
  );
  expect(
    within(screen.getByRole('region', { name: 'Committed State' })).getByRole('link', {
      name: 'Actual version',
    })
  ).toHaveAttribute('href', `/history?branch=main&commit=${encodeURIComponent(commit.hash)}`);
  expect(reader).not.toHaveBeenCalled();
  expect(screen.queryByText('Content preview')).toBeNull();
});

it('only offers description editing for the current editable repository', () => {
  const save = vi.fn();
  const view = render(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      canEditRepository
      onSaveDescription={save}
    />
  );
  expect(screen.getByRole('button', { name: 'Add repository description' })).toBeVisible();
  view.rerender(<StateOverviewView {...props} canEditRepository onSaveDescription={save} />);
  expect(screen.queryByRole('button', { name: /repository description/ })).toBeNull();
  view.rerender(
    <StateOverviewView {...props} introductionSource="repository" onSaveDescription={save} />
  );
  expect(screen.queryByRole('button', { name: /repository description/ })).toBeNull();
});

it('pairs version labels with the selected commit, its message link and Schema', () => {
  const committed_at = '2026-09-09T00:00:00Z';
  const selected = { ...commit, committed_at, message: 'Service settings', operation_count: 1 };
  const view = render(
    <StateOverviewView
      {...props}
      commit={selected}
      historyHref="/history"
      schemaName="Service"
      schemaHref="/schema"
    />
  );
  const region = screen.getByRole('region', { name: 'Viewed version' });
  const facts = screen.getByRole('complementary', { name: 'State information' });
  expect(
    within(facts)
      .getAllByRole('term')
      .map((term) => term.textContent)
  ).toEqual(['Follows']);
  expect(facts).toHaveTextContent('the Service rules');
  expect(region.querySelector('time')).toHaveAttribute('title', historyTime(committed_at));
  expect(
    within(region).getByRole('link', { name: 'Service settings' }).getAttribute('href')
  ).toContain('/history');
  expect(within(facts).getByRole('link', { name: 'Service' })).toHaveAttribute('href', '/schema');
  view.rerender(<StateOverviewView {...props} commit={{ ...selected, committed_at: 'invalid' }} />);
  expect(region.querySelector('time')).toBeNull();
});

it('omits empty read-only groups and retains each authorized add action', () => {
  const initial = { ...props, introductionSource: 'repository' as const, commit };
  const view = render(<StateOverviewView {...initial} />);
  expect(screen.queryByRole('region', { name: 'About this project' })).toBeNull();
  view.rerender(<StateOverviewView {...initial} projectDescription="Read only" />);
  expect(screen.queryByRole('group', { name: 'Repository tags' })).toBeNull();
  view.rerender(
    <StateOverviewView
      {...initial}
      canEditRepository
      onSaveDescription={vi.fn()}
      onSaveRepositoryProfile={vi.fn()}
    />
  );
  expect(screen.getByRole('button', { name: 'Add repository description' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add tags' })).toBeVisible();
});

it('shows the value that changed last in a file, and marks what is new since the last visit', () => {
  overview.mockReturnValue({ data: undefined, loading: false });
  read.commits.mockReturnValue(100);
  read.since.mockReturnValue({ changes: [{ path: 'plan/trip.yaml/end' }] });
  const onViewStructure = vi.fn();
  const files = (end: string, nights: number) => ({
    trees: [
      { key: 'trip.yaml', slots: { end, goal: 'Rest' }, children: [] },
      { key: 'budget.yaml', slots: { nights, stars: nights }, children: [] },
      { key: 'notes.yaml', slots: { text: 'Pack light' }, children: [] },
    ],
    relations: [],
    schemaRoot: undefined,
  });
  const plan = (end: string, nights: number) => ({
    trees: [{ key: 'plan', slots: {}, children: files(end, nights).trees }],
    relations: [],
    schemaRoot: 'plan',
  });
  const first = { ...commit, hash: 'first', content: plan('13 April', 3) } as unknown as ApiCommit;
  const changed = {
    ...commit,
    content: plan('14 April', 4),
    committed_at: '2025-12-28T10:00:00Z',
    committed_by: { kind: 'human', id: 'human:local-user' },
  } as unknown as ApiCommit;
  render(
    <StateOverviewView
      {...props}
      introductionSource="repository"
      commit={changed}
      historyHref="/history"
      changedBy={
        new Map([
          ['plan/trip/yaml', changed],
          ['plan/budget/yaml', changed],
          ['plan/notes/yaml', first],
        ])
      }
      parents={new Map([[changed.hash, first]])}
      onViewStructure={onViewStructure}
    />
  );
  const head = within(screen.getByRole('region', { name: 'Current version' }));
  expect(head.getByRole('link', { name: '100+ commits' })).toHaveAttribute('href', '/history');
  // The commit has no message, so the places it changed name it.
  expect(head.getByText(/trip|budget|End|Nights/i)).toBeVisible();

  const [trip, budget, notes] = within(
    screen.getByRole('list', { name: 'Project files' })
  ).getAllByRole('listitem');
  expect(trip).toHaveTextContent(/End.*13 April.*14 April.*You.*28 Dec 2025/);
  expect(within(trip).getByRole('img', { name: 'Changed since your last visit' })).toBeVisible();
  expect(budget).toHaveTextContent(/Nights.*3.*4.*\+1 more/);
  expect(within(budget).queryByRole('img', { name: /last visit/ })).toBeNull();
  expect(notes).toHaveTextContent(/^notes\.yaml Added/);
  fireEvent.click(within(trip).getByRole('button', { name: /^trip/ }));
  expect(onViewStructure).toHaveBeenCalledWith('plan/trip/yaml');
});
