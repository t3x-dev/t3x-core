import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { workspaceChatDraftHasWork } from '@/hooks/sourceThreads/sourceThreadSession';

export interface ChatDraftFolder {
  id: string;
  name: string;
}

export interface WorkspaceChatDraft {
  key: string;
  folder?: ChatDraftFolder;
}

type Selection = { kind: 'conversation' | 'draft'; id: string };
interface Navigation {
  drafts: WorkspaceChatDraft[];
  selected?: Selection;
  lastConversationId?: string;
}

const changed = 't3x:workspace-chat-navigation';
const fallback = new Map<string, string>();
const empty: Navigation = { drafts: [] };

function read(key: string) {
  try {
    return fallback.get(key) ?? sessionStorage.getItem(key);
  } catch {
    return fallback.get(key) ?? null;
  }
}

function decode(value: string | null): Navigation {
  if (!value) return empty;
  try {
    const parsed = JSON.parse(value) as Navigation;
    if (!Array.isArray(parsed?.drafts)) return empty;
    const drafts = parsed.drafts.filter(
      (draft) =>
        typeof draft?.key === 'string' &&
        draft.key &&
        (!draft.folder ||
          (typeof draft.folder.id === 'string' && typeof draft.folder.name === 'string'))
    );
    const selected = parsed.selected;
    if (
      typeof selected?.id === 'string' &&
      selected.id &&
      (selected.kind === 'conversation' ||
        (selected.kind === 'draft' && drafts.some((draft) => draft.key === selected.id)))
    )
      return {
        drafts,
        selected,
        lastConversationId:
          typeof parsed.lastConversationId === 'string' ? parsed.lastConversationId : undefined,
      };
    return { drafts };
  } catch {
    // Ignore a broken tab preference and open the normal initial view.
  }
  return empty;
}

function subscribe(notify: () => void) {
  window.addEventListener(changed, notify);
  return () => window.removeEventListener(changed, notify);
}

// The tab owns its selection. Reading the latest snapshot on every update also
// lets an offscreen first-send receipt bind its draft without stealing focus.
export function useWorkspaceChatNavigation(projectId: string, workspaceId: string) {
  const userId = useSessionUserId();
  const key = `t3x-chat-navigation:${JSON.stringify([userId, projectId, workspaceId])}`;
  const initialDraftKey = useMemo(
    () => (typeof window === 'undefined' ? 'initial' : crypto.randomUUID()),
    [key]
  );
  const snapshot = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null
  );
  const state = useMemo(() => decode(snapshot), [snapshot]);
  const update = useCallback(
    (change: (current: Navigation) => Navigation) => {
      const previous = decode(read(key));
      const next = change(previous);
      if (next === previous) return;
      const lastConversationId =
        next.selected?.kind === 'conversation'
          ? next.selected.id
          : previous.selected?.kind === 'conversation'
            ? previous.selected.id
            : previous.lastConversationId;
      const serialized = JSON.stringify({ ...next, lastConversationId });
      try {
        sessionStorage.setItem(key, serialized);
        fallback.delete(key);
      } catch {
        fallback.set(key, serialized);
      }
      window.dispatchEvent(new Event(changed));
    },
    [key]
  );

  const openDraft = useCallback(
    (folder?: ChatDraftFolder) => {
      update((current) => {
        const existing = current.drafts.find(
          (draft) =>
            draft.folder?.id === folder?.id &&
            !workspaceChatDraftHasWork(projectId, workspaceId, draft.key)
        );
        const draft = existing ?? { key: crypto.randomUUID(), folder };
        return {
          drafts: existing ? current.drafts : [...current.drafts, draft],
          selected: { kind: 'draft', id: draft.key },
        };
      });
    },
    [projectId, workspaceId, update]
  );

  const initialize = useCallback(
    (firstId?: string) => {
      update((current) => {
        if (current.selected) return current;
        if (firstId) return { ...current, selected: { kind: 'conversation', id: firstId } };
        const draft = current.drafts[0] ?? { key: initialDraftKey };
        return {
          drafts: current.drafts.length ? current.drafts : [draft],
          selected: { kind: 'draft', id: draft.key },
        };
      });
    },
    [initialDraftKey, update]
  );

  const bindDraft = useCallback(
    (draftKey: string, id: string) => {
      update((current) => ({
        drafts: current.drafts.filter((draft) => draft.key !== draftKey),
        selected:
          !current.selected ||
          (current.selected.kind === 'draft' && current.selected.id === draftKey)
            ? { kind: 'conversation', id }
            : current.selected,
      }));
    },
    [update]
  );

  const select = useCallback(
    (selection: Selection) => {
      update((current) => ({ ...current, selected: selection }));
    },
    [update]
  );

  const forget = useCallback(
    (selection: Selection, nextConversationId?: string) => {
      update((current) => {
        const drafts =
          selection.kind === 'draft'
            ? current.drafts.filter((draft) => draft.key !== selection.id)
            : current.drafts;
        if (current.selected?.kind !== selection.kind || current.selected.id !== selection.id)
          return drafts === current.drafts ? current : { ...current, drafts };
        if (nextConversationId)
          return { drafts, selected: { kind: 'conversation', id: nextConversationId } };
        const nextDraft = drafts[0] ?? { key: crypto.randomUUID() };
        return {
          drafts: drafts.length ? drafts : [nextDraft],
          selected: { kind: 'draft', id: nextDraft.key },
        };
      });
    },
    [update]
  );

  const changeFolder = useCallback(
    (folderId: string, folder?: ChatDraftFolder) => {
      update((current) => ({
        ...current,
        drafts: current.drafts.map((draft) =>
          draft.folder?.id === folderId ? { ...draft, folder } : draft
        ),
      }));
    },
    [update]
  );

  const selected = state.selected;
  const draftKey =
    selected?.kind === 'draft' ? selected.id : selected ? undefined : initialDraftKey;
  return {
    scope: key,
    drafts: state.drafts,
    lastConversationId: state.lastConversationId,
    selected,
    draftKey,
    folder: state.drafts.find((draft) => draft.key === draftKey)?.folder,
    openDraft,
    select,
    bindDraft,
    forget,
    initialize,
    changeFolder,
  };
}
