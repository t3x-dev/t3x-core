import { useState } from 'react';

type Source = { message: string; reference?: string; label?: string };
type Trail = { source?: Source; parents: string[] };
type Conversation = { recent?: string; paths: Map<string, Trail> };

// Keep return paths separate from persistent tool addresses. Closing a tab
// invalidates it as a destination even if that id is later opened again.
export function useResultTrail(thread: string, active: string | null) {
  const [threads, setThreads] = useState(new Map<string, Conversation>());
  const conversation = threads.get(thread);
  const path = active ? conversation?.paths.get(active) : undefined;
  function visit(id: string, via?: HTMLButtonElement | 'detail' | Source) {
    const previous = active;
    const source =
      via instanceof HTMLButtonElement
        ? via.closest<HTMLElement>('[data-workspace-message]')?.dataset.workspaceMessage
        : undefined;
    const direct =
      via instanceof HTMLButtonElement
        ? source
          ? {
              message: source,
              reference: via.dataset.workspaceReference,
              label: via.textContent ?? undefined,
            }
          : undefined
        : via;
    setThreads((current) => {
      const paths = new Map(current.get(thread)?.paths);
      if (direct === 'detail' && previous && previous !== id) {
        const from = paths.get(previous);
        const parents = [...(from?.parents ?? []), previous];
        const cycle = parents.indexOf(id);
        paths.set(id, {
          source: from?.source,
          parents: cycle < 0 ? parents : parents.slice(0, cycle),
        });
      } else if (direct && direct !== 'detail') {
        paths.set(id, { source: direct, parents: [] });
      }
      return new Map(current).set(thread, { recent: id, paths });
    });
  }
  function close(id: string) {
    setThreads((current) => {
      const next = new Map<string, Conversation>();
      for (const [key, previous] of current) {
        const paths = new Map(previous.paths);
        paths.delete(id);
        for (const [tool, trace] of paths) {
          if (trace.parents.includes(id))
            paths.set(tool, { ...trace, parents: trace.parents.filter((parent) => parent !== id) });
        }
        const recent =
          previous.recent === id ? previous.paths.get(id)?.parents.at(-1) : previous.recent;
        if (paths.size || recent) next.set(key, { recent, paths });
      }
      return next;
    });
  }
  return {
    visit,
    close,
    source: path?.source,
    parent: path?.parents.at(-1),
    recent: conversation?.recent,
  };
}

export function focusSource(chat: HTMLElement | null, source?: Source, scroll = false) {
  if (!chat || !source) return false;
  const message = Array.from(chat.querySelectorAll<HTMLElement>('[data-workspace-message]')).find(
    (node) => node.dataset.workspaceMessage === source.message && !node.closest('[hidden]')
  );
  const history = message?.closest('[role="log"]');
  if (!message || !history) return false;
  const button = Array.from(message.querySelectorAll('button')).find(
    (item) =>
      item.dataset.workspaceReference === source.reference &&
      item.textContent === source.label &&
      !item.disabled
  );
  const target = button ?? message;
  const bounds = history.getBoundingClientRect();
  const item = target.getBoundingClientRect();
  if (scroll) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  else if (item.top < bounds.top || item.bottom > bounds.bottom) return false;
  target.focus({ preventScroll: true });
  return true;
}
