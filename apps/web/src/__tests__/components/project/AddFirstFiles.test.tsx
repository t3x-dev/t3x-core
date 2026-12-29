// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { beforeEach, expect, it, vi } from 'vitest';
import { AddFirstFiles } from '@/components/project/AddFirstFiles';
import type { WorkspaceCandidate } from '@/types/workspaces';

const mocks = vi.hoisted(() => ({ push: vi.fn(), publish: vi.fn(), current: {} as unknown }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/hooks/workspaces/useWorkspaceAuthoringBootstrap', () => ({
  useWorkspaceAuthoringBootstrap: () => ({ active: true, error: null }),
}));
vi.mock('@/hooks/workspaces/useComposeActivity', () => ({
  useComposeActivity: () => ({
    view: { current: mocks.current },
    error: null,
    publish: mocks.publish,
  }),
}));

beforeEach(() => {
  mocks.push.mockReset();
  mocks.publish.mockReset().mockResolvedValue(undefined);
  mocks.current = {};
});

function choose(schemaBindings: unknown[], onReadme?: (text: string) => Promise<void>) {
  const workspace = { schemaBindings } as unknown as WorkspaceCandidate;
  render(<AddFirstFiles workspace={workspace} reviewHref="/review" onReadme={onReadme} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add files' }));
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
