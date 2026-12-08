'use client';
import { useEffect, useRef } from 'react';

type Section = {
  data?: { items: unknown[]; has_more: boolean };
  error?: string;
  moreError?: string;
  morePending: boolean;
  loadMore: () => Promise<void>;
};
type Position = {
  scope: string;
  counts: Record<string, number>;
  top: number;
  focused?: { key: string; offset: number };
};
const storageKey = 't3x.explore.browse-position.v1';

/** Keep only the tab's paging depth and reading position. Re-read all rows under current access. */
export function useBrowseReturn(scope: string | null, sections: Record<string, Section>) {
  const scroller = useRef<HTMLElement>(null);
  const pending = useRef<Position | null>(null);
  useEffect(() => {
    pending.current = null;
    if (!scope) return;
    try {
      const stored: Position | null = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
      if (stored?.scope === scope && stored.counts && Number.isFinite(stored.top)) {
        pending.current = stored;
      } else {
        sessionStorage.removeItem(storageKey);
      }
    } catch {
      // An unavailable tab store still allows ordinary browsing.
    }
  }, [scope]);

  useEffect(() => {
    const position = pending.current;
    if (!position || !scroller.current) return;
    let ready = true;
    for (const [name, section] of Object.entries(sections)) {
      const count = position.counts[name];
      if (!Number.isSafeInteger(count) || count <= 0) continue;
      if (!section.data) {
        ready = false;
      } else if (section.data.items.length < count && section.data.has_more) {
        ready = false;
        if (!section.morePending && !section.error && !section.moreError) void section.loadMore();
      }
    }
    if (ready) {
      scroller.current.scrollTop = position.top;
      const focused = position.focused;
      if (focused) {
        const control = Array.from(
          scroller.current.querySelectorAll<HTMLElement>('[data-browse-focus]')
        ).find((element) => element.dataset.browseFocus === focused.key);
        if (control) {
          scroller.current.scrollTop += control.getBoundingClientRect().top - focused.offset;
          control.focus({ preventScroll: true });
        }
      }
      pending.current = null;
    }
  });

  function remember() {
    if (!scope || !scroller.current) return;
    const counts = Object.fromEntries(
      Object.entries(sections).map(([name, section]) => [name, section.data?.items.length ?? 0])
    );
    const control = document.activeElement;
    const focused =
      control instanceof HTMLElement &&
      control.dataset.browseFocus &&
      scroller.current.contains(control)
        ? { key: control.dataset.browseFocus, offset: control.getBoundingClientRect().top }
        : undefined;
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ scope, counts, top: scroller.current.scrollTop, focused })
      );
    } catch {
      // Opening the selected detail must still work without storage.
    }
  }
  return { scroller, remember };
}
