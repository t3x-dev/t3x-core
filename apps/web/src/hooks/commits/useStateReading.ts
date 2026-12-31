'use client';

import { useEffect, useMemo } from 'react';

type CodeReading = {
  mode: 'yaml' | 'json' | 'raw';
  query: string;
  searchOpen: boolean;
  wrapLines: boolean;
  activeMatch: number;
  top: number;
  left: number;
};
type Reading = {
  scope: string;
  positions: Partial<Record<'overview' | 'structure' | 'code', number>>;
  fieldHistory?: { path: string; revision?: string; scanned?: number; scroll?: number };
  tree?: {
    selected: string | null;
    /** The file on show. Null shows all of them. Left out until the person chose. */
    file?: string | null;
    expanded: Record<string, boolean>;
    query: string;
  };
  code?: CodeReading;
};

// A return link creates a new history entry. Retain only the most recent same-tab
// handoff in memory. Neither the link nor local preferences contain search text.
let returning: { href: string; reading: Reading } | undefined;

// Saving moves the page to its next commit. The person stays at the same place.
let carried: Reading | undefined;

export function useStateReading(project: string, branch: string, digest?: string) {
  const scope = JSON.stringify([project, branch, digest]);
  useEffect(() => {
    if (digest) returning = undefined;
  }, [scope, digest]);
  return useMemo(() => {
    if (!digest || typeof window === 'undefined') return undefined;
    const { pathname, search } = window.location;
    const entry: Reading | undefined = window.history.state?.t3xStateReading;
    const saved =
      returning?.href === pathname + search && returning.reading.scope === scope
        ? returning.reading
        : entry?.scope !== scope && carried?.scope === scope
          ? carried
          : entry;
    const reading: Reading =
      saved?.scope === scope && saved.positions
        ? { ...saved, positions: { ...saved.positions } }
        : { scope, positions: {} };
    return {
      state: reading,
      save() {
        if (window.location.pathname !== pathname) return;
        try {
          window.history.replaceState({ ...window.history.state, t3xStateReading: reading }, '');
        } catch {
          // A browser history quota must never prevent inspection.
        }
      },
      continueAt(next: string) {
        carried = {
          ...reading,
          scope: JSON.stringify([project, branch, next]),
          fieldHistory: undefined,
        };
      },
      rememberReturn(href: string) {
        const url = new URL(href, window.location.href);
        const destination = url.searchParams.get('returnTo');
        if (url.origin === window.location.origin && destination) {
          this.save();
          returning = { href: destination, reading };
        }
      },
    };
  }, [scope, project, branch, digest]);
}

export type StateReading = NonNullable<ReturnType<typeof useStateReading>>;
