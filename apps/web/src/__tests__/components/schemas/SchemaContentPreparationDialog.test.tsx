// @vitest-environment jsdom
import '@testing-library/jest-dom';
import type { SchemaPreparationPreview } from '@t3x-dev/api-client';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { SchemaContentPreparationDialog } from '@/components/schemas/SchemaContentPreparationDialog';
import {
  newPreparationChange,
  type PreparationChange,
  PreparationValueTree,
  preparationCommands,
} from '@/components/schemas/SchemaPreparationFields';
import { requiredContentChange } from '@/components/schemas/schemaPreparationSuggestions';

const mocks = vi.hoisted(() => ({
  preview: vi.fn(),
  apply: vi.fn(),
  prepared: vi.fn(),
  close: vi.fn(),
}));
vi.mock('@/infrastructure/schemaStudio', () => ({
  previewSchemaContentPreparation: mocks.preview,
  applySchemaContentPreparation: mocks.apply,
}));
const hash = `sha256:${'a'.repeat(64)}`;
const target = { kind: 'pending' as const, pendingId: hash };
const command = [{ kind: 'move', from: 'candidate/requirements', to: 'candidate/features' }];
const preview = (ready = false) => ({
  previewHash: hash,
  workspaceRevision: 3,
  schemaHash: hash,
  compositionRevision: 2,
  refHead: null,
  rootKey: 'candidate',
  schema: { nodes: {} },
  before: { candidate: { requirements: { title: 'Edited content' } } },
  after: { candidate: { features: { title: 'Edited content' } } },
  operations: [{ assert: { path: 'candidate' } }],
  impact: {
    items: [{ kind: 'needs_mapping', path: 'nodes.requirements', affectedPaths: ['requirements'] }],
  },
  valid: true,
  ready,
  canPrepare: ready,
  issues: ready
    ? []
    : [{ code: 'MAPPING_REQUIRED', path: 'nodes.requirements', message: 'Map existing content' }],
});
const props = {
  projectId: 'p',
  workspaceId: 'w',
  revision: 3,
  target,
  open: true,
  onOpenChange: mocks.close,
  onPrepared: mocks.prepared,
};
async function addMove() {
  fireEvent.click(screen.getByText('Advanced content edits'));
  await waitFor(() => expect(screen.getByRole('button', { name: '+ Add change' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '+ Add change' }));
  fireEvent.change(screen.getByLabelText('Action for change 1'), { target: { value: 'move' } });
  fireEvent.change(screen.getByLabelText('Content path for change 1'), {
    target: { value: command[0].from },
  });
  fireEvent.change(screen.getByLabelText('Destination for change 1'), {
    target: { value: command[0].to },
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.preview.mockImplementation(async (_p, _w, input) => preview(input.commands.length > 0));
  mocks.apply.mockResolvedValue({ outcome: 'prepared' });
});
it('does not allow Schema adoption against a different inspected branch head', async () => {
  mocks.preview.mockResolvedValue({ ...preview(true), refHead: hash });
  render(
    <SchemaContentPreparationDialog
      {...props}
      inspectedDraft={{ compositionRevision: 2, refHead: null }}
    />
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('The Draft or branch changed');
  expect(screen.getByRole('button', { name: 'Save prepared Draft' })).toBeDisabled();
  expect(mocks.apply).not.toHaveBeenCalled();
});
it('previews explicit mappings and invalidates approval as soon as the input changes', async () => {
  render(<SchemaContentPreparationDialog {...props} />);
  await addMove();
  expect(screen.getByRole('button', { name: 'Save prepared Draft' })).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: /My changes explicitly handle/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save prepared Draft' })).toBeEnabled()
  );
  expect(mocks.preview).toHaveBeenLastCalledWith('p', 'w', {
    target,
    ifRevision: 3,
    commands: command,
    confirmedChanges: ['nodes.requirements'],
  });
  fireEvent.click(screen.getByRole('button', { name: 'Remove change 1' }));
  expect(screen.getByRole('button', { name: 'Save prepared Draft' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.close).toHaveBeenCalledWith(false);
});
it('retries a lost response with the same request identity and saves through the atomic endpoint only', async () => {
  render(<SchemaContentPreparationDialog {...props} />);
  await addMove();
  fireEvent.click(screen.getByRole('checkbox', { name: /My changes explicitly handle/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save prepared Draft' })).toBeEnabled()
  );
  mocks.apply.mockRejectedValueOnce(new Error('Connection lost'));
  fireEvent.click(screen.getByRole('button', { name: 'Save prepared Draft' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Connection lost'));
  fireEvent.click(screen.getByRole('button', { name: 'Save prepared Draft' }));
  await waitFor(() => expect(mocks.prepared).toHaveBeenCalledTimes(1));
  expect(mocks.apply.mock.calls[0]).toEqual(mocks.apply.mock.calls[1]);
  expect(mocks.apply.mock.calls[0]).toMatchObject([
    'p',
    'w',
    {
      target,
      commands: command,
      confirmedChanges: ['nodes.requirements'],
      ifRevision: 3,
      previewHash: hash,
    },
  ]);
});
it('retries only the refresh after the prepared Draft was saved', async () => {
  mocks.preview.mockResolvedValue(preview(true));
  mocks.prepared
    .mockRejectedValueOnce(new Error('Refresh unavailable'))
    .mockResolvedValueOnce(undefined);
  render(<SchemaContentPreparationDialog {...props} />);
  const save = screen.getByRole('button', { name: 'Save prepared Draft' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  expect(
    await screen.findByText('Draft saved. Refresh to see the updated Draft.')
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh Draft' }));
  await waitFor(() => expect(mocks.close).toHaveBeenCalledWith(false));
  expect(mocks.apply).toHaveBeenCalledTimes(1);
});
it('discards delayed responses from another Workspace revision and invalidates approval on focus', async () => {
  let finishOld!: (value: unknown) => void;
  mocks.preview.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishOld = resolve;
      })
  );
  mocks.preview.mockResolvedValueOnce({ ...preview(), workspaceRevision: 4 });
  const { rerender } = render(<SchemaContentPreparationDialog {...props} />);
  rerender(<SchemaContentPreparationDialog {...props} revision={4} />);
  await waitFor(() => expect(screen.getByRole('button', { name: '+ Add change' })).toBeEnabled());
  await act(async () => finishOld({ ...preview(), before: { wrong: 'old' } }));
  expect(screen.queryByText(/wrong/)).not.toBeInTheDocument();
  act(() => window.dispatchEvent(new Event('focus')));
  expect(screen.getByRole('button', { name: 'Save prepared Draft' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('Preview the migration again');
});

it('uses the initial checked preview for unchanged content without a second confirmation', async () => {
  const data = preview(true);
  data.after = data.before as typeof data.after;
  data.schema = {
    nodes: { product: { slots: { title: { type: 'string', gapQuestion: 'What title?' } } } },
  } as typeof data.schema;
  mocks.preview.mockResolvedValue(data);
  render(<SchemaContentPreparationDialog {...props} />);
  await screen.findByText(/Content is unchanged/);
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(document.querySelector('pre')).toBeNull();
  expect(screen.queryByText(/JSON/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save prepared Draft' })).toBeEnabled();
  fireEvent.click(screen.getByText('Browse complete content · before and after'));
  expect(screen.getByRole('region', { name: 'Current Draft' })).toHaveTextContent('Edited content');
  expect(screen.getByRole('region', { name: 'Prepared Draft' })).toHaveTextContent(
    'Edited content'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save prepared Draft' })).toBeEnabled()
  );
  expect(mocks.preview).toHaveBeenLastCalledWith('p', 'w', {
    target,
    ifRevision: 3,
    commands: [],
    confirmedChanges: [],
  });
});

it('uses typed inputs for object values and preserves numbers, booleans, empty text and explicit empty values', async () => {
  render(<SchemaContentPreparationDialog {...props} />);
  await waitFor(() => expect(screen.getByRole('button', { name: '+ Add change' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '+ Add change' }));
  fireEvent.change(screen.getByLabelText('Content path for change 1'), {
    target: { value: 'candidate/product' },
  });
  fireEvent.change(screen.getByLabelText('Type of Value for change 1'), {
    target: { value: 'object' },
  });
  const types = ['number', 'boolean', 'text', 'null'];
  for (let index = 0; index < types.length; index++) {
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    fireEvent.change(screen.getByLabelText(`Field name ${index + 1} of Value for change 1`), {
      target: { value: ['count', 'enabled', 'title', 'note'][index] },
    });
    fireEvent.change(screen.getByLabelText(`Type of Value for change 1, item ${index + 1}`), {
      target: { value: types[index] },
    });
  }
  fireEvent.change(screen.getByLabelText('Value for change 1, item 1'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  await waitFor(() =>
    expect(mocks.preview).toHaveBeenLastCalledWith(
      'p',
      'w',
      expect.objectContaining({
        commands: [
          {
            kind: 'set',
            path: 'candidate/product',
            value: { count: 0, enabled: false, title: '', note: null },
          },
        ],
      })
    )
  );
});

it('validates incomplete form values locally with a human-readable error', async () => {
  render(<SchemaContentPreparationDialog {...props} />);
  await waitFor(() => expect(screen.getByRole('button', { name: '+ Add change' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '+ Add change' }));
  fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Change 1: choose a content path.');
  expect(mocks.preview).toHaveBeenCalledTimes(1);
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('discards a delayed preview when a form field changes and requires a fresh confirmation', async () => {
  render(<SchemaContentPreparationDialog {...props} />);
  await addMove();
  let finish!: (value: unknown) => void;
  mocks.preview.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  act(() => window.dispatchEvent(new Event('focus')));
  fireEvent.change(screen.getByLabelText('Destination for change 1'), {
    target: { value: 'candidate/other' },
  });
  await act(async () => finish(preview(true)));
  expect(screen.getByRole('button', { name: 'Save prepared Draft' })).toBeDisabled();
  expect(screen.getByText(/results below belong to the previous preview/)).toBeInTheDocument();
});

it.each([
  'move',
  'rename_node',
  'remove',
  'set',
  'append',
] as const)('compiles %s through the existing migration contract', (kind) => {
  const change: PreparationChange = {
    ...newPreparationChange(),
    kind,
    path: 'candidate/product',
    destination: kind === 'rename_node' ? 'overview' : 'candidate/overview',
  };
  expect(preparationCommands([change])).toEqual([
    kind === 'move'
      ? { kind, from: change.path, to: change.destination }
      : kind === 'rename_node'
        ? { kind, path: change.path, toKey: 'overview' }
        : kind === 'remove'
          ? { kind, path: change.path }
          : { kind, path: change.path, value: '' },
  ]);
});

it('preserves nested list values and rejects duplicate object fields or blank numbers', () => {
  const change = { ...newPreparationChange(), path: 'candidate/items' };
  change.value = {
    type: 'array',
    text: '',
    children: [
      { id: 'one', name: '', value: { type: 'number', text: '0', children: [] } },
      { id: 'two', name: '', value: { type: 'array', text: '', children: [] } },
    ],
  };
  expect(preparationCommands([change])).toEqual([
    { kind: 'set', path: change.path, value: [0, []] },
  ]);
  change.value.type = 'object';
  change.value.children.forEach((child) => {
    child.name = 'duplicate';
  });
  expect(() => preparationCommands([change])).toThrow('field names must be unique');
  change.value = { type: 'number', text: '', children: [] };
  expect(() => preparationCommands([change])).toThrow('enter a valid number');
});

it('shows semantic Nodes and Slots directly without a children or slots wrapper', () => {
  render(
    <PreparationValueTree
      value={{
        key: 'candidate',
        slots: {},
        children: [
          { key: 'product', slots: { title: 'A title', enabled: false, count: 0 }, children: [] },
          {
            key: 'requirements',
            slots: {},
            children: [{ key: 'learning_plan', slots: { title: 'Plan' }, children: [] }],
          },
        ],
      }}
    />
  );
  expect(screen.getByLabelText('Node candidate')).toBeInTheDocument();
  expect(screen.getByLabelText('Node product')).toHaveTextContent('3 Slots · 0 Nodes');
  expect(screen.getByLabelText('Node requirements')).toHaveTextContent('0 Slots · 1 Node');
  expect(screen.getByLabelText('Node learning_plan')).toBeInTheDocument();
  expect(screen.getAllByText('Slot title', { selector: 'span' })).toHaveLength(2);
  expect(screen.getByText('false')).toBeInTheDocument();
  expect(screen.getByText('0')).toBeInTheDocument();
  expect(screen.queryByText('children')).not.toBeInTheDocument();
  expect(screen.queryByText('slots')).not.toBeInTheDocument();
});

it('keeps actual business Slots named children distinct from the hidden transport wrapper', () => {
  render(
    <PreparationValueTree
      value={{ key: 'product', slots: { children: 'A real field' }, children: [] }}
    />
  );
  expect(screen.getByText('Slot children')).toBeInTheDocument();
  expect(screen.getByText('A real field')).toBeInTheDocument();
});

it.each([
  false,
  true,
])('provides a concrete required field input with explicit default approval: %s', async (hasDefault) => {
  const data = {
    ...preview(),
    impact: { items: [] },
    before: { candidate: { item: {} } },
    after: { candidate: { item: {} } },
    schema: {
      nodes: {
        item: {
          requiredSlots: ['title'],
          slots: {
            title: { type: 'string', ...(hasDefault ? { default: 'Suggested title' } : {}) },
          },
        },
      },
    },
    issues: [
      {
        code: hasDefault ? 'DEFAULT_REQUIRES_APPROVAL' : 'REQUIRED_SLOT_MISSING',
        path: 'item/title',
        message: 'Title required',
      },
    ],
  };
  mocks.preview.mockResolvedValue(data);
  render(<SchemaContentPreparationDialog {...props} next="review" />);
  if (hasDefault) {
    fireEvent.click(await screen.findByRole('button', { name: 'Use default for item/title' }));
    expect(screen.getByLabelText('Value for item/title')).toHaveValue('Suggested title');
    fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  } else {
    const input = await screen.findByLabelText('New value for Item › Title');
    expect(input).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Continue to review' })).toBeDisabled();
    fireEvent.change(input, { target: { value: 'User title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to review' }));
  }
  expect(screen.queryByLabelText('Content path for change 1')).not.toBeInTheDocument();
  expect(mocks.apply).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(mocks.preview).toHaveBeenLastCalledWith(
      'p',
      'w',
      expect.objectContaining({
        commands: [
          {
            kind: 'fill',
            path: 'candidate/item/title',
            value: hasDefault ? 'Suggested title' : 'User title',
          },
        ],
      })
    )
  );
});

it('names required values of a repeated section by their path and keeps zero defaults', () => {
  const data = {
    ...preview(),
    schema: {
      nodes: { items: { repeated: true, slots: { count: { type: 'number', default: 0 } } } },
    },
    after: {
      domain: 't3x.dev/semantic-content',
      content: {
        trees: [
          {
            key: 'candidate',
            slots: {},
            children: [
              { key: 'items', slots: {}, children: [{ key: 'one', slots: {}, children: [] }] },
            ],
          },
        ],
        relations: [],
      },
    },
  } as unknown as SchemaPreparationPreview;
  const change = requiredContentChange(data, {
    code: 'DEFAULT_REQUIRES_APPROVAL',
    path: 'items/one/count',
    message: 'Confirm count',
  });
  expect(change).toBeDefined();
  expect(preparationCommands([change!])).toEqual([
    { kind: 'fill', path: 'candidate/items/one/count', value: 0 },
  ]);
  expect(
    requiredContentChange(data, {
      code: 'MAPPING_CONFIRMATION_REQUIRED',
      path: 'nodes.items',
      message: 'Confirm mapping',
    })
  ).toBeUndefined();
});

it('shows empty Draft additions without claiming the root or an expanded parent was removed', async () => {
  mocks.preview.mockResolvedValue({
    ...preview(true),
    before: {},
    after: { candidate: { item: { title: 'New title' } } },
  });
  render(<SchemaContentPreparationDialog {...props} />);
  const comparison = await screen.findByRole('region', { name: 'Content comparison' });
  expect(comparison).toHaveTextContent('Not present');
  expect(comparison).toHaveTextContent('New title');
  expect(comparison).not.toHaveTextContent('Removed');
});

it('creates a missing node without exposing its internal envelope, then resolves newly required fields', async () => {
  const initial = {
    ...preview(),
    impact: { items: [] },
    before: { candidate: { existing: {} } },
    after: { candidate: { existing: {} } },
    schema: {
      nodes: {
        item: { required: true, requiredSlots: ['title'], slots: { title: { type: 'string' } } },
      },
    },
    issues: [{ code: 'REQUIRED_NODE_MISSING', path: 'item', message: 'Item is required' }],
  };
  mocks.preview.mockImplementation(async (_p, _w, input) => {
    if (!input.commands.length) return initial;
    return {
      ...initial,
      after: {
        candidate: { existing: {}, item: input.commands.length > 1 ? { title: 'User title' } : {} },
      },
      canPrepare: input.commands.length > 1,
      issues:
        input.commands.length > 1
          ? []
          : [{ code: 'REQUIRED_SLOT_MISSING', path: 'item/title', message: 'Title is required' }],
    };
  });
  render(<SchemaContentPreparationDialog {...props} next="review" embedded />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Item' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Content path for change 1')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Continue to review' }));
  fireEvent.change(await screen.findByLabelText('New value for Item › Title'), {
    target: { value: 'User title' },
  });
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(screen.getByRole('region', { name: 'Values to settle' })).toHaveTextContent('All settled');
  fireEvent.click(screen.getByRole('button', { name: 'Continue to review' }));
  await waitFor(() =>
    expect(mocks.apply).toHaveBeenCalledWith(
      'p',
      'w',
      expect.objectContaining({
        commands: [
          { kind: 'fill', path: 'candidate/item', value: {} },
          { kind: 'fill', path: 'candidate/item/title', value: 'User title' },
        ],
      })
    )
  );
});

it('withholds confirmation on superseded targets and a refreshed definition different from the inspected one', async () => {
  const checked = preview(true) as unknown as SchemaPreparationPreview;
  const attempt = {
    data: checked,
    input: { target, ifRevision: 3, commands: [], confirmedChanges: [] },
    requestId: 'same',
  };
  const view = render(
    <SchemaContentPreparationDialog {...props} initialAttempt={attempt} superseded />
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('The draft or its schema changed');
  expect(screen.getByRole('button', { name: 'Save prepared Draft' })).toBeDisabled();
  expect(mocks.apply).not.toHaveBeenCalled();
  view.rerender(<SchemaContentPreparationDialog {...props} initialAttempt={attempt} />);
  act(() => window.dispatchEvent(new Event('focus')));
  mocks.preview.mockResolvedValueOnce({ ...checked, schemaHash: 'different' });
  fireEvent.click(screen.getByRole('button', { name: 'Preview changes' }));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('Go back and check it again')
  );
  expect(screen.getByRole('button', { name: 'Save prepared Draft' })).toBeDisabled();
  expect(mocks.apply).not.toHaveBeenCalled();
});

const unfinished = {
  ...preview(),
  impact: { items: [] },
  before: {},
  after: {},
  schema: { nodes: { goal: { slots: { title: { type: 'string' } } } } },
  canKeepUnfinished: true,
  issues: [
    { code: 'REQUIRED_SLOT_MISSING', path: 'goal/title', message: 'title is required.' },
    {
      code: 'REQUIRED_RELATION_MISSING',
      path: '$relations',
      message: 'A link is required.',
      relation: {
        rule: 'step-supports-goal',
        type: 'supports',
        from: 'steps/*',
        to: 'goal',
        fromChoices: ['steps/one', 'steps/two'],
        toChoices: ['goal'],
      },
    },
  ],
};

it('lists a missing link beside the missing values and adds both at once', async () => {
  mocks.preview.mockImplementation(async (_p, _w, input) =>
    input.commands.length
      ? { ...unfinished, canPrepare: true, canKeepUnfinished: false, issues: [] }
      : unfinished
  );
  render(<SchemaContentPreparationDialog {...props} next="commit" />);
  fireEvent.change(await screen.findByLabelText('New value for Goal › Title'), {
    target: { value: 'Go' },
  });
  const save = screen.getByRole('button', { name: 'Save' });
  const link = screen.getByLabelText(/^From of/);
  fireEvent.change(link, { target: { value: 'steps/two' } });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/^To of/), { target: { value: 'goal' } });
  fireEvent.click(save);
  await waitFor(() => expect(mocks.apply).toHaveBeenCalled());
  expect(mocks.apply.mock.lastCall?.[2]).toMatchObject({
    commands: [
      { kind: 'fill', path: 'candidate/goal/title', value: 'Go' },
      { kind: 'link', type: 'supports', from: 'steps/two', to: 'goal' },
    ],
  });
  expect(mocks.apply.mock.lastCall?.[2]).not.toHaveProperty('keepUnfinished');
});

it('keeps a draft in which something is still missing, without going on to the commit', async () => {
  mocks.preview.mockResolvedValue(unfinished);
  const onKept = vi.fn();
  const onPrepared = vi.fn();
  render(
    <SchemaContentPreparationDialog
      {...props}
      next="commit"
      onKept={onKept}
      onPrepared={onPrepared}
    />
  );
  await screen.findByLabelText('New value for Goal › Title');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep as draft' }));
  await waitFor(() => expect(onKept).toHaveBeenCalled());
  expect(mocks.apply.mock.lastCall?.[2]).toMatchObject({ keepUnfinished: true });
  expect(onPrepared).not.toHaveBeenCalled();
});

it('adds one value to a draft and leaves the rest for later', async () => {
  mocks.preview.mockResolvedValue(unfinished);
  const onPrepared = vi.fn();
  render(
    <SchemaContentPreparationDialog
      {...props}
      target={{ kind: 'current' }}
      next="draft"
      onPrepared={onPrepared}
    />
  );
  fireEvent.change(await screen.findByLabelText('New value for Goal › Title'), {
    target: { value: 'Go' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add to your draft' }));
  await waitFor(() => expect(onPrepared).toHaveBeenCalled());
  expect(mocks.apply.mock.lastCall?.[2]).toMatchObject({
    target: { kind: 'current' },
    keepUnfinished: true,
  });
});

const trip = {
  ...preview(),
  before: { candidate: { trip: { budget: 4200, note: 'Bring a map', season: 'fall' } } },
  after: { candidate: { trip: { budget: 4200, note: 'Bring a map', season: 'fall' } } },
  schema: {
    nodes: {
      trip: {
        slots: {
          budget: { type: 'integer', maximum: 4000 },
          season: { type: 'string', enum: ['spring', 'autumn'] },
        },
      },
    },
  },
  impact: {
    items: [
      { kind: 'needs_mapping', path: 'trip/budget', affectedPaths: ['trip/budget'] },
      {
        kind: 'needs_mapping',
        code: 'REMOVAL_REQUIRES_MAPPING',
        path: 'nodes.trip.slots.note',
        affectedPaths: ['trip/note'],
      },
    ],
  },
  issues: [
    { code: 'INVALID_RANGE', path: 'trip/budget', message: 'budget must be at most 4000.' },
    { code: 'INVALID_ENUM', path: 'trip/season', message: 'season must be spring or autumn.' },
    { code: 'MAPPING_CONFIRMATION_REQUIRED', path: 'trip/budget', message: 'Confirm it.' },
    { code: 'CONTENT_MAPPING_REQUIRED', path: 'trip/budget', message: 'Change it.' },
    { code: 'MAPPING_CONFIRMATION_REQUIRED', path: 'nodes.trip.slots.note', message: 'Confirm.' },
  ],
};

it('settles every value in its own row and saves with one press', async () => {
  mocks.preview.mockImplementation(async (_p, _w, input) =>
    input.commands.length ? { ...trip, issues: [], canPrepare: true } : trip
  );
  render(<SchemaContentPreparationDialog {...props} next="commit" embedded />);
  const values = await screen.findByRole('region', { name: 'Values to settle' });
  expect(within(values).getAllByRole('listitem')).toHaveLength(3);
  expect(values).toHaveTextContent('3 values');
  expect(values).toHaveTextContent('to settle');
  expect(values).toHaveTextContent('Must be at most 4000.');
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Preview changes' })).not.toBeInTheDocument();
  expect(screen.queryByText('Confirm affected mappings')).not.toBeInTheDocument();
  fireEvent.change(within(values).getByLabelText('New value for Trip › Budget'), {
    target: { value: '4000' },
  });
  fireEvent.change(within(values).getByLabelText('New value for Trip › Season'), {
    target: { value: 'autumn' },
  });
  expect(save).toBeDisabled();
  fireEvent.click(within(values).getByRole('button', { name: 'Remove Trip › Note' }));
  expect(values).toHaveTextContent('All settled');
  fireEvent.click(save);
  await waitFor(() => expect(mocks.prepared).toHaveBeenCalledTimes(1));
  expect(mocks.apply).toHaveBeenCalledWith(
    'p',
    'w',
    expect.objectContaining({
      commands: [
        { kind: 'set', path: 'candidate/trip/budget', value: 4000 },
        { kind: 'set', path: 'candidate/trip/season', value: 'autumn' },
        { kind: 'remove', path: 'candidate/trip/note' },
      ],
      confirmedChanges: ['trip/budget', 'nodes.trip.slots.note'],
    })
  );
});

it('keeps a new value that still does not fit and says why', async () => {
  const wrong = {
    ...trip,
    impact: { items: [trip.impact.items[0]] },
    issues: trip.issues.filter(({ path }) => path === 'trip/budget'),
  };
  mocks.preview.mockResolvedValue(wrong);
  render(<SchemaContentPreparationDialog {...props} next="commit" embedded />);
  const input = await screen.findByLabelText('New value for Trip › Budget');
  fireEvent.change(input, { target: { value: '5000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Must be at most 4000.');
  expect(input).toHaveValue(5000);
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('lists the waiting schema changes when every value already fits', async () => {
  const data = preview(true);
  const before = { nodes: { trip: { slots: { budget: { type: 'number' } } } } };
  mocks.preview.mockResolvedValue({
    ...data,
    after: data.before,
    operations: [],
    impact: {
      canAdopt: true,
      status: 'safe',
      content: { source: 'draft', valid: true, ready: true },
      items: [],
    },
    schema: { nodes: { trip: { slots: { budget: { type: 'integer' } } } } },
  });
  render(
    <SchemaContentPreparationDialog
      {...props}
      next="review"
      targetInfo={{ branch: 'main', priorHash: 'before', priorDefinition: before }}
    />
  );
  expect(screen.queryByText(/must change/)).not.toBeInTheDocument();
  expect(await screen.findByText('Your values stay as they are.')).toBeVisible();
  expect(screen.getByRole('region', { name: 'Schema changes' })).toHaveTextContent('Budget');
  expect(screen.queryByRole('button', { name: 'Preview changes' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Continue to review' })).toBeEnabled();
});
