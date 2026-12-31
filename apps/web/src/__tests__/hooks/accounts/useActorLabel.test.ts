// @vitest-environment jsdom

import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  useActorLabel,
  useActorName,
  useAppNames,
  useRecordedUser,
} from '@/hooks/accounts/useActorLabel';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const identity = vi.hoisted(() => ({
  resolveCollaborationUsers: vi.fn(),
  resolveProjectActors: vi.fn(),
}));
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => identity,
}));

beforeEach(() => {
  clearQueryCache();
  identity.resolveCollaborationUsers.mockReset().mockResolvedValue({
    users: [
      { user_id: 'user_a1', username: 'ui-test-a1' },
      { user_id: 'user_b1', username: 'ui-test-b1' },
      { user_id: 'user_c1', username: 'ui-test-c1' },
    ],
  });
});

it('resolves every recorded collaborator by user ID with the same rule', async () => {
  const { result } = renderHook(() =>
    useActorLabel(['user:user_a1', 'user:user_b1', 'user:user_c1'])
  );
  await waitFor(() => expect(result.current('user:user_b1')).toBe('@ui-test-b1'));
  expect(result.current('user:user_a1')).toBe('@ui-test-a1');
  expect(result.current('user:user_c1')).toBe('@ui-test-c1');
  expect(identity.resolveCollaborationUsers).toHaveBeenCalledWith([
    'user_a1',
    'user_b1',
    'user_c1',
  ]);
  expect(result.current('user:user_other')).toBe('User other');
});

it('keeps local and machine actors without looking up a user profile', () => {
  const { result } = renderHook(() => useActorLabel(['human:local-user', 'service:generator']));
  expect(result.current('human:local-user')).toBe('You');
  expect(result.current('service:generator')).toBe('Generator');
  const name = renderHook(() => useActorName(['human:local-user']));
  expect(name.result.current('human:local-user')).toBe('You');
  expect(identity.resolveCollaborationUsers).not.toHaveBeenCalled();
});

it('uses fallback labels for recorded users when local authentication is disabled', () => {
  vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'true');
  try {
    const { result } = renderHook(() => useActorLabel(['user:user_a1']));
    expect(result.current('user:user_a1')).toBe('User a1');
    expect(identity.resolveCollaborationUsers).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});

it('resolves an exact recorded account without carrying a previous display name to another id', async () => {
  identity.resolveCollaborationUsers.mockResolvedValue({
    users: [{ user_id: 'one', display_name: 'Alex', username: 'alex-1' }],
  });
  const { result, rerender } = renderHook((id: string) => useRecordedUser(id), {
    initialProps: 'user:one',
  });
  await waitFor(() => expect(result.current).toBe('Alex (@alex-1)'));
  rerender('user:two');
  expect(result.current).toBeUndefined();
  rerender('agent:api-key:one');
  expect(result.current).toBeUndefined();
});

it('names an agent and the person it works for, within its own project', async () => {
  identity.resolveProjectActors.mockResolvedValue({
    actors: [
      {
        actor_id: 'agent:api-key:ak_1',
        kind: 'agent',
        name: 'Claude',
        delegator: { user_id: 'user_a1', username: 'dana' },
      },
    ],
  });
  const ids = ['agent:api-key:ak_1', 'agent:api-key:ak_2'];
  const { result } = renderHook(() => useActorLabel(ids, 'proj_1'));
  await waitFor(() => expect(result.current(ids[0]!)).toBe('Claude for @dana'));
  expect(identity.resolveProjectActors).toHaveBeenCalledWith('proj_1', ids);
  expect(result.current(ids[1]!)).toBe('AI agent');
  const elsewhere = renderHook(() => useActorLabel(ids));
  expect(elsewhere.result.current(ids[0]!)).toBe('AI agent');
});

it('leaves an unknown recorded identity to the caller', () => {
  const { result } = renderHook(() => useActorName(['agent:editor']));
  expect(result.current('agent:editor')).toBeUndefined();
});

it('names someone from an imported project without looking for an account', () => {
  const { result } = renderHook(() => useActorName(['imported:Dana Lee']));
  expect(result.current('imported:Dana Lee')).toBe('Dana Lee (imported)');
});

it('names each app that wrote an edit once, and no person', async () => {
  identity.resolveProjectActors.mockResolvedValue({
    actors: [{ actor_id: 'agent:api-key:ak_1', kind: 'agent', name: 'Claude' }],
  });
  const edits = [
    { channel: 'mcp', actor: { id: 'agent:api-key:ak_1' } },
    { channel: 'mcp', actor: { id: 'agent:api-key:ak_1' } },
    { channel: 'mcp', actor: { id: 'agent:api-key:gone' } },
    { channel: 'manual', actor: { id: 'user:user_a1' } },
  ];
  const { result } = renderHook(() => useAppNames(edits, 'proj_1'));
  await waitFor(() => expect(result.current).toEqual(['Claude', 'an AI app']));
  expect(renderHook(() => useAppNames(undefined, 'proj_1')).result.current).toEqual([]);
});
