// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceCurrentDraft } from '@/components/workspaces/WorkspaceCurrentDraft';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';

const mocks = vi.hoisted(() => ({
  schema: {
    definition: undefined as Record<string, unknown> | undefined,
    hasCandidate: false,
    loading: false,
    error: undefined as string | undefined,
  },
  pending: { data: { status: 'none', pending: null } },
}));
vi.mock('@/hooks/schemas/useWorkspaceDraftSchema', () => ({
  useWorkspaceDraftSchema: () => mocks.schema,
}));
vi.mock('@/hooks/schemas/useWorkspaceSchemaPending', () => ({
  useWorkspaceSchemaPending: () => mocks.pending,
}));

describe('Workspace current Draft sidebar', () => {
  beforeEach(() => {
    mocks.schema = {
      definition: {
        nodes: { product: { required: true, slots: { title: { type: 'string', minLength: 1 } } } },
      },
      hasCandidate: false,
      loading: false,
      error: undefined,
    };
  });
  it('shows current content and bound definition as read-only trees without a redundant outer collapse', () => {
    const candidate = {
      ...getProjectWorkspaceStarterCandidate('proj_1'),
      schemaBindings: [{ schemaName: 'Product Schema', version: 'v2', mode: 'pinned' as const }],
    };
    const current = {
      domain: 't3x.dev/semantic-content',
      content: {
        trees: [
          {
            key: 'product',
            slots: { title: 'Current title', enabled: false, count: 0 },
            children: [{ key: 'notes', slots: { text: 'Details' }, children: [] }],
          },
        ],
        relations: [],
      },
    };
    render(<WorkspaceCurrentDraft candidate={candidate} current={current} revision={4} enabled />);
    const panel = screen.getByRole('region', { name: 'Current Draft' });
    expect(within(panel).getByText('Content r4')).toBeVisible();
    expect(within(panel).getByText('Current title')).toBeVisible();
    expect(within(panel).getByText('false')).toBeVisible();
    expect(within(panel).getByText('0')).toBeVisible();
    expect(within(panel).queryByText('Details')).not.toBeInTheDocument();
    fireEvent.click(
      within(panel).getByRole('button', {
        name: 'Content content/trees/[key=product]/children/[key=notes]',
      })
    );
    expect(within(panel).getByText('Details')).toBeVisible();
    fireEvent.click(within(panel).getByRole('button', { name: 'Node product' }));
    expect(within(panel).getByText('minLength: 1')).toBeVisible();
    expect(within(panel).queryByRole('textbox')).not.toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: /save|apply|adopt/i })
    ).not.toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: 'Toggle current Draft' })
    ).not.toBeInTheDocument();
    expect(within(panel).getByText('Current title')).toBeVisible();
  });
  it('inspects a node independently from expanding it and restores the tree after closing Details', () => {
    const current = { release: { status: 'Ready', priority: 0 } };
    render(
      <WorkspaceCurrentDraft
        candidate={getProjectWorkspaceStarterCandidate('proj_1')}
        current={current}
        enabled
      />
    );
    const toggle = screen.getByRole('button', { name: 'Content release' });
    const wasExpanded = toggle.getAttribute('aria-expanded');
    fireEvent.click(screen.getByRole('button', { name: 'Select content release' }));
    expect(toggle).toHaveAttribute('aria-expanded', wasExpanded);
    const details = screen.getByRole('complementary', { name: 'Structure details' });
    expect(within(details).getByRole('heading', { name: 'release' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Select content release/priority' }));
    expect(within(details).getByRole('region', { name: 'Current Draft value' })).toHaveTextContent(
      '0'
    );
    fireEvent.click(within(details).getByRole('button', { name: 'Close structure details' }));
    expect(screen.queryByRole('complementary', { name: 'Structure details' })).toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', wasExpanded);
  });
  it('keeps identically named fields in separate array entries distinct', () => {
    render(
      <WorkspaceCurrentDraft
        candidate={getProjectWorkspaceStarterCandidate('proj_1')}
        current={[{ title: 'Left' }, { title: 'Right' }]}
        enabled
      />
    );
    for (const [index, value] of ['Left', 'Right'].entries()) {
      fireEvent.click(screen.getByRole('button', { name: `Content [${index}]` }));
      fireEvent.click(screen.getByRole('button', { name: `Select content [${index}]/title` }));
      const panel = screen.getByRole('complementary', { name: 'Structure details' });
      expect(within(panel).getByRole('region', { name: 'Current Draft value' })).toHaveTextContent(
        value
      );
    }
  });
  it('marks local staging and unadopted candidates without mixing them with the bound tree', () => {
    mocks.schema.hasCandidate = true;
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const { rerender } = render(
      <WorkspaceCurrentDraft
        candidate={candidate}
        current={{ title: 'Draft title' }}
        revision={1}
        enabled
        stagedCount={2}
        schemaCandidateNotice={
          <section aria-label="Saved Schema candidate">
            Schema candidate r3 · Saved · not applied
          </section>
        }
      />
    );
    expect(screen.getByText(/2 ungrouped local changes/)).toBeVisible();
    expect(screen.getByRole('region', { name: 'Saved Schema candidate' })).toHaveTextContent(
      'r3 · Saved · not applied'
    );
    rerender(
      <WorkspaceCurrentDraft
        candidate={candidate}
        current={{ title: 'Updated title' }}
        revision={2}
        enabled
      />
    );
    expect(screen.getByText('Updated title')).toBeVisible();
    expect(screen.queryByText('Draft title')).not.toBeInTheDocument();
    expect(screen.queryByText(/ungrouped local changes/)).not.toBeInTheDocument();
  });
  it('distinguishes empty content, unavailable content and an unbound Schema', () => {
    mocks.schema.definition = undefined;
    const candidate = { ...getProjectWorkspaceStarterCandidate('proj_1'), schemaBindings: [] };
    const { rerender } = render(
      <WorkspaceCurrentDraft candidate={candidate} current={undefined} enabled={false} />
    );
    expect(screen.getByText(/Send a message or edit the Draft/)).toBeVisible();
    expect(screen.getByText('No Schema bound.')).toBeVisible();
    rerender(<WorkspaceCurrentDraft candidate={candidate} current={{}} enabled />);
    expect(screen.getByText('No content yet.')).toBeVisible();
    rerender(<WorkspaceCurrentDraft candidate={candidate} current={undefined} enabled loading />);
    expect(screen.getByText('Loading current Draft…')).toBeVisible();
  });
});

it('labels the inspected Schema version separately from Content and never substitutes candidate bindings', () => {
  const candidate = {
    ...getProjectWorkspaceStarterCandidate('proj_1'),
    revision: 5,
    schemaBindings: [{ schemaName: 'Other binding', version: 'v1', mode: 'pinned' as const }],
  };
  const currentSchema = {
    status: 'bound' as const,
    schemaHash: 'sha256:inspected',
    definition: { nodes: {} },
    bindings: [{ schemaName: 'Inspected Schema', version: 'v3', schemaHash: 'sha256:inspected' }],
  };
  const props = {
    candidate,
    current: {},
    revision: 2,
    enabled: true,
    subject: 'schema' as const,
    onSubjectChange: vi.fn(),
    authoring: { workspaceRevision: 5, currentSchema },
  };
  const rendered = render(<WorkspaceCurrentDraft {...props} />);
  expect(screen.getByText('Workspace r5')).toBeVisible();
  expect(screen.queryByText('Content r2')).toBeNull();
  expect(screen.getByRole('region', { name: 'Current Schema binding' })).toHaveTextContent(
    'Inspected SchemaVersion v3'
  );
  expect(screen.queryByText('Other binding')).toBeNull();
  rendered.rerender(
    <WorkspaceCurrentDraft
      {...props}
      authoring={{
        workspaceRevision: 5,
        currentSchema: { ...currentSchema, status: 'unknown', definition: null, bindings: [] },
      }}
    />
  );
  expect(screen.getByText('Current Schema unavailable.')).toBeVisible();
  expect(screen.queryByText('No Schema bound.')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Node product' })).toBeNull();
});
