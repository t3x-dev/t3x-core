// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceRepositoryBrowser } from '@/components/workspaces/WorkspaceRepositoryBrowser';

const pathname = vi.hoisted(() => vi.fn(() => '/team/repo/branches/feature%2Fone/workspaces'));
vi.mock('next/navigation', () => ({ usePathname: pathname }));

const candidate = { projectId: 'proj_1', targetBranch: 'feature/one', id: 'ws:1' };

describe('Workspace repository browser', () => {
  it.each([
    ['state', 'State', '/team/repo/branches/feature%2Fone'],
    ['schemas', 'Schema', '/team/repo/branches/feature%2Fone/schemas?workspace=ws%3A1'],
    ['checks', 'Run', '/team/repo/checks'],
    ['reviews', 'Pull requests', '/team/repo/pull-requests'],
    ['community', 'Community', '/team/repo/community'],
    ['settings', 'Settings', '/team/repo/settings'],
  ] as const)('loads the original %s route in the frame', (tool, label, src) => {
    render(<WorkspaceRepositoryBrowser tool={tool} candidate={candidate} active showTools />);
    expect(screen.getByTitle(`${label} page`)).toHaveAttribute('src', src);
    expect(screen.getByRole('link')).toHaveAttribute('href', src);
    expect(screen.getByRole('link')).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
  });

  it('uses the project ID entry point on a legacy route', () => {
    pathname.mockReturnValueOnce('/project/proj_1');
    render(
      <WorkspaceRepositoryBrowser tool="reviews" candidate={candidate} active showTools={false} />
    );
    expect(screen.getByTitle('Pull requests page')).toHaveAttribute(
      'src',
      '/project/proj_1?tab=pull-requests'
    );
  });

  it('tracks in-page navigation, uses only the frame history, and refreshes the current page', () => {
    render(<WorkspaceRepositoryBrowser tool="checks" candidate={candidate} active showTools />);
    const frame = screen.getByTitle<HTMLIFrameElement>('Run page');
    const navigation = Object.assign(new EventTarget(), {
      canGoBack: false,
      canGoForward: false,
      back: vi.fn(),
      forward: vi.fn(),
    });
    const location = { href: '/team/repo/checks', pathname: '/team/repo/checks', reload: vi.fn() };
    const child = Object.assign(new EventTarget(), { navigation });
    Object.defineProperty(frame, 'contentDocument', {
      value: { defaultView: child, location, documentElement: document.createElement('html') },
    });
    fireEvent.load(frame);
    location.href = '/team/repo/checks/run_123?view=logs#step';
    location.pathname = '/team/repo/checks/run_123';
    navigation.canGoBack = true;
    act(() => {
      navigation.dispatchEvent(new Event('currententrychange'));
    });
    expect(screen.getByRole('link')).toHaveAttribute('href', location.href);
    fireEvent.click(screen.getByRole('button', { name: 'Reload page' }));
    expect(location.reload).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(navigation.back).toHaveBeenCalledOnce();
    navigation.canGoForward = true;
    navigation.canGoBack = false;
    act(() => {
      navigation.dispatchEvent(new Event('currententrychange'));
    });
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    expect(navigation.forward).toHaveBeenCalledOnce();
  });
});
