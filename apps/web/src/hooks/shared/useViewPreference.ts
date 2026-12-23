'use client';

import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { getSessionUserId, subscribeSessionUser } from '@/infrastructure/session';

type Choice = string | number | boolean;
type Scope = 'user' | { namespaceId: string } | { projectId: string; workspaceId?: string };

interface Preference<T extends Choice> {
  key: string;
  scope?: Scope;
  options: readonly T[];
  defaultValue: NoInfer<T>;
  /** A field link or an existing reading position can override the opening view. */
  initialValue?: NoInfer<T>;
}

function storageKey(key: string, scope: Scope, user: string | null) {
  const ids =
    scope === 'user'
      ? []
      : 'namespaceId' in scope
        ? ['namespace', scope.namespaceId]
        : scope.workspaceId === undefined
          ? [scope.projectId]
          : [scope.projectId, scope.workspaceId];
  // Preserve existing local/no-auth keys. A signed-in user never inherits them.
  return user === null
    ? [key, ...ids.map(encodeURIComponent)].join(':')
    : 't3x.preference:' + JSON.stringify([user, key, ...ids]);
}

function read(key: string | undefined, initial?: Choice) {
  let stored: string | null = null;
  try {
    if (key) stored = window.localStorage.getItem(key);
  } catch {
    // A blocked store must leave the control usable.
  }
  return { key, stored, shown: initial };
}

function useChoiceStorage<T extends Choice>(name: string, scope: Scope, initialValue?: T) {
  // During hydration don't read a guest preference before the account is known.
  const user = useSyncExternalStore(subscribeSessionUser, getSessionUserId, () => undefined);
  const key = user === undefined ? undefined : storageKey(name, scope, user);
  const [saved, setState] = useState(() => read(key, initialValue));
  const state = saved.key === key ? saved : read(key, initialValue);
  if (saved !== state) setState(state);

  const select = useCallback(
    (value: T) => {
      const stored = String(value);
      setState({ key, stored, shown: undefined });
      try {
        if (key) window.localStorage.setItem(key, stored);
      } catch {
        // Keep the choice for this instance even if persistence fails.
      }
    },
    [key]
  );
  const show = useCallback((shown?: T) => {
    setState((previous) => (previous.shown === shown ? previous : { ...previous, shown }));
  }, []);

  return { state, select, show, ready: key !== undefined };
}

/**
 * Restore a presentation choice when its owner opens. Other mounted readers keep
 * their own selection. Only select() writes. show() is for temporary navigation.
 */
export function useViewPreference<const T extends Choice>({
  key: name,
  scope = 'user',
  options,
  defaultValue,
  initialValue,
}: Preference<T>) {
  const { state, select, show, ready } = useChoiceStorage<T>(name, scope, initialValue);
  // Resolve against today's options, including lists that arrive asynchronously.
  const stored = options.find((option) => String(option) === state.stored);
  const shown = options.find((option) => option === state.shown);
  return {
    value: shown ?? stored ?? defaultValue,
    select,
    show,
    hasPreference: stored !== undefined,
    ready,
  };
}

/** Only for multi-select filters. Never persist a set of pending edits or decisions. */
export function useFilterSelection({ key, scope = 'user' }: { key: string; scope?: Scope }) {
  const { state, select } = useChoiceStorage<string>(key, scope);
  const value = useMemo((): string[] => {
    try {
      const values: unknown = JSON.parse(state.stored ?? '[]');
      if (
        Array.isArray(values) &&
        values.every((item) => typeof item === 'string' && item.trim())
      ) {
        return [...new Set<string>(values)];
      }
    } catch {
      // Discard malformed filters.
    }
    return [];
  }, [state.stored]);
  const choose = useCallback((items: string[]) => select(JSON.stringify(items)), [select]);
  return { value, select: choose };
}
