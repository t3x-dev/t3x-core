// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SchemaDataEditor } from '@/components/schemas/SchemaDataEditor';
import type { SchemaEditorNavigation } from '@/components/schemas/useSchemaNavigationGuard';
import { schemaSourceKey } from '@/domain/schemas/schemaProvenance';
import { editSchemaRow, openSchemaRow, schemaRow } from '../../fixtures/schemaRows';

const sourcePreview = vi.hoisted(() => ({ refreshing: false }));

vi.mock('@/hooks/schemas/useStudioPreview', () => ({
  useStudioPreview: () => {
    const preview = {
      schema: {
        nodes: {
          person: {
            slots: { profile: { type: 'object', properties: { name: { type: 'string' } } } },
            requiredSlots: ['profile'],
            children: { address: { slots: { city: { type: 'string' } } } },
          },
        },
      },
      schemaHash: 'sha256:source',
      report: { valid: true },
      adoption: { allowed: true },
    };
    return {
      data: sourcePreview.refreshing ? undefined : preview,
      refreshingData: sourcePreview.refreshing ? preview : undefined,
      refresh: vi.fn(),
    };
  },
}));

const definition = {
  yschema: '0.1',
  name: 'checklist',
  strict: true,
  nodes: {
    checklist: {
      slots: { title: { type: 'string', maxLength: 100 } },
      requiredSlots: ['title'],
      children: { items: { repeated: true, slots: { done: { type: 'boolean', default: false } } } },
    },
  },
};
const callbacks = () => ({
  onPreview: vi.fn(),
  onSave: vi.fn().mockResolvedValue(undefined),
  onDirtyChange: vi.fn(),
  onDiscard: vi.fn(),
});

it('links both directions without editing the draft or replacing the active details', () => {
  const handlers = callbacks();
  const originalScroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  try {
    const { container } = render(
      <SchemaDataEditor
        workbenchFooter
        projectId="p"
        loading={false}
        initialDefinition={{
          nodes: {
            alpha: { slots: { profile: { type: 'object' } } },
            beta: { slots: { profile: { type: 'object' }, local: { type: 'string' } } },
          },
        }}
        revisionKey="linked-selection"
        initialSourceMappings={['alpha', 'beta'].map((name) => ({
          path: ['nodes', name, 'slots', 'profile'],
          from: ['nodes', 'person', 'slots', 'profile'],
          source: { candidateId: 'people', schemaHash: 'sha256:source' },
        }))}
        sources={[
          {
            id: 'people',
            projectId: 'p',
            studioId: 'main',
            createdAt: '',
            title: 'People',
            available: true,
            source: null,
            description: null,
            kind: 'schema',
            license: null,
            reason: null,
          },
        ]}
        {...handlers}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Modules · 1' }));
    openSchemaRow('alpha/profile');
    const source = screen.getByRole('button', { name: 'Select source object person/profile' });
    expect(source).toHaveAttribute('data-related', 'true');
    expect(
      screen.getByRole('button', { name: 'Select source node person', exact: true })
    ).not.toHaveAttribute('data-related');
    expect(source.closest('details')).toHaveAttribute('data-related', 'true');
    fireEvent.click(source);
    fireEvent.keyDown(screen.getByLabelText('Destination node'), { key: 'Escape' });
    expect(container.querySelectorAll('[data-schema-path][data-related="direct"]')).toHaveLength(2);
    expect(schemaRow('alpha/profile')).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse beta', exact: true }));
    expect(container.querySelector('[data-related="contains"]')).toHaveAttribute(
      'title',
      'Contains fields related to the selected source'
    );
    vi.mocked(HTMLElement.prototype.scrollIntoView).mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Locate', exact: true }));
    expect(schemaRow('beta/profile')).toBeVisible();
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledOnce();
    openSchemaRow('beta/local');
    expect(source).not.toHaveAttribute('data-related');
    expect(container.querySelectorAll('[data-schema-path][data-related]')).toHaveLength(0);
    expect(handlers.onPreview).not.toHaveBeenCalled();
    expect(handlers.onSave).not.toHaveBeenCalled();
    expect(handlers.onDirtyChange).not.toHaveBeenCalledWith(true);
  } finally {
    HTMLElement.prototype.scrollIntoView = originalScroll;
  }
});

describe('Schema data editor', () => {
  it('keeps the Studio source rows in place while rechecking access', () => {
    const handlers = callbacks();
    const editor = () => (
      <SchemaDataEditor
        workbenchFooter
        projectId="p"
        initialDefinition={definition}
        revisionKey="source-recheck"
        sources={[
          {
            id: 'people',
            projectId: 'p',
            studioId: 'main',
            createdAt: '',
            title: 'People',
            available: true,
            source: null,
            description: null,
            kind: 'schema',
            license: null,
            reason: null,
          },
        ]}
        {...handlers}
      />
    );
    const { rerender } = render(editor());
    fireEvent.click(screen.getByRole('button', { name: 'Modules · 1' }));
    const row = screen.getByRole('button', { name: 'Select source node person', exact: true });
    fireEvent.click(row);
    expect(screen.getByLabelText('Destination node')).toBeVisible();

    try {
      sourcePreview.refreshing = true;
      act(() => window.dispatchEvent(new Event('focus')));
      rerender(editor());
      expect(row).toBeVisible();
      expect(row).toBeDisabled();
      expect(row.closest('details')).toHaveAttribute('aria-busy', 'true');
      expect(screen.queryByLabelText('Destination node')).not.toBeInTheDocument();
      expect(screen.queryByText('Loading source…')).not.toBeInTheDocument();
    } finally {
      sourcePreview.refreshing = false;
    }
    rerender(editor());
    expect(row).toBeEnabled();
    expect(handlers.onPreview).not.toHaveBeenCalled();
  });

  it.each([
    ['node person', 'root', 'nodes.person.children.address.slots.city'],
    ['object person/profile', '["nodes","project"]', 'nodes.project.slots.profile.properties.name'],
  ])('copies a source %s from the visible source palette and preserves its origin', async (item, destination, path) => {
    const handlers = callbacks();
    render(
      <SchemaDataEditor
        projectId="p"
        initialDefinition={{ nodes: { project: { slots: {} } } }}
        revisionKey="source-copy"
        sources={[
          {
            id: 'people',
            projectId: 'p',
            studioId: 'main',
            createdAt: '',
            title: 'People',
            available: true,
            source: null,
            description: null,
            kind: 'schema',
            license: null,
            reason: null,
          },
        ]}
        {...handlers}
      />
    );
    expect(screen.getByRole('complementary', { name: 'Available Schema sources' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: `Select source ${item}` }));
    fireEvent.change(screen.getByLabelText('Destination node'), { target: { value: destination } });
    fireEvent.click(screen.getByRole('button', { name: 'Add here' }));
    expect(handlers.onPreview.mock.lastCall?.[0]).toHaveProperty(path, { type: 'string' });
    const mappings = handlers.onPreview.mock.lastCall?.[1];
    expect(mappings).toHaveLength(item.startsWith('node') ? 4 : 1);
    for (const mapping of mappings) {
      expect(mapping.source).toEqual({ candidateId: 'people', schemaHash: 'sha256:source' });
    }
    expect(screen.getByRole('button', { name: `Select source ${item}` })).toBeVisible();
    if (item.startsWith('object'))
      expect(screen.getByLabelText('Required project/profile')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(handlers.onSave).toHaveBeenCalledOnce());
    expect(handlers.onSave.mock.lastCall?.[2]).toEqual(handlers.onPreview.mock.lastCall?.[1]);
  });

  it('moves a required field in Fields and can undo without losing its constraints', () => {
    const handlers = callbacks();
    render(<SchemaDataEditor initialDefinition={definition} revisionKey="move" {...handlers} />);
    fireEvent.focus(screen.getByLabelText('Name checklist/title'));
    fireEvent.click(screen.getByRole('button', { name: 'Move to…' }));
    fireEvent.change(screen.getByLabelText('Destination node'), {
      target: { value: '["nodes","checklist","children","items"]' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Move here' }));
    expect(screen.getByLabelText('Required checklist/items/title')).toBeChecked();
    expect(handlers.onPreview.mock.lastCall?.[0]).toHaveProperty(
      'nodes.checklist.children.items.slots.title',
      { type: 'string', maxLength: 100 }
    );
    expect(screen.queryByLabelText('Name checklist/title')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByLabelText('Name checklist/title')).toBeVisible();
    expect(screen.getByLabelText('Required checklist/title')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(handlers.onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('clears unsaved changes when a field is restored, regardless of object key order', () => {
    const handlers = callbacks();
    render(<SchemaDataEditor initialDefinition={definition} revisionKey="restore" {...handlers} />);
    fireEvent.change(screen.getByLabelText('Type checklist/title'), { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Type checklist/title'), {
      target: { value: 'string' },
    });
    expect(handlers.onPreview.mock.lastCall?.[0]).toEqual(definition);
    expect(handlers.onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  });

  it('clears unsaved changes after a rename is reversed, including its local mapping', () => {
    const handlers = callbacks();
    render(<SchemaDataEditor initialDefinition={definition} revisionKey="rename" {...handlers} />);
    fireEvent.change(screen.getByLabelText('Name checklist/title'), {
      target: { value: 'heading' },
    });
    fireEvent.blur(screen.getByLabelText('Name checklist/title'));
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Name checklist/heading'), {
      target: { value: 'title' },
    });
    fireEvent.blur(screen.getByLabelText('Name checklist/heading'));
    expect(handlers.onPreview.mock.lastCall?.[0]).toEqual(definition);
    expect(handlers.onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  });

  it('clears unsaved changes after adding and deleting a field', async () => {
    const handlers = callbacks();
    render(
      <SchemaDataEditor initialDefinition={definition} revisionKey="add-delete" {...handlers} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add to checklist', exact: true }));
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Actions for checklist/new_field' }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete field', exact: true }));
    expect(handlers.onPreview.mock.lastCall?.[0]).toEqual(definition);
    expect(handlers.onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  });

  it('keeps a changed source origin dirty even when the imported definition is identical', async () => {
    const handlers = callbacks();
    const original = {
      nodes: {
        person: {
          slots: { profile: { type: 'object', properties: { name: { type: 'string' } } } },
          requiredSlots: ['profile'],
          children: { address: { slots: { city: { type: 'string' } } } },
        },
      },
    };
    render(
      <SchemaDataEditor
        projectId="p"
        initialDefinition={original}
        revisionKey="origin-change"
        sources={[
          {
            id: 'people',
            projectId: 'p',
            studioId: 'main',
            createdAt: '',
            title: 'People',
            available: true,
            source: null,
            description: null,
            kind: 'schema',
            license: null,
            reason: null,
          },
        ]}
        {...handlers}
      />
    );
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Actions for person', exact: true }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete section', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Select source node person', exact: true }));
    fireEvent.change(screen.getByLabelText('Destination node'), { target: { value: 'root' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add here' }));
    expect(handlers.onPreview.mock.lastCall?.[0]).toEqual(original);
    expect(handlers.onPreview.mock.lastCall?.[1]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: { candidateId: 'people', schemaHash: 'sha256:source' } }),
      ])
    );
    expect(handlers.onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });

  it('compares later edits with the successful save rather than the original input', async () => {
    const handlers = callbacks();
    render(
      <SchemaDataEditor initialDefinition={definition} revisionKey="save-baseline" {...handlers} />
    );
    fireEvent.change(screen.getByLabelText('Type checklist/title'), {
      target: { value: 'number' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled());
    fireEvent.change(screen.getByLabelText('Type checklist/title'), {
      target: { value: 'string' },
    });
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByLabelText('Type checklist/title')).toHaveValue('number');
    expect(handlers.onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  });

  it('preserves input and the previous saved baseline after a failed save', async () => {
    const handlers = callbacks();
    handlers.onSave.mockRejectedValueOnce(new Error('Save failed'));
    render(
      <SchemaDataEditor initialDefinition={definition} revisionKey="save-failure" {...handlers} />
    );
    fireEvent.change(screen.getByLabelText('Type checklist/title'), {
      target: { value: 'number' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(
      await screen.findByRole('complementary', { name: 'Your changes are not saved yet' })
    ).toHaveTextContent('Save failed');
    expect(screen.getByLabelText('Type checklist/title')).toHaveValue('number');
    expect(handlers.onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Type checklist/title'), {
      target: { value: 'string' },
    });
    expect(handlers.onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  });

  it('keeps an unsaved blank Schema dirty after undoing its first edit', async () => {
    const handlers = callbacks();
    render(
      <SchemaDataEditor
        initialDefinition={{ yschema: '0.1', name: 'Blank', nodes: {} }}
        initiallyDirty
        revisionKey="unsaved-blank"
        {...handlers}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'Top-level node' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
    expect(handlers.onDirtyChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(handlers.onDirtyChange).toHaveBeenLastCalledWith(false));
  });

  it('keeps node operations in the row menu and excludes invalid move destinations', () => {
    render(<SchemaDataEditor initialDefinition={definition} revisionKey="menu" {...callbacks()} />);
    expect(screen.queryByRole('menuitem', { name: 'Add field' })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for checklist' }), {
      key: 'Enter',
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add field', exact: true }));
    expect(screen.getByLabelText('Name checklist/new_field')).toBeVisible();
    fireEvent.focus(screen.getByLabelText('Name checklist'));
    fireEvent.click(screen.getByRole('button', { name: 'Move to…' }));
    expect(screen.queryByRole('option', { name: 'checklist' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'checklist/items' })).not.toBeInTheDocument();
  });

  it('shows a failed preview and retry instead of an endless loading placeholder', () => {
    const onRetry = vi.fn();
    render(
      <SchemaDataEditor
        revisionKey="failed"
        loading={false}
        previewError="Source unavailable"
        onRetry={onRetry}
        {...callbacks()}
      />
    );
    expect(
      screen.getByRole('complementary', { name: 'The schema did not load. Your work is safe.' })
    ).toHaveTextContent('Source unavailable');
    expect(screen.queryByText('Loading Schema definition…')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
  it('takes a relation along to a new name, and says why a section in use cannot be deleted', async () => {
    const handlers = callbacks();
    render(
      <SchemaDataEditor
        initialDefinition={{
          ...definition,
          relationTypes: { includes: { from: 'checklist', to: 'checklist/items' } },
        }}
        revisionKey="1"
        {...handlers}
      />
    );
    fireEvent.change(screen.getByLabelText('Name checklist'), { target: { value: 'tasks' } });
    fireEvent.blur(screen.getByLabelText('Name checklist'));
    expect(screen.getByLabelText('Name tasks')).toHaveValue('tasks');
    expect(handlers.onPreview.mock.lastCall?.[0]).toMatchObject({
      relationTypes: { includes: { from: 'tasks', to: 'tasks/items' } },
    });
    handlers.onPreview.mockClear();
    fireEvent.pointerDown(screen.getByLabelText('Actions for tasks/items'), { button: 0 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete section' }));
    expect(
      screen.getByRole('complementary', { name: 'That change was not made' })
    ).toHaveTextContent('The relation includes uses this section.');
    expect(handlers.onPreview).not.toHaveBeenCalled();
  });
  it('edits nested fields and required status, renames, saves and restores the saved definition', async () => {
    const handlers = callbacks();
    const view = render(
      <SchemaDataEditor initialDefinition={definition} revisionKey="1" {...handlers} />
    );
    fireEvent.change(screen.getByLabelText('Name checklist/title'), {
      target: { value: 'heading' },
    });
    fireEvent.blur(screen.getByLabelText('Name checklist/title'));
    expect(screen.getByLabelText('Required checklist/heading')).toBeChecked();
    fireEvent.change(screen.getByLabelText('Type checklist/items/done'), {
      target: { value: 'string' },
    });
    fireEvent.click(screen.getByLabelText('Required checklist/items/done'));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(handlers.onSave).toHaveBeenCalledTimes(1));
    const saved = handlers.onSave.mock.calls[0]![0];
    expect(saved.nodes.checklist.requiredSlots).toEqual(['heading']);
    expect(saved.nodes.checklist.children.items.requiredSlots).toEqual(['done']);
    expect(saved.nodes.checklist.children.items.slots.done).toEqual({
      type: 'string',
      default: false,
    });
    view.unmount();
    render(<SchemaDataEditor initialDefinition={saved} revisionKey="2" {...callbacks()} />);
    expect(screen.getByLabelText('Type checklist/items/done')).toHaveValue('string');
    expect(screen.getByLabelText('Name checklist/heading')).toHaveValue('heading');
  });
  it('preserves local input through preview refresh and rejects saving over an external revision', async () => {
    const handlers = callbacks();
    const view = render(
      <SchemaDataEditor initialDefinition={definition} revisionKey="1" {...handlers} />
    );
    fireEvent.change(screen.getByLabelText('Type checklist/title'), {
      target: { value: 'number' },
    });
    view.rerender(<SchemaDataEditor initialDefinition={undefined} revisionKey="1" {...handlers} />);
    expect(screen.getByLabelText('Type checklist/title')).toHaveValue('number');
    view.rerender(
      <SchemaDataEditor initialDefinition={definition} revisionKey="2" {...handlers} />
    );
    expect(screen.getByLabelText('Type checklist/title')).toHaveValue('number');
    expect(
      screen.getByRole('complementary', { name: 'Schema changed elsewhere' })
    ).toHaveTextContent('changed elsewhere');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(handlers.onSave).not.toHaveBeenCalled();
  });
  it('uses shared attribute controls and blocks invalid JSON without losing it', async () => {
    const handlers = callbacks();
    render(<SchemaDataEditor initialDefinition={definition} revisionKey="1" {...handlers} />);
    fireEvent.focus(screen.getByLabelText('Name checklist/title'));
    fireEvent.change(screen.getByLabelText('Add a setting'), { target: { value: 'default' } });
    fireEvent.change(screen.getByLabelText('Default value for slot checklist/title'), {
      target: { value: '{' },
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled());
    fireEvent.change(screen.getByLabelText('Type checklist/items/done'), {
      target: { value: 'string' },
    });
    expect(screen.getByLabelText('Default value for slot checklist/title')).toHaveValue('{');
    fireEvent.change(screen.getByLabelText('Default value for slot checklist/title'), {
      target: { value: '"Untitled"' },
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
  });
});

it('shows exact node sources without selecting or changing the node and marks subsequent local edits', async () => {
  const handlers = callbacks();
  const pin = {
    projectId: 'source-project',
    canonicalName: '@team/checklist',
    version: '1.2.0',
    artifactVersionId: 'checklist-v1',
    hash: `sha256:${'a'.repeat(64)}`,
  };
  render(
    <SchemaDataEditor
      initialDefinition={definition}
      revisionKey="source-test"
      {...handlers}
      provenance={{
        schema: definition,
        sources: [pin],
        origins: {
          checklist: { kind: 'module', artifact: pin.canonicalName, version: pin.version },
        },
      }}
      sourceIdentities={{ [schemaSourceKey(pin)]: { name: 'Checklist', projectId: pin.projectId } }}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Origin for checklist: Checklist @ 1.2.0' }));
  const link = await screen.findByRole('link', { name: 'View source version' });
  const query = new URL(link.getAttribute('href')!, 'https://example.test').searchParams;
  expect(query.get('catalogHash')).toBe(pin.hash);
  expect(query.get('catalogVersion')).toBe(pin.version);
  expect(query.get('sourceProjectId')).toBe(pin.projectId);
  expect(link).toHaveAttribute('target', '_blank');
  expect(screen.getByText('Original commit unavailable.')).not.toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Technical details' }));
  expect(screen.getByText(pin.hash)).toBeVisible();
  expect(screen.getByText('Original commit unavailable.')).toBeVisible();
  expect(handlers.onPreview).not.toHaveBeenCalled();
  expect(handlers.onSave).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  fireEvent.click(screen.getByLabelText('Required checklist'));
  expect(
    screen.getByRole('button', {
      name: 'Origin for checklist: Checklist @ 1.2.0 + workspace edits',
    })
  ).toBeVisible();
});

it('opens the verified original project and Commit without replacing it with the current Release', async () => {
  const commitDigest = `sha256:${'c'.repeat(64)}`;
  const pin = {
    projectId: null,
    canonicalName: 'team/released',
    version: '2.0.0',
    artifactVersionId: 'released-2',
    hash: `sha256:${'d'.repeat(64)}`,
  };
  render(
    <SchemaDataEditor
      initialDefinition={definition}
      revisionKey="committed"
      {...callbacks()}
      wholeSchemaSource={pin}
      provenance={{
        schema: definition,
        sources: [pin],
        origins: {},
        nodeProvenance: {
          version: 1,
          byPath: {
            checklist: [
              {
                source: pin,
                commitRef: {
                  projectId: 'original/project',
                  commitDigest,
                  schemaHash: `sha256:${'e'.repeat(64)}`,
                  sourcePath: 'original/checklist',
                },
              },
            ],
          },
        },
      }}
    />
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Origin for checklist: team/released @ 2.0.0' })
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Technical details' }));
  const link = await screen.findByRole('link', { name: 'View source commit' });
  const url = new URL(link.getAttribute('href')!, 'https://example.test');
  expect(url.pathname).toBe('/project/original%2Fproject/history');
  expect(url.searchParams.get('commit')).toBe(commitDigest);
  expect(link).toHaveAttribute('target', '_blank');
  expect(screen.getByText('original/checklist')).toBeVisible();
  expect(screen.getByRole('link', { name: 'View source version' })).toBeVisible();
  expect(screen.queryByText('Original commit unavailable.')).not.toBeInTheDocument();
});

it('adds fields through the shared Add menu with an explicit parent and opens contextual properties', async () => {
  const handlers = callbacks();
  render(
    <SchemaDataEditor
      initialDefinition={definition}
      revisionKey="r1"
      loading={false}
      {...handlers}
    />
  );
  expect(screen.getByRole('complementary', { name: 'Schema properties' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Field…' }));
  const parent = screen.getByLabelText('Parent node');
  expect(screen.getByRole('button', { name: 'Add field', exact: true })).toBeDisabled();
  fireEvent.change(parent, { target: { value: '["nodes","checklist"]' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add field', exact: true }));
  await waitFor(() =>
    expect(handlers.onPreview).toHaveBeenLastCalledWith(
      expect.objectContaining({
        nodes: expect.objectContaining({
          checklist: expect.objectContaining({
            slots: expect.objectContaining({ new_field: { type: 'string' } }),
          }),
        }),
      }),
      expect.any(Array)
    )
  );
  expect(screen.getByRole('complementary', { name: 'Schema properties' })).toBeVisible();
});

describe('Schema editor lifecycle states', () => {
  it('shows focused Studio entry actions while preserving separate loading, error and empty-definition states', async () => {
    const handlers = callbacks();
    const create = vi.fn();
    const props = {
      ...handlers,
      revisionKey: 'studio-empty',
      projectId: 'p',
      workbenchFooter: true,
      loading: false,
      onCreateBlank: create,
      browseHref: '/explore?type=schemas&studioTarget=p&workspace=saved',
      sourceManagement: <button type="button">Manage sources</button>,
    };
    const { rerender } = render(<SchemaDataEditor {...props} loading />);
    expect(screen.getByText('Loading Schema definition…')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Create schema' })).not.toBeInTheDocument();
    rerender(<SchemaDataEditor {...props} previewError="Snapshot unavailable" />);
    expect(
      screen.getByRole('complementary', { name: 'The schema did not load. Your work is safe.' })
    ).toHaveTextContent('Snapshot unavailable');
    expect(screen.queryByRole('button', { name: 'Create schema' })).not.toBeInTheDocument();
    rerender(<SchemaDataEditor {...props} />);
    expect(
      screen.queryByRole('textbox', { name: 'Find a section or field' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('complementary', { name: 'Available Schema sources' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('complementary', { name: 'Schema properties' })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create schema' }));
    expect(screen.getByRole('link', { name: 'Import schema' })).toHaveAttribute(
      'href',
      props.browseHref
    );
    expect(screen.queryByRole('link', { name: 'Browse schemas' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Manage sources' })).not.toBeInTheDocument();
    expect(create).toHaveBeenCalledOnce();
    expect(handlers.onSave).not.toHaveBeenCalled();
    rerender(
      <SchemaDataEditor
        {...props}
        initialDefinition={{ yschema: '0.1', name: 'Blank', nodes: {} }}
      />
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Add section', exact: true })).toBeEnabled()
    );
    expect(screen.queryByRole('button', { name: 'Create schema' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move to…' })).not.toBeInTheDocument();
    expect(screen.getByText('No nodes yet')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Add node', exact: true }));
    expect(handlers.onPreview).toHaveBeenLastCalledWith(
      expect.objectContaining({ nodes: { new_node: expect.any(Object) } }),
      []
    );
  });
  it('keeps the same tree and toolbar for loading, failure, unbound and empty definitions', async () => {
    const handlers = callbacks();
    const create = vi.fn();
    const retry = vi.fn();
    const props = {
      ...handlers,
      revisionKey: 'empty',
      sources: [],
      sourceManagement: <button type="button">Manage sources</button>,
      onCreateBlank: create,
      onRetry: retry,
    };
    const { rerender } = render(<SchemaDataEditor {...props} loading />);
    const shell = screen.getByRole('region', { name: 'Schema data editor' });
    expect(screen.getByText('Loading Schema definition…')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Add', exact: true })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Create schema' })).not.toBeInTheDocument();
    rerender(<SchemaDataEditor {...props} loading={false} previewError="Snapshot missing" />);
    expect(screen.getByRole('region', { name: 'Schema data editor' })).toBe(shell);
    expect(
      screen.getByRole('complementary', { name: 'The schema did not load. Your work is safe.' })
    ).toHaveTextContent('Snapshot missing');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Create schema' })).not.toBeInTheDocument();
    rerender(<SchemaDataEditor {...props} loading={false} />);
    expect(screen.getByRole('region', { name: 'Schema data editor' })).toBe(shell);
    fireEvent.click(screen.getByRole('button', { name: 'Create schema' }));
    expect(create).toHaveBeenCalledOnce();
    expect(handlers.onSave).not.toHaveBeenCalled();
    rerender(
      <SchemaDataEditor
        {...props}
        loading={false}
        initiallyDirty
        initialDefinition={{ yschema: '0.1', name: 'Blank', nodes: {} }}
      />
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Add', exact: true })).toBeEnabled()
    );
    expect(screen.getByRole('region', { name: 'Schema data editor' })).toBe(shell);
    expect(
      screen.getByText('No nodes yet. Add a node or drag one from Schema sources.')
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(handlers.onSave).toHaveBeenCalledWith(
        { yschema: '0.1', name: 'Blank', nodes: {} },
        expect.any(String),
        []
      )
    );
  });
});

it('keeps an edited Schema after deleting its last node', async () => {
  const handlers = callbacks();
  render(
    <SchemaDataEditor
      {...handlers}
      loading={false}
      revisionKey="delete-last"
      initialDefinition={{ yschema: '0.1', name: 'Local', nodes: { note: { slots: {} } } }}
    />
  );
  fireEvent.pointerDown(await screen.findByRole('button', { name: 'Actions for note' }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete section', exact: true }));
  expect(
    screen.getByText('No nodes yet. Add a node or drag one from Schema sources.')
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Create schema' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add', exact: true })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() =>
    expect(handlers.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ nodes: {} }),
      expect.any(String),
      []
    )
  );
});

it('keeps the parent picker focused after the Add menu closes and cancels without editing', async () => {
  const handlers = callbacks();
  render(
    <SchemaDataEditor
      initialDefinition={definition}
      revisionKey="picker"
      loading={false}
      {...handlers}
    />
  );
  const add = screen.getByRole('button', { name: 'Add', exact: true });
  fireEvent.click(add);
  fireEvent.click(screen.getByRole('button', { name: 'Field…' }));
  await waitFor(() => expect(screen.getByLabelText('Parent node')).toHaveFocus());
  expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
  await waitFor(() => expect(add).toHaveFocus());
  expect(screen.queryByLabelText('Parent node')).not.toBeInTheDocument();
  expect(handlers.onPreview).not.toHaveBeenCalled();
});

it('edits the field in its own row without saving or losing sibling settings', () => {
  const handlers = callbacks();
  render(
    <SchemaDataEditor
      workbenchFooter
      initialDefinition={definition}
      revisionKey="cards"
      loading={false}
      {...handlers}
    />
  );
  fireEvent.click(schemaRow('checklist/title'));
  expect(schemaRow('checklist/title')).toHaveTextContent('Maximum length');
  // The page is in Edit already, so the field needs no second Edit.
  expect(screen.getByLabelText('Name checklist/title')).toHaveValue('title');
  fireEvent.change(screen.getByLabelText('Type checklist/title'), {
    target: { value: 'number' },
  });
  fireEvent.click(screen.getByLabelText('Required checklist/title'));
  const next = handlers.onPreview.mock.lastCall?.[0];
  expect(next.nodes.checklist.slots.title).toEqual({ type: 'number', maxLength: 100 });
  expect(next.nodes.checklist.requiredSlots ?? []).not.toContain('title');
  expect(next.nodes.checklist.children).toEqual(definition.nodes.checklist.children);
  expect(handlers.onSave).not.toHaveBeenCalled();
});

it('adds root nodes and contextual children, and keeps invalid input from being lost on add', () => {
  const handlers = callbacks();
  render(
    <SchemaDataEditor
      workbenchFooter
      initialDefinition={definition}
      revisionKey="add-cards"
      loading={false}
      {...handlers}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add section' }));
  expect(screen.getByLabelText('Name new_node')).toBeVisible();
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Actions for new_node' }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Add section inside' }));
  expect(screen.getByLabelText('Name new_node/new_node')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Add to new_node/new_node' }));
  expect(screen.getByLabelText('Name new_node/new_node/new_field')).toBeVisible();
  editSchemaRow('new_node');
  fireEvent.change(screen.getByLabelText('Name new_node'), { target: { value: 'Bad Name' } });
  expect(screen.getByRole('button', { name: 'Add section' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Add to new_node/new_node' })).toBeDisabled();
  expect(handlers.onSave).not.toHaveBeenCalled();
});

it('shows the rules of a field first, and a place to try a value below them', () => {
  const handlers = callbacks();
  const navigationRef = createRef<SchemaEditorNavigation>();
  render(
    <SchemaDataEditor
      workbenchFooter
      initialDefinition={definition}
      revisionKey="guided-selection"
      loading={false}
      navigationRef={navigationRef}
      {...handlers}
    />
  );
  expect(screen.getByRole('textbox', { name: 'Find a section or field' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add section' })).toBeVisible();
  // Before a person opens a place, the card has the rules of the whole schema.
  const card = () => within(screen.getByRole('complementary', { name: 'Rules' }));
  expect(card().getByRole('heading', { name: 'Whole schema' })).toBeVisible();
  expect(card().queryByRole('button')).not.toBeInTheDocument();
  openSchemaRow('checklist/title');
  expect(card().getByRole('heading', { name: 'title' })).toBeVisible();
  expect(card().getByLabelText('Type checklist/title')).toHaveValue('string');
  fireEvent.change(card().getByLabelText('Try a value'), { target: { value: 'Pack' } });
  expect(card().getByText('Fits')).toBeVisible();
  // A broken rule has no way around it: the value or the rule has to change.
  fireEvent.change(card().getByLabelText('Try a value'), { target: { value: 'x'.repeat(101) } });
  expect(card().getByText('Does not fit')).toBeVisible();
  // Another field starts empty.
  openSchemaRow('checklist');
  openSchemaRow('checklist/title');
  expect(card().getByLabelText('Try a value')).toHaveValue('');
  expect(handlers.onPreview).not.toHaveBeenCalled();
  expect(handlers.onSave).not.toHaveBeenCalled();
});

it('locates an invalid field without discarding its input', () => {
  const navigationRef = { current: null } as import('react').RefObject<
    import('@/components/schemas/useSchemaNavigationGuard').SchemaEditorNavigation | null
  >;
  render(
    <SchemaDataEditor
      initialDefinition={{ nodes: { item: { slots: { title: { type: 'string' } } } } }}
      revisionKey="locate"
      navigationRef={navigationRef}
      onSave={async () => undefined}
      onDirtyChange={() => {}}
      onDiscard={() => {}}
    />
  );
  const input = screen.getByLabelText('Name item/title');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: '1title' } });
  navigationRef.current?.focusError?.();
  expect(input).toHaveFocus();
  expect(input).toHaveValue('1title');
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription(
    'Start with a letter, then use letters, numbers, _ or -.'
  );
});

it('shows the inputs of the one field that is open', () => {
  const handlers = callbacks();
  render(
    <SchemaDataEditor
      workbenchFooter
      initialDefinition={{
        nodes: {
          trip: {
            slots: {
              budget: { type: 'integer', description: 'In dollars.', examples: [4200, 5000] },
              deposit: { type: 'integer', examples: [4200] },
            },
          },
        },
      }}
      revisionKey="read-first"
      loading={false}
      {...handlers}
    />
  );
  openSchemaRow('trip/budget');
  expect(screen.getByLabelText('Examples for slot trip/budget')).toHaveValue('4200\n5000');
  expect(screen.getByLabelText('Type trip/budget')).toBeVisible();
  openSchemaRow('trip/deposit');
  expect(screen.getByLabelText('Type trip/deposit')).toBeVisible();
  expect(screen.queryByLabelText('Type trip/budget')).not.toBeInTheDocument();
  expect(handlers.onPreview).not.toHaveBeenCalled();
});
