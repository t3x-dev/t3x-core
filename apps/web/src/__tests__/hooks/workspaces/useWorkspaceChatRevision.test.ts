// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useWorkspaceChatRevision } from '@/hooks/workspaces/useWorkspaceChatRevision';

it('applies contiguous acknowledged writes in revision order and waits for inspection across gaps', () => {
  const { result, rerender } = renderHook((base) => useWorkspaceChatRevision('alice/ws', base), {
    initialProps: 9,
  });
  const acknowledge = (from: number, to: number) =>
    act(() =>
      result.current.acknowledge({ previous_workspace_revision: from, workspace_revision: to })
    );
  acknowledge(10, 11);
  expect(result.current.revision).toBe(9);
  acknowledge(9, 10);
  expect(result.current.revision).toBe(11);
  acknowledge(9, 15);
  acknowledge(14, 15);
  expect(result.current.revision).toBe(11);
  rerender(14);
  expect(result.current.revision).toBe(15);
});

it.each([
  'bob/ws',
  'alice/elsewhere',
])('isolates delayed receipts after switching to %s', (scope) => {
  const { result, rerender } = renderHook((key) => useWorkspaceChatRevision(key, 1), {
    initialProps: 'alice/ws',
  });
  const late = result.current.acknowledge;
  act(() => late({ previous_workspace_revision: 1, workspace_revision: 2 }));
  rerender(scope);
  act(() => late({ previous_workspace_revision: 2, workspace_revision: 3 }));
  expect(result.current.revision).toBe(1);
});
