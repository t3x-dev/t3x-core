// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useFilterSelection, useViewPreference } from '@/hooks/shared/useViewPreference';
import { setSessionUser } from '@/infrastructure/session';

const options = ['compose', 'review'] as const;
function useView(projectId = 'a', workspaceId = '1') {
  return useViewPreference({
    key: 'view',
    scope: { projectId, workspaceId },
    options,
    defaultValue: 'compose',
  });
}
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('restores the last selection, never a temporary destination, and isolates open readers', () => {
  const first = renderHook(() => useView());
  act(() => first.result.current.select('review'));
  act(() => first.result.current.show('compose'));
  expect(first.result.current.value).toBe('compose');
  const second = renderHook(() => useView());
  expect(second.result.current.value).toBe('review');
  act(() => first.result.current.show());
  expect(first.result.current.value).toBe('review');
  act(() => second.result.current.select('compose'));
  expect(first.result.current.value).toBe('review');
  second.unmount();
  first.unmount();
  expect(renderHook(() => useView()).result.current.value).toBe('compose');
});

it('isolates accounts and scopes and drops temporary overrides when the owner changes', () => {
  const { result, rerender } = renderHook(({ id, workspace }) => useView(id, workspace), {
    initialProps: { id: 'a:b', workspace: 'c' },
  });
  act(() => result.current.select('review'));
  rerender({ id: 'a', workspace: 'b:c' });
  expect(result.current.value).toBe('compose');
  rerender({ id: 'a:b', workspace: 'd' });
  expect(result.current.value).toBe('compose');
  rerender({ id: 'a:b', workspace: 'c' });
  expect(result.current.value).toBe('review');
  function login(id: string) {
    act(() => setSessionUser({ id, name: null, username: null }));
  }
  login('one');
  expect(result.current.value).toBe('compose');
  act(() => result.current.select('review'));
  act(() => result.current.show('compose'));
  login('two');
  expect(result.current.hasPreference).toBe(false);
  login('one');
  expect(result.current.value).toBe('review');
});

it('validates changing options without replacing a temporarily unavailable choice', () => {
  const { result, rerender } = renderHook(
    ({ available }) =>
      useViewPreference({
        key: 'pace',
        options: available ? [1, 2] : [1],
        defaultValue: 1,
      }),
    { initialProps: { available: true } }
  );
  act(() => result.current.select(2));
  rerender({ available: false });
  expect(result.current.value).toBe(1);
  expect(localStorage.getItem('pace')).toBe('2');
  rerender({ available: true });
  expect(result.current.value).toBe(2);
});

it('honors an entry target until a manual selection, including false and the default', () => {
  localStorage.setItem('wrap', 'true');
  const { result, rerender } = renderHook(() =>
    useViewPreference({
      key: 'wrap',
      options: [true, false],
      defaultValue: false,
      initialValue: false,
    })
  );
  expect(result.current.value).toBe(false);
  expect(localStorage.getItem('wrap')).toBe('true');
  act(() => result.current.select(true));
  rerender();
  expect(result.current.value).toBe(true);
  act(() => result.current.select(false));
  expect(localStorage.getItem('wrap')).toBe('false');
});

it('ignores invalid stored choices and still works when storage is blocked', () => {
  localStorage.setItem('view:a:1', 'deleted-tab');
  const { result } = renderHook(() => useView());
  expect(result.current.value).toBe('compose');
  // jsdom treats assignments to the Storage instance as stored keys.
  const getItem = vi.fn(localStorage.getItem.bind(localStorage));
  const setItem = vi.fn(() => {
    throw new Error('quota');
  });
  vi.stubGlobal('localStorage', { getItem, setItem });
  act(() => result.current.select('review'));
  expect(setItem).toHaveBeenCalledWith('view:a:1', 'review');
  expect(result.current.value).toBe('review');
  expect(localStorage.getItem('view:a:1')).toBe('deleted-tab');
  getItem.mockImplementation(() => {
    throw new Error('blocked');
  });
  const blocked = renderHook(() => useView('b'));
  expect(getItem).toHaveBeenCalledWith('view:b:1');
  expect(blocked.result.current.value).toBe('compose');
  act(() => blocked.result.current.select('review'));
  expect(blocked.result.current.value).toBe('review');
});

it('hydrates the server default before restoring the signed-in preference without a guest flash', async () => {
  localStorage.setItem('view:a:1', 'review');
  setSessionUser({ id: 'reader', name: null, username: null });
  const chosen = renderHook(() => useView());
  act(() => chosen.result.current.select('compose'));
  chosen.unmount();
  const states: string[] = [];
  function Reader() {
    const view = useView();
    states.push(view.ready ? view.value : 'pending');
    return createElement('span', null, view.value);
  }
  const container = document.createElement('div');
  container.innerHTML = renderToString(createElement(Reader));
  expect(states).toEqual(['pending']);
  const onRecoverableError = vi.fn();
  let root!: ReturnType<typeof hydrateRoot>;
  await act(async () => {
    root = hydrateRoot(container, createElement(Reader), { onRecoverableError });
  });
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(states).not.toContain('review');
  expect(states.at(-1)).toBe('compose');
  act(() => root.unmount());
});

it('restores only a valid set of filter IDs and keeps a deliberate reset', () => {
  const open = () =>
    renderHook(() => useFilterSelection({ key: 'tags', scope: { namespaceId: 'team' } }));
  const first = open();
  act(() => first.result.current.select(['old', 'new', 'new']));
  first.unmount();
  const second = open();
  expect(second.result.current.value).toEqual(['old', 'new']);
  act(() => second.result.current.select([]));
  second.unmount();
  expect(open().result.current.value).toEqual([]);
  localStorage.setItem('tags:namespace:team', '["old",null]');
  expect(open().result.current.value).toEqual([]);
  localStorage.setItem('tags:namespace:team', '{broken');
  expect(open().result.current.value).toEqual([]);
});
