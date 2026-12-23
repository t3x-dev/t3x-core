import { useLayoutEffect, useRef } from 'react';

// Session-only view state, scoped to the exact query or revision. Do not
// serialize the inspected content or turn a private selection into a URL.
interface Position {
  scroll: [number, number][];
  expanded: Set<string>;
}
const positions = new Map<string, Position>();

export function useHistoryPosition(address: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!address || !root) return;
    const panes = [root, ...root.querySelectorAll<HTMLElement>('[data-history-scroll]')];
    const rows = Array.from(root.querySelectorAll<HTMLDetailsElement>('details[data-change-id]'));
    const previous = positions.get(address);
    if (previous) {
      for (const row of rows) row.open = previous.expanded.has(row.dataset.changeId!);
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
    return () => {
      positions.delete(address);
      positions.set(address, {
        scroll: panes.map((pane) => [pane.scrollTop, pane.scrollLeft]),
        expanded: new Set(rows.filter((row) => row.open).map((row) => row.dataset.changeId!)),
      });
      if (positions.size > 24) positions.delete(positions.keys().next().value!);
    };
  }, [address]);
  return ref;
}
