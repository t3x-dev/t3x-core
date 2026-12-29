// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { beforeEach, expect, it, vi } from 'vitest';
import { AddFiles } from '@/components/project/AddFiles';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  publish: vi.fn(),
  reconcile: vi.fn(),
  view: { current: {} } as Record<string, unknown>,
  workspace: { schemaBindings: [] } as { schemaBindings: unknown[] },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/hooks/workspaces/useBranchDraft', () => ({
  useBranchDraft: () => ({
    workspace: mocks.workspace,
    draft: { error: null },
    activity: {
      view: mocks.view,
      error: null,
      publish: mocks.publish,
      reconcile: mocks.reconcile,
    },
  }),
}));

beforeEach(() => {
  mocks.push.mockReset();
  mocks.publish.mockReset().mockResolvedValue(undefined);
  mocks.reconcile.mockReset().mockResolvedValue(true);
  mocks.view = { current: {} };
});

function open(onReadme?: (text: string) => Promise<void>) {
  render(
    <AddFiles
      projectId="p"
      branch="main"
      head={null}
      workspaces={[]}
      reviewHref="/review"
      draftHref="/draft"
      onReadme={onReadme}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add files' }));
}

function choose(schemaBindings: unknown[], onReadme?: (text: string) => Promise<void>) {
  mocks.workspace = { schemaBindings };
  open(onReadme);
  const file = (path: string, text: string) => {
    const result = new File([text], path.split('/').at(-1)!);
    Object.defineProperty(result, 'webkitRelativePath', { value: path });
    return result;
  };
  fireEvent.change(screen.getByLabelText('Folder'), {
    target: {
      files: [
        file('shop/README.md', '# Shop'),
        file('shop/workflow.yaml', 'checks: [tests]'),
        file('shop/app/web.yaml', 'port: 80'),
      ],
    },
  });
}

it('shows files at the top, keeps them together and opens the review', async () => {
  const onReadme = vi.fn().mockResolvedValue(undefined);
  choose([], onReadme);
  expect(await screen.findByText('workflow.yaml')).toBeVisible();
  expect(screen.getByText('app/web.yaml')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Add to Draft' }));
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/review'));
  expect(onReadme).toHaveBeenCalledWith('# Shop');
  const { operations } = mocks.publish.mock.calls[0]![0];
  const paths = operations.map((entry: Record<string, { path: string }>) => {
    const [fields] = Object.values(entry);
    return fields!.path;
  });
  expect(paths.length).toBeGreaterThan(0);
  expect(paths.every((path: string) => path.startsWith('files/'))).toBe(true);
});

it('keeps the place a chosen Schema gives the content', async () => {
  choose([{ canonicalName: 't3x/my-app', rootKey: 'my_app' }]);
  expect(await screen.findByText('my_app/workflow.yaml')).toBeVisible();
});

it('brings a draft without edits up to date, and asks about one with edits', () => {
  mocks.workspace = { schemaBindings: [] };
  const synchronization = { required: true, currentRefHead: 'new' };
  mocks.view = { current: {}, hasChanges: false, synchronization };
  open();
  expect(mocks.reconcile).toHaveBeenCalledOnce();
  cleanup();
  mocks.view = { current: {}, hasChanges: true, synchronization };
  open();
  expect(mocks.reconcile).toHaveBeenCalledOnce();
  expect(screen.getByRole('link', { name: 'Update your draft' })).toHaveAttribute('href', '/draft');
  expect(screen.queryByLabelText('Folder')).toBeNull();
});
