// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import Page from '@/app/chat/workspace/page';
import { AccountRail } from '@/components/workspaces/AccountRail';
import { useWorkspaceLocation } from '@/components/workspaces/WorkspaceReviewHistory';
import { accountWorkspaceHref } from '@/domain/project/repoPath';
import { useWorkspaceReady } from '@/hooks/workspaces/workspaceRoute';

const state = vi.hoisted(() => ({
  query: '',
  ready: 'a',
  user: 'user1',
  resolving: false,
  denied: false,
  projects: { a: { id: 'a', name: 'Alpha' }, b: { id: 'b', name: 'Beta' } },
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/chat/workspace',
  useSearchParams: () => new URLSearchParams(state.query),
}));
vi.mock('@/hooks/shared/useSession', () => ({
  useSessionUserId: () => state.user,
  useSessionReadEpoch: () => 1,
}));
vi.mock('@/hooks/projects/useProjectDetail', () => ({
  useProjectDetail: (id: 'a' | 'b') => ({
    project: state.resolving || state.denied ? null : state.projects[id],
    error: state.denied ? new Error('Denied') : null,
  }),
}));
vi.mock('@/hooks/workspaces/useAccountChats', async () => {
  const { createContext } = await import('react');
  return { AccountChatsContext: createContext(null), useAccountChats: () => ({ items: [] }) };
});
vi.mock('@/components/layout/ApiStatus', () => ({
  LoadingSpinner: () => <span>Page loading</span>,
  ErrorMessage: () => <span>Access denied</span>,
}));
vi.mock('@/components/project/RepositoryRouteContext', () => ({
  RepositoryViewData: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/project/ProjectShell', () => ({
  ProjectShell: ({ project, children }: { project: { name: string }; children: ReactNode }) => (
    <main>
      <h1>{project.name}</h1>
      {children}
    </main>
  ),
}));
vi.mock('@/components/project/ProjectWorkspacesTab', () => ({
  ProjectWorkspacesTab: ({ projectId }: { projectId: string }) => {
    const { params } = useWorkspaceLocation();
    useWorkspaceReady(state.ready === projectId);
    return (
      <>
        <AccountRail>
          <nav>Chats for {projectId}</nav>
        </AccountRail>
        <section>
          {projectId}/{params.get('branch')}/{params.get('chat')}
        </section>
      </>
    );
  },
}));
function select(project: string, branch = 'main') {
  state.query = accountWorkspaceHref(
    project,
    branch,
    new URLSearchParams({ workspace: 'same-id', chat: 'chat-' + project })
  ).split('?')[1];
}
beforeEach(() => {
  state.resolving = false;
  state.denied = false;
  state.ready = 'a';
  state.user = 'user1';
  select('a');
});

it('retains the account list and freezes the visible editor until the new chat is ready', () => {
  const view = render(<Page />);
  const nav = screen.getByRole('navigation');
  const shell = screen.getByRole('main');
  const old = screen.getByText('a/main/chat-a');
  select('b', 'dev/go');
  state.resolving = true;
  view.rerender(<Page />);
  expect(old).toBeVisible();
  expect(old.closest('[inert]')).not.toBeNull();
  expect(screen.queryByText('Page loading')).toBeNull();
  state.resolving = false;
  view.rerender(<Page />);
  expect(screen.getByRole('heading')).toHaveTextContent('Alpha');
  expect(old).toHaveTextContent('a/main/chat-a');
  expect(screen.getByText('b/dev/go/chat-b').closest('[aria-hidden="true"]')).not.toBeNull();
  expect(screen.getByRole('navigation')).toBe(nav);
  state.ready = 'b';
  view.rerender(<Page />);
  expect(screen.getByRole('main')).toBe(shell);
  expect(screen.getByRole('navigation')).toBe(nav);
  expect(nav).toHaveTextContent('Chats for b');
  expect(screen.getByRole('heading')).toHaveTextContent('Beta');
  expect(old).not.toBeInTheDocument();
  expect(screen.getByText('b/dev/go/chat-b').closest('[inert]')).toBeNull();
});

it('cancels a pending switch on Back and clears the old editor on denial or account change', () => {
  const view = render(<Page />);
  const original = screen.getByText('a/main/chat-a');
  select('b');
  view.rerender(<Page />);
  select('a');
  state.resolving = true;
  view.rerender(<Page />);
  expect(original).toBeVisible();
  expect(original.closest('[inert]')).toBeNull();
  expect(screen.queryByText('b/main/chat-b')).toBeNull();
  state.user = 'user2';
  view.rerender(<Page />);
  expect(original).not.toBeInTheDocument();
  state.resolving = false;
  state.denied = true;
  view.rerender(<Page />);
  expect(screen.getByText('Access denied')).toBeVisible();
  expect(screen.queryByRole('navigation')).toBeNull();
});
