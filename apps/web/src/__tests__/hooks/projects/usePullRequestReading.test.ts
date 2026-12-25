// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';
import { usePullRequestReading } from '@/hooks/projects/usePullRequestReading';

const user = vi.hoisted(() => vi.fn(() => 'dev1'));
vi.mock('@/hooks/shared/useSession', () => ({ useSessionUserId: user }));

const sample: ApiPullRequestMergeReview = {
  source_commit_id: 'S',
  target_commit_id: 'T',
  merge_base_commit_id: 'A',
  decision_revision: 0,
  decisions: null,
  draft_id: 'draft',
  nodes: [
    {
      path: 'a/b',
      status: 'auto',
      presence: { base: true, source: true, target: true },
      slots: [
        {
          key: 'c',
          base: 'before',
          target: 'before',
          source: 'private content',
          merged: 'private content',
          conflict: false,
        },
        { key: 'unchanged', base: null, source: null, target: null, merged: null, conflict: false },
      ],
    },
    {
      path: 'a',
      status: 'conflict',
      presence: { base: true, source: true, target: true },
      slots: [{ key: 'b.c', base: 'draft', target: 'choice', source: 'other', conflict: true }],
    },
    {
      path: 'added',
      status: 'source_only',
      presence: { base: false, source: true, target: false },
      slots: [],
    },
  ],
};
const first = { path: 'a/b', field: 'c' };
const second = { path: 'a', field: 'b.c' };
const added = { path: 'added' };
const opts = { project: 'P', number: 17, review: sample };
function mount() {
  return renderHook(
    ({ project, number, review }: typeof opts) => usePullRequestReading(project, number, review),
    { initialProps: opts }
  );
}

beforeEach(() => {
  user.mockReturnValue('dev1');
  sessionStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

it('marks inputs separately from the selected row, wraps through unread items and retains no values', () => {
  const { result, unmount } = mount();
  expect(result.current.total).toBe(3);
  expect(result.current.nextUnread).toEqual(first);
  act(() => result.current.select({ path: 'a' }));
  expect(result.current.nextUnread).toEqual(second);
  act(() => result.current.select(second));
  expect(result.current.count).toBe(0);
  act(() => result.current.toggle(second));
  expect(result.current.nextUnread).toEqual(added);
  act(() => result.current.toggle(added));
  expect(result.current.nextUnread).toEqual(first);
  act(() => result.current.toggle(first));
  expect(result.current.count).toBe(3);
  expect(result.current.nextUnread).toBeUndefined();
  act(() => result.current.toggle(second));
  expect(result.current.nextUnread).toEqual(second);
  expect(result.current.isRead(first)).toBe(true);
  expect(result.current.isRead(second)).toBe(false);
  expect(sessionStorage.getItem(sessionStorage.key(0)!)).not.toMatch(
    /private content|before|choice/
  );
  unmount();
  const restored = mount();
  expect(restored.result.current.count).toBe(2);
  expect(restored.result.current.position).toEqual(second);
  restored.rerender({ ...opts, review: { ...sample, nodes: sample.nodes.slice(2) } });
  expect(restored.result.current.position).toBeNull();
  expect(restored.result.current.count).toBe(1);
});

it('scopes marks and field positions to user, project, number and the three versions', () => {
  const { result, rerender } = mount();
  act(() => result.current.toggle(first));
  for (const props of [
    { ...opts, project: 'other' },
    { ...opts, number: 18 },
    ...['source_commit_id', 'target_commit_id', 'merge_base_commit_id'].map((key) => ({
      ...opts,
      review: { ...sample, [key]: 'moved' },
    })),
  ]) {
    rerender(props);
    expect(result.current.count).toBe(0);
    expect(result.current.position).toBeNull();
  }
  user.mockReturnValue('dev2');
  rerender(opts);
  expect(result.current.count).toBe(0);
  user.mockReturnValue('dev1');
  rerender(opts);
  expect(result.current.position).toEqual(first);
  expect(result.current.count).toBe(1);
});

it('discards corrupt pointers and still works in memory with blocked storage', () => {
  const initial = mount();
  act(() => initial.result.current.select(first));
  initial.unmount();
  sessionStorage.setItem(
    sessionStorage.key(0)!,
    JSON.stringify({ path: 'a/b', field: 'unchanged', seen: ['invalid'] })
  );
  const { result } = mount();
  expect(result.current.position).toBeNull();
  expect(result.current.count).toBe(0);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('blocked');
  });
  act(() => result.current.toggle(first));
  expect(result.current.count).toBe(1);
  expect(result.current.position).toEqual(first);
});
