import { type SetStateAction, useCallback, useMemo, useRef } from 'react';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { getSessionUserId, subscribeSessionUser } from '@/infrastructure/session';
import {
  readWorkspaceChatDraft,
  type WorkspaceChatDraft,
  writeWorkspaceChatDraft,
} from '@/infrastructure/workspaceChatDraftStorage';

export interface SourceThreadSession {
  key: string;
  userId: string | null;
  stores: Map<string, StoreApi<{ value: unknown }>>;
  draft: WorkspaceChatDraft;
  ready: StoreApi<SessionLoadState>;
  lastWrite?: Promise<void>;
  forgotten?: boolean;
}

interface SessionLoadState {
  value: boolean;
  error?: string;
}

const workspaceSessions = new Map<string, SourceThreadSession>();
const ready = createStore<SessionLoadState>(() => ({ value: true }));
let currentTabId: string | undefined;
let watchingSession = false;
const persistedFields = new Set([
  'history.input',
  'compose.attachedImages',
  'compose.attachedFiles',
  'generation.pending',
]);

// A tab owns its composer and outbox. Two tabs may independently compose in the same conversation.
function sessionKey(
  userId: string | null,
  projectId: string,
  workspaceId: string,
  conversationId?: string,
  draftKey?: string
) {
  const name = 't3x-workspace-chat-tab';
  if (!currentTabId) {
    try {
      currentTabId = sessionStorage.getItem(name) ?? crypto.randomUUID();
      sessionStorage.setItem(name, currentTabId);
    } catch {
      currentTabId ??= crypto.randomUUID();
    }
  }
  return JSON.stringify([
    currentTabId,
    userId,
    projectId,
    workspaceId,
    conversationId ?? null,
    conversationId ? null : (draftKey ?? null),
  ]);
}

function retireSession(key: string, session: SourceThreadSession) {
  session.forgotten = true;
  workspaceSessions.delete(key);
  sessionValue<{ current: AbortController | null }>(session, 'stream.controller')?.current?.abort();
}

function saveDraft(session: SourceThreadSession, previousKey?: string) {
  if (session.forgotten || typeof indexedDB === 'undefined') return;
  session.lastWrite = writeWorkspaceChatDraft(session.key, { ...session.draft }, previousKey);
  // The send path awaits this write before dispatching its durable command.
  void session.lastWrite.catch(() => {});
}

export function useWorkspaceAssistantSession(
  projectId: string,
  workspaceId: string | undefined,
  conversationId: string | undefined,
  draftKey?: string
) {
  const userId = useSessionUserId();
  return useMemo(() => {
    if (!workspaceId || typeof window === 'undefined') return undefined;
    if (!watchingSession) {
      watchingSession = true;
      subscribeSessionUser(() => {
        const current = getSessionUserId();
        for (const [key, session] of workspaceSessions) {
          if (session.userId !== current) retireSession(key, session);
        }
      });
    }
    const key = sessionKey(userId, projectId, workspaceId, conversationId, draftKey);
    const existing = workspaceSessions.get(key);
    if (existing) return existing;
    const persisted = typeof indexedDB !== 'undefined';
    const session: SourceThreadSession = {
      key,
      userId,
      stores: new Map(),
      draft: {},
      ready: createStore<SessionLoadState>(() => ({ value: !persisted })),
    };
    workspaceSessions.set(key, session);
    if (persisted) {
      void readWorkspaceChatDraft(key)
        .then((saved) => {
          if (session.forgotten) return;
          const entered = Object.keys(session.draft).length > 0;
          for (const [field, value] of Object.entries(saved ?? {})) {
            if (!(field in session.draft)) {
              session.draft[field] = value;
              session.stores.get(field)?.setState({ value });
            }
          }
          session.ready.setState({ value: true });
          if (entered) saveDraft(session);
        })
        .catch(() =>
          session.ready.setState({
            value: false,
            error: 'Could not open the saved chat draft. Reload this page to retry.',
          })
        );
    }
    return session;
  }, [userId, projectId, workspaceId, conversationId, draftKey]);
}

export function useWorkspaceSessionLoadState(session?: SourceThreadSession) {
  return useStore(session?.ready ?? ready);
}

export function bindCreatedConversation(
  projectId: string,
  workspaceId: string,
  conversationId: string,
  session: SourceThreadSession
) {
  if (workspaceSessions.get(session.key) !== session) return;
  const previousKey = session.key;
  workspaceSessions.delete(previousKey);
  session.key = sessionKey(session.userId, projectId, workspaceId, conversationId);
  workspaceSessions.set(session.key, session);
  saveDraft(session, previousKey);
}

export function workspaceChatDraftHasWork(
  projectId: string,
  workspaceId: string,
  draftKey: string
) {
  const session = workspaceSessions.get(
    sessionKey(getSessionUserId(), projectId, workspaceId, undefined, draftKey)
  );
  if (!session?.ready.getState().value) return true;
  return Object.keys(session.draft).length > 0 || Boolean(sessionValue(session, 'stream.running'));
}

// The composer can continue in the background after switching conversations.
// Do not delete an in-flight turn or an outbox record waiting for a receipt.
export function workspaceChatHasPendingSend(
  projectId: string,
  workspaceId: string,
  target: { kind: 'conversation' | 'draft'; id: string }
) {
  const key =
    target.kind === 'conversation'
      ? sessionKey(getSessionUserId(), projectId, workspaceId, target.id)
      : sessionKey(getSessionUserId(), projectId, workspaceId, undefined, target.id);
  const session = workspaceSessions.get(key);
  return (
    !!session &&
    (!session.ready.getState().value ||
      !!session.draft['generation.pending'] ||
      !!sessionValue(session, 'stream.running') ||
      !!sessionValue(session, 'compose.preparingMessage') ||
      !!sessionValue(session, 'shell.readingImages'))
  );
}

export function useWorkspaceChatDraftSummary(
  projectId: string,
  workspaceId: string,
  draftKey: string
) {
  const session = useWorkspaceAssistantSession(projectId, workspaceId, undefined, draftKey);
  const loaded = useWorkspaceSessionLoadState(session);
  const [input] = useSourceThreadSessionState(session, 'history.input', '');
  const [pending] = useSourceThreadSessionState<{ text: string } | null>(
    session,
    'generation.pending',
    null
  );
  const [running] = useSourceThreadSessionState(session, 'stream.running', false);
  const [preparing] = useSourceThreadSessionState<unknown>(
    session,
    'compose.preparingMessage',
    null
  );
  const [files] = useSourceThreadSessionState<File[]>(session, 'compose.attachedFiles', []);
  const [images] = useSourceThreadSessionState<unknown[]>(session, 'compose.attachedImages', []);
  const text =
    input.trim() ||
    pending?.text ||
    files[0]?.name ||
    (images.length ? 'Attached image' : undefined);
  return {
    title: text?.trim().split('\n')[0]?.slice(0, 64),
    sending: !loaded.value || Boolean(pending || running || preparing),
  };
}

function forgetSession(key: string) {
  const session = workspaceSessions.get(key);
  if (session) retireSession(key, session);
  if (typeof indexedDB !== 'undefined') void writeWorkspaceChatDraft(key, {}).catch(() => {});
}

export function forgetWorkspaceChatDraft(projectId: string, workspaceId: string, draftKey: string) {
  forgetSession(sessionKey(getSessionUserId(), projectId, workspaceId, undefined, draftKey));
}

export function forgetWorkspaceConversation(
  projectId: string,
  workspaceId: string,
  conversationId: string
) {
  forgetSession(sessionKey(getSessionUserId(), projectId, workspaceId, conversationId));
}

export function sessionValue<T>(session: SourceThreadSession | undefined, key: string) {
  return session?.stores.get(key)?.getState().value as T | undefined;
}

/** useState semantics, with setters that remain live after the view unmounts. */
export function useSourceThreadSessionState<T>(
  session: SourceThreadSession | undefined,
  key: string,
  initial: T | (() => T)
) {
  const initializer = useRef(initial);
  initializer.current = initial;
  const store = useMemo(() => {
    const existing = session?.stores.get(key);
    if (existing) return existing;
    const value = session?.draft[key] ?? initializer.current;
    const created = createStore<{ value: unknown }>(() => ({
      value: typeof value === 'function' ? (value as () => T)() : value,
    }));
    session?.stores.set(key, created);
    return created;
  }, [session, key]);
  const value = useStore(store, (state) => state.value) as T;
  const setValue = useCallback(
    (next: SetStateAction<T>) => {
      const value =
        typeof next === 'function'
          ? (next as (previous: T) => T)(store.getState().value as T)
          : next;
      store.setState({ value });
      if (session && persistedFields.has(key)) {
        if (value == null || value === '' || (Array.isArray(value) && value.length === 0))
          delete session.draft[key];
        else session.draft[key] = value;
        // Until the saved draft is read, a write could replace it. Opening it saves this value.
        if (session.ready.getState().value) saveDraft(session);
      }
    },
    [store, session, key]
  );
  return [value, setValue] as const;
}

export function useSourceThreadSessionRef<T>(
  session: SourceThreadSession | undefined,
  key: string,
  initial: T
) {
  return useSourceThreadSessionState(session, key, () => ({ current: initial }))[0];
}
