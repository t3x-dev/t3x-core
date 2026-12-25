import { useLayoutEffect, useRef } from 'react';

// Session-only view state, scoped to the exact query or revision. Do not
// serialize the inspected content or turn a private selection into a URL.
interface Position {
  scroll: [number, number][];
  expanded: Map<string, boolean>;
}
const positions = new Map<string, Position>();

export function useHistoryPosition(address: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!address || !root) return;
    const panes = [root, ...root.querySelectorAll<HTMLElement>('[data-history-scroll]')];
    const previous = positions.get(address);
    const rows = new Map<string, HTMLDetailsElement>();
    function rememberRow(row: HTMLDetailsElement) {
      const key = row.dataset.changeId!;
      rows.set(key, row);
      const open = previous?.expanded.get(key);
      // An explicit request made after arrival takes priority over a saved collapse.
      if (open !== undefined && !row.hasAttribute('data-open-requested')) row.open = open;
    }
    const selector = 'details[data-change-id]';
    root.querySelectorAll<HTMLDetailsElement>(selector).forEach(rememberRow);
    if (previous) {
      panes.forEach((pane, index) => {
        const point = previous.scroll[index];
        if (point) [pane.scrollTop, pane.scrollLeft] = point;
      });
    } else {
      root.scrollTop = 0;
      root
        .querySelector<HTMLElement>('[data-focused-change]')
        ?.scrollIntoView?.({ block: 'nearest' });
    }
    // Schema and action archives can arrive after the content diff. Apply
    // saved choices only to newly mounted rows, leaving other defaults intact.
    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node instanceof HTMLDetailsElement && node.matches(selector)) rememberRow(node);
          node.querySelectorAll<HTMLDetailsElement>(selector).forEach(rememberRow);
        }
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      positions.delete(address);
      positions.set(address, {
        scroll: panes.map((pane) => [pane.scrollTop, pane.scrollLeft]),
        expanded: new Map([...rows].map(([key, row]) => [key, row.open])),
      });
      if (positions.size > 24) positions.delete(positions.keys().next().value!);
    };
  }, [address]);
  return ref;
}
