// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { beforeEach, expect, it, vi } from 'vitest';
import { AddFiles, type IncomingFiles, NewFilesMenu } from '@/components/project/AddFiles';

const mocks = vi.hoisted(() => ({
  publish: vi.fn(),
  reconcile: vi.fn(),
  prepare: vi.fn(),
  preview: null as { conflicts: unknown[] } | null,
  view: { current: {} } as Record<string, unknown>,
  workspace: { schemaBindings: [] } as { schemaBindings: unknown[] },
}));
vi.mock('@/hooks/workspaces/useBranchDraft', () => ({
  useBranchDraft: () => ({
    workspace: mocks.workspace,
    draft: { error: null },
    activity: {
      view: mocks.view,
      error: null,
      publish: mocks.publish,
      reconcile: mocks.reconcile,
      prepareReconciliation: mocks.prepare,
      reconciliationPreview: mocks.preview,
    },
  }),
}));

beforeEach(() => {
  mocks.publish.mockReset().mockResolvedValue({ compositionRevision: 1 });
  mocks.reconcile.mockReset().mockResolvedValue(true);
  mocks.view = { current: {} };
});

const closed = vi.fn();
function open(incoming: IncomingFiles, onReadme?: (text: string) => Promise<void>) {
  closed.mockReset();
  render(
    <AddFiles
      projectId="p"
      branch="main"
      head={null}
      workspaces={[]}
      draftHref="/draft"
      onReadme={onReadme}
      incoming={incoming}
      onClose={closed}
    />
  );
}
const found = (files: Record<string, string>) =>
  Promise.resolve(
    Object.entries(files).map(([path, text]) => ({ path, file: new File([text], path) }))
  );
const paths = () =>
  mocks.publish.mock.calls[0]![0].operations.map(
    (step: { in: string; name: string }) => `${step.in}/${step.name}`
  );
const shop = {
  'shop/README.md': '# Shop',
  'shop/workflow.yaml': 'checks: [tests]',
  'shop/app/web.yaml': 'port: 80',
};

it('adds new files without another question and keeps the person on the page', async () => {
  mocks.workspace = { schemaBindings: [] };
  open({ found: found({ 'bread.yaml': 'rye: 5.80' }), into: 'prices' });
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(mocks.publish).toHaveBeenCalledOnce();
  expect(JSON.stringify(mocks.publish.mock.calls[0]![0].operations)).toContain('bread.yaml');
  // An empty project gets its place for files first.
  expect(paths()[0]).toBe('/files');
  expect(paths().every((path: string) => path.startsWith('/files'))).toBe(true);
  expect(paths()).toContain('/files/prices');
});

it('asks first when a file would replace values', async () => {
  mocks.workspace = { schemaBindings: [] };
  mocks.view = { current: { files: { 'bread.yaml': { rye: 5 } } } };
  open({ found: found({ 'bread.yaml': 'rye: 6' }) });
  expect(await screen.findByText('1 value changed')).toBeVisible();
  expect(mocks.publish).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Add to Draft' }));
  await waitFor(() => expect(closed).toHaveBeenCalled());
});

it('shows files at the top and saves the README of the project', async () => {
  mocks.workspace = { schemaBindings: [] };
  const onReadme = vi.fn().mockResolvedValue(undefined);
  open({ found: found(shop) }, onReadme);
  expect(await screen.findByText('workflow.yaml')).toBeVisible();
  expect(screen.getByText('app/web.yaml')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Add to Draft' }));
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(onReadme).toHaveBeenCalledWith('# Shop');
});

it('keeps the place a chosen Schema gives the content', async () => {
  mocks.workspace = { schemaBindings: [{ canonicalName: 't3x/my-app', rootKey: 'my_app' }] };
  open({ found: found(shop) }, vi.fn());
  expect(await screen.findByText('my_app/workflow.yaml')).toBeVisible();
});

it('writes a new file into the folder in its name', async () => {
  mocks.workspace = { schemaBindings: [] };
  open('new');
  const add = screen.getByRole('button', { name: 'Add to draft' });
  expect(add).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'prices/bread' } });
  fireEvent.change(screen.getByLabelText('Content'), { target: { value: 'rye: 5.80' } });
  fireEvent.click(add);
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(mocks.publish.mock.calls[0]![0].operations).toEqual([
    { add: {}, in: '', name: 'files' },
    { add: { 'bread.yaml': { rye: 5.8 } }, in: '/files', name: 'prices' },
  ]);
});

it('says when nothing that was dropped can be used', async () => {
  open({ found: found({ 'photo.heic': 'x' }) });
  expect(await screen.findByRole('alert')).toHaveTextContent('No .yaml, .yml or .json files');
});

it('passes picked files on, without hidden ones', async () => {
  const onFiles = vi.fn();
  render(<NewFilesMenu onFiles={onFiles} />);
  const file = (path: string) => {
    const result = new File(['a: 1'], path.split('/').at(-1)!);
    Object.defineProperty(result, 'webkitRelativePath', { value: path });
    return result;
  };
  fireEvent.change(screen.getByLabelText('Folder'), {
    target: { files: [file('shop/a.yaml'), file('shop/.git/b.yaml')] },
  });
  const picked = await onFiles.mock.calls[0]![0].found;
  expect(picked.map(({ path }: { path: string }) => path)).toEqual(['shop/a.yaml']);
});

it('brings a draft up to date, and asks only when both sides changed the same value', async () => {
  mocks.workspace = { schemaBindings: [] };
  const synchronization = { required: true, currentRefHead: 'new' };
  const incoming = { found: found(shop) };
  const basis = { refName: 'main', refHead: 'old' };
  mocks.view = { current: {}, hasChanges: false, basis, synchronization };
  open(incoming);
  expect(mocks.reconcile).toHaveBeenCalledOnce();
  expect(mocks.prepare).not.toHaveBeenCalled();
  cleanup();
  mocks.view = { current: {}, hasChanges: true, basis, synchronization };
  mocks.preview = { conflicts: ['price'] };
  mocks.prepare.mockResolvedValue(mocks.preview);
  open(incoming);
  expect(screen.getByText('Opening your draft…')).toBeVisible();
  expect(await screen.findByText(/main and your draft changed the same value/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Choose which one to keep' })).toHaveAttribute(
    'href',
    '/draft'
  );
  expect(mocks.reconcile).toHaveBeenCalledOnce();
  expect(mocks.publish).not.toHaveBeenCalled();
});

it('says that a file does not fit the schema, before it is added', async () => {
  mocks.workspace = { schemaBindings: [] };
  const node = {
    slots: { currency: { type: 'string', pattern: '^[A-Z]{3}$' } },
    requiredSlots: ['currency'],
  };
  mocks.view = {
    current: { files: { 'a.yaml': { x: 1 } } },
    currentSchema: {
      status: 'bound',
      definition: {
        yschema: '0.1',
        name: 'shop',
        nodes: { files: { children: { 'budget.yaml': node } } },
      },
    },
  };
  open({ found: found({ 'budget.yaml': 'currency: yen' }) });
  const notes = await screen.findByRole('list', { name: 'Files to add' });
  expect(notes).toHaveTextContent('budget.yaml');
  expect(notes).toHaveTextContent('This cannot be saved yet. currency');
  expect(mocks.publish).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Add to Draft' })).toBeEnabled();
  cleanup();
  open({ found: found({ 'budget.yaml': 'currency: JPY' }) });
  await waitFor(() => expect(mocks.publish).toHaveBeenCalledOnce());
});

it('keeps a dropped schema as a file and says so', async () => {
  mocks.workspace = { schemaBindings: [] };
  open({ found: found({ 'shop.yaml': "yschema: '0.1'\nname: shop\nnodes: {}" }) });
  expect(await screen.findByText(/schema of the project stays the same/)).toBeVisible();
  expect(mocks.publish).not.toHaveBeenCalled();
});

it('never replaces a file with a new one, and keeps what was written', async () => {
  mocks.workspace = { schemaBindings: [] };
  mocks.view = { current: { files: { 'bread.yaml': { rye: 5 } } } };
  open('new');
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'bread' } });
  fireEvent.change(screen.getByLabelText('Content'), { target: { value: 'rye: 6' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add to draft' }));
  expect(await screen.findByText(/already has bread.yaml/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add to Draft' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByLabelText('Content')).toHaveValue('rye: 6');
  expect(mocks.publish).not.toHaveBeenCalled();
});
