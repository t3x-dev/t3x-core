// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useSourceThreadSessionState,
  useWorkspaceAssistantSession,
} from '@/hooks/sourceThreads/sourceThreadSession';
import { useSourceThreadGeneration } from '@/hooks/sourceThreads/useSourceThreadGeneration';
import { ApiError } from '@/infrastructure/core';
import type { WorkspaceAssistantEvent } from '@/infrastructure/workspaceAssistant';
import { useChatStore } from '@/store/chatStore';

const mocks = vi.hoisted(() => ({
  listTurns: vi.fn(),
  appendTurn: vi.fn(),
  saveMessage: vi.fn(),
  upload: vi.fn(),
  update: vi.fn(),
  complete: vi.fn(),
  stream: vi.fn(),
  recover: vi.fn(),
  workspace: vi.fn(),
  readDraft: vi.fn(),
  writeDraft: vi.fn(),
}));
vi.mock('@/infrastructure/workspaceChatDraftStorage', () => ({
  readWorkspaceChatDraft: mocks.readDraft,
  writeWorkspaceChatDraft: mocks.writeDraft,
}));
vi.mock('@/infrastructure/sourceThreads', () => ({
  sourceThreadApi: {
    listTurns: mocks.listTurns,
    appendTurn: mocks.appendTurn,
    update: mocks.update,
  },
  isSourceThreadRequestAborted: () => false,
}));
vi.mock('@/infrastructure/workspaceChatMessages', () => ({
  saveWorkspaceChatMessage: mocks.saveMessage,
}));
vi.mock('@/infrastructure/materials', () => ({ uploadDocumentMaterial: mocks.upload }));
vi.mock('@/infrastructure/generation', () => ({
  generationApi: { complete: mocks.complete },
}));
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({ workspaces: { get: mocks.workspace } }),
}));
vi.mock('@/infrastructure/workspaceAssistant', () => ({
  streamWorkspaceAssistant: mocks.stream,
  recoverWorkspaceAssistantOperation: mocks.recover,
}));
vi.mock('@/hooks/conversations/syncSavedTurnIntoWorkspace', () => ({
  syncSavedTurnIntoWorkspace: vi.fn(),
}));

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

let sequence = 0;
function options() {
  return {
    projectId: 'project',
    conversationId: `conversation-${++sequence}`,
    title: 'Draft discussion',
    workspaceAssistant: {
      workspaceId: `workspace-${sequence}`,
      workspaceRevision: 7,
      sourceMaterialIds: [],
      onCandidate: vi.fn(),
    },
  };
}

function streamRun() {
  const text = deferred();
  const finish = deferred();
  let signal: AbortSignal;
  mocks.stream.mockImplementation(async function* (
    _project: string,
    _context: unknown,
    _turn: unknown,
    request: { signal: AbortSignal }
  ): AsyncGenerator<WorkspaceAssistantEvent> {
    signal = request.signal;
    yield { type: 'context' };
    yield {
      type: 'operation',
      operationId: 'operation',
      name: 'requestProposal',
      status: 'started',
    };
    await text.promise;
    yield { type: 'text', content: 'Updating the selected field' };
    await finish.promise;
    yield {
      type: 'operation',
      operationId: 'operation',
      name: 'requestProposal',
      status: 'completed',
      result: { transitionId: 'candidate', warnings: ['Skipped one item: bad path'] },
    };
    yield { type: 'done', turnHash: 'assistant-turn', content: 'Updating the selected field' };
  });
  return { text, finish, signal: () => signal };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.stream.mockReset();
  mocks.listTurns.mockResolvedValue({ turns: [] });
  mocks.saveMessage.mockImplementation(async (_project, _workspace, command) => ({
    turn_hash: 'user-turn',
    conversation_id: command.conversation_id ?? 'fresh',
    workspace_revision: 8,
  }));
  mocks.update.mockImplementation(async (_conversationId: string, input: { title: string }) => ({
    title: input.title,
  }));
  mocks.complete.mockResolvedValue({ content: 'Change workspace owner' });
  mocks.recover.mockResolvedValue({ status: 'unknown' });
  mocks.workspace.mockResolvedValue({ workspace: { revision: 7 } });
  useChatStore.setState({ activeConversationId: null, conversationTitle: null, refreshKey: 0 });
});
afterEach(cleanup);
afterEach(() => vi.unstubAllGlobals());

it('can open a composer when browser tab storage is blocked', async () => {
  vi.stubGlobal('sessionStorage', {
    getItem: () => {
      throw new DOMException('Storage blocked', 'SecurityError');
    },
  });
  const initial = options();
  const view = renderHook(() => useSourceThreadGeneration(initial));
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  act(() => view.result.current.setInput('Keep writing'));
  expect(view.result.current.input).toBe('Keep writing');
});

it('never overwrites an unhydrated outbox when a saved draft cannot be read', async () => {
  vi.stubGlobal('indexedDB', {});
  const saved = deferred();
  mocks.readDraft.mockReturnValueOnce(saved.promise);
  const initial = options();
  const view = renderHook(() => useSourceThreadGeneration(initial));
  expect(view.result.current.isLoading).toBe(true);
  await act(async () => {
    view.result.current.sendMessage('A different request');
    saved.reject(new Error('Unavailable'));
  });
  expect(view.result.current.error).toContain('Could not open the saved chat draft');
  expect(mocks.writeDraft).not.toHaveBeenCalled();
  expect(mocks.saveMessage).not.toHaveBeenCalled();
});

describe('Workspace assistant route lifetime', () => {
  it.each([
    false,
    true,
  ])('delivers the candidate before the reply with previewOnly=%s', async (previewOnly) => {
    const reply = deferred();
    mocks.stream.mockImplementation(async function* (): AsyncGenerator<WorkspaceAssistantEvent> {
      yield {
        type: 'operation',
        operationId: 'operation',
        name: 'requestProposal',
        status: 'started',
      };
      yield {
        type: 'operation',
        operationId: 'operation',
        name: 'requestProposal',
        status: 'completed',
        result: { kind: 'content', transitionId: 'candidate', previewOnly },
      };
      yield { type: 'proposal_ready', transitionId: 'candidate' };
      await reply.promise;
      yield { type: 'proposal_ready', transitionId: 'candidate' };
      yield { type: 'done', turnHash: 'assistant-turn', content: 'I proposed updating the title.' };
    });
    const initial = options();
    const view = renderHook(() => useSourceThreadGeneration(initial));
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));

    let sending: Promise<void> | undefined;
    await act(async () => {
      sending = Promise.resolve(view.result.current.sendMessage('Update the title'));
    });
    expect(initial.workspaceAssistant.onCandidate).toHaveBeenCalledExactlyOnceWith(
      'candidate',
      'user-turn',
      ...(previewOnly ? [true] : [])
    );
    expect(view.result.current.workspaceActivity).toMatchObject({
      turnId: 'user-turn',
      phase: 'responding',
    });
    expect(view.result.current.messages.some((message) => message.role === 'assistant')).toBe(
      false
    );

    await act(async () => {
      reply.resolve();
      await sending;
    });
    expect(initial.workspaceAssistant.onCandidate).toHaveBeenCalledTimes(1);
    expect(view.result.current.messages.at(-1)).toMatchObject({
      id: 'assistant-turn',
      role: 'assistant',
      content: 'I proposed updating the title.',
    });
    expect(view.result.current.workspaceActivity).toMatchObject({
      turnId: 'user-turn',
      phase: 'complete',
    });
  });

  it('delivers a completed candidate once when the follow-up stream errors', async () => {
    mocks.stream.mockImplementation(async function* (): AsyncGenerator<WorkspaceAssistantEvent> {
      yield { type: 'context' };
      yield {
        type: 'operation',
        operationId: 'operation',
        name: 'requestProposal',
        status: 'started',
      };
      yield {
        type: 'operation',
        operationId: 'operation',
        name: 'requestProposal',
        status: 'completed',
        result: { transitionId: 'candidate' },
      };
      yield { type: 'error', message: 'follow-up failed' };
    });
    const initial = options();
    const view = renderHook(() => useSourceThreadGeneration(initial));
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    await act(async () => {
      await view.result.current.sendMessage('Generate a synthetic candidate');
    });
    expect(view.result.current.error).toContain('follow-up failed');
    expect(view.result.current.workspaceActivity?.operations[0]?.status).toBe('completed');
    expect(initial.workspaceAssistant.onCandidate).toHaveBeenCalledExactlyOnceWith(
      'candidate',
      'user-turn'
    );
    expect(mocks.recover).not.toHaveBeenCalled();
  });

  it('replaces a Workspace placeholder title after the first user message', async () => {
    mocks.stream.mockImplementation(async function* (): AsyncGenerator<WorkspaceAssistantEvent> {
      yield { type: 'context' };
      yield { type: 'done', turnHash: 'assistant-turn', content: 'Done' };
    });
    const initial = { ...options(), title: 'New conversation' };
    const view = renderHook(() => useSourceThreadGeneration(initial));
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));

    let request: unknown;
    act(() => {
      request = view.result.current.sendMessage('Please change the workspace owner to Alice');
    });

    await act(async () => {
      await request;
    });

    expect(mocks.update).toHaveBeenCalledWith(initial.conversationId, {
      title: 'Change workspace owner',
    });
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: expect.arrayContaining([
          expect.objectContaining({
            role: 'user',
            content: 'Please change the workspace owner to Alice',
          }),
        ]),
      })
    );
    expect(useChatStore.getState().refreshKey).toBe(1);
  });

  it('reattaches to generation and publishes once using the current view callback', async () => {
    const run = streamRun();
    const initial = options();
    const first = renderHook(() => useSourceThreadGeneration(initial));
    await waitFor(() => expect(first.result.current.isLoading).toBe(false));
    let request: unknown;
    act(() => {
      request = first.result.current.sendMessage('Change the number');
    });
    await waitFor(() => expect(first.result.current.workspaceActivity?.phase).toBe('generating'));
    first.unmount();

    const onCandidate = vi.fn();
    const restored = renderHook(() =>
      useSourceThreadGeneration({
        ...initial,
        workspaceAssistant: { ...initial.workspaceAssistant, onCandidate },
      })
    );
    expect(restored.result.current.isStreaming).toBe(true);
    expect(restored.result.current.workspaceActivity?.operations[0]?.status).toBe('started');
    expect(restored.result.current.messages).toEqual([
      expect.objectContaining({ id: 'user-turn' }),
    ]);
    expect(mocks.listTurns).toHaveBeenCalledTimes(1);
    act(() => {
      restored.result.current.sendMessage('Do not start a duplicate');
    });
    expect(mocks.saveMessage).toHaveBeenCalledTimes(1);

    act(() => run.text.resolve());
    await waitFor(() =>
      expect(restored.result.current.streamingContent).toBe('Updating the selected field')
    );
    await act(async () => {
      run.finish.resolve();
      await request;
    });
    expect(restored.result.current.isStreaming).toBe(false);
    expect(restored.result.current.messages).toHaveLength(2);
    expect(restored.result.current.messages[1]?.id).toBe('assistant-turn');
    expect(restored.result.current.messages[1]?.rings).toMatchObject({
      workspace_assistant: {
        operations: [
          {
            name: 'requestProposal',
            operationId: 'operation',
            result: { transitionId: 'candidate' },
          },
        ],
      },
    });
    expect(restored.result.current.workspaceActivity?.turnId).toBe('assistant-turn');
    expect(onCandidate).toHaveBeenCalledExactlyOnceWith('candidate', 'assistant-turn');
    expect(restored.result.current.warning).toBe('Skipped one item: bad path');
    expect(initial.workspaceAssistant.onCandidate).not.toHaveBeenCalled();
    expect(mocks.stream).toHaveBeenCalledTimes(1);
  });

  it('keeps text updates and completion while the view is absent', async () => {
    const run = streamRun();
    const initial = options();
    const first = renderHook(() => useSourceThreadGeneration(initial));
    await waitFor(() => expect(first.result.current.isLoading).toBe(false));
    let request: unknown;
    act(() => {
      request = first.result.current.sendMessage('Change the number');
    });
    await waitFor(() => expect(first.result.current.workspaceActivity?.phase).toBe('generating'));
    first.unmount();
    await act(async () => {
      run.text.resolve();
      run.finish.resolve();
      await request;
    });
    // A failed history refresh must not erase the response received offscreen.
    mocks.listTurns.mockRejectedValueOnce(new Error('Offline'));
    const restored = renderHook(() => useSourceThreadGeneration(initial));
    await waitFor(() => expect(restored.result.current.isLoading).toBe(false));
    expect(restored.result.current.workspaceActivity?.phase).toBe('complete');
    expect(restored.result.current.messages[1]?.content).toBe('Updating the selected field');
    expect(restored.result.current.isStreaming).toBe(false);
    expect(initial.workspaceAssistant.onCandidate).toHaveBeenCalledTimes(1);
  });

  it('isolates Workspaces and projects, and reconnects the stop button to the original request', async () => {
    const run = streamRun();
    const initial = options();
    const view = renderHook((props) => useSourceThreadGeneration(props), { initialProps: initial });
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    let request: unknown;
    act(() => {
      request = view.result.current.sendMessage('Change the number');
    });
    await waitFor(() => expect(view.result.current.workspaceActivity?.phase).toBe('generating'));
    view.rerender({
      ...initial,
      workspaceAssistant: { ...initial.workspaceAssistant, workspaceId: 'other' },
    });
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    expect(view.result.current.isStreaming).toBe(false);
    expect(view.result.current.workspaceActivity).toBeNull();
    expect(view.result.current.messages).toEqual([]);
    view.rerender({ ...initial, projectId: 'other-project' });
    expect(view.result.current.isStreaming).toBe(false);
    const delayedHistory = deferred<{ turns: never[] }>();
    mocks.listTurns.mockReturnValueOnce(delayedHistory.promise);
    view.rerender({ ...initial, conversationId: 'loading-conversation' });
    expect(view.result.current.isLoading).toBe(true);
    view.rerender(initial);
    expect(view.result.current.isLoading).toBe(false);
    expect(view.result.current.isStreaming).toBe(true);
    await act(async () => delayedHistory.resolve({ turns: [] }));
    expect(view.result.current.messages.at(-1)?.id).toBe('user-turn');
    act(() => view.result.current.stopGenerating());
    expect(run.signal().aborted).toBe(true);
    await act(async () => {
      run.text.reject(new DOMException('Stopped', 'AbortError'));
      await request;
    });
    expect(view.result.current.isStreaming).toBe(false);
    expect(view.result.current.workspaceActivity?.phase).toBe('error');
    expect(initial.workspaceAssistant.onCandidate).not.toHaveBeenCalled();
  });

  it('shows an error received while the route was unmounted', async () => {
    const run = streamRun();
    const initial = options();
    const first = renderHook(() => useSourceThreadGeneration(initial));
    await waitFor(() => expect(first.result.current.isLoading).toBe(false));
    let request: unknown;
    act(() => {
      request = first.result.current.sendMessage('Change the number');
    });
    await waitFor(() => expect(first.result.current.workspaceActivity?.phase).toBe('generating'));
    first.unmount();
    await act(async () => {
      run.text.reject(new Error('Connection lost'));
      await request;
    });
    const restored = renderHook(() => useSourceThreadGeneration(initial));
    await waitFor(() => expect(restored.result.current.isLoading).toBe(false));
    expect(restored.result.current.error).toContain('Connection lost');
    expect(restored.result.current.workspaceActivity?.phase).toBe('error');
    expect(restored.result.current.isStreaming).toBe(false);
  });

  it('can stop after remounting while the user turn is still being saved', async () => {
    const saved = deferred<{
      turn_hash: string;
      conversation_id: string;
      workspace_revision: number;
    }>();
    mocks.saveMessage.mockReturnValueOnce(saved.promise);
    const initial = options();
    const first = renderHook(() => useSourceThreadGeneration(initial));
    await waitFor(() => expect(first.result.current.isLoading).toBe(false));
    let request: unknown;
    act(() => {
      request = first.result.current.sendMessage('Change the number');
    });
    expect(first.result.current.workspaceActivity?.phase).toBe('saving');
    first.unmount();
    const restored = renderHook(() => useSourceThreadGeneration(initial));
    act(() => restored.result.current.stopGenerating());
    await act(async () => {
      saved.resolve({
        turn_hash: 'user-turn',
        conversation_id: initial.conversationId,
        workspace_revision: 8,
      });
      await request;
    });
    expect(mocks.stream).not.toHaveBeenCalled();
    expect(restored.result.current.isStreaming).toBe(false);
    expect(restored.result.current.workspaceActivity?.phase).toBe('error');
  });
});

it('preserves an unsent draft only when returning to its conversation', async () => {
  const initial = options();
  const first = renderHook(() => useSourceThreadGeneration(initial));
  await waitFor(() => expect(first.result.current.isLoading).toBe(false));
  act(() => first.result.current.setInput('Keep this unsent instruction'));
  first.unmount();
  const other = renderHook(() =>
    useSourceThreadGeneration({ ...initial, conversationId: 'other' })
  );
  await waitFor(() => expect(other.result.current.isLoading).toBe(false));
  expect(other.result.current.input).toBe('');
  act(() => other.result.current.setInput('For the other conversation'));
  other.unmount();

  const returned = renderHook(() => useSourceThreadGeneration(initial));
  await waitFor(() => expect(returned.result.current.input).toBe('Keep this unsent instruction'));
  expect(mocks.saveMessage).not.toHaveBeenCalled();
  expect(mocks.stream).not.toHaveBeenCalled();
});

it('keeps history, running work and Stop with the selected conversation', async () => {
  const initial = options();
  const run = streamRun();
  const first = renderHook(() => useSourceThreadGeneration(initial));
  await waitFor(() => expect(first.result.current.isLoading).toBe(false));
  let sending: unknown;
  act(() => {
    sending = first.result.current.sendMessage('Update the owner in A');
  });
  await waitFor(() => expect(first.result.current.workspaceActivity?.phase).toBe('generating'));
  first.unmount();

  mocks.listTurns.mockResolvedValueOnce({
    turns: [{ turn_hash: 'b-turn', role: 'user', content: 'History from B' }],
  });
  const otherOptions = {
    ...initial,
    conversationId: 'other',
    workspaceAssistant: { ...initial.workspaceAssistant, onCandidate: vi.fn() },
  };
  const other = renderHook(() => useSourceThreadGeneration(otherOptions));
  await waitFor(() => expect(other.result.current.messages.map((m) => m.id)).toEqual(['b-turn']));
  expect(other.result.current.isStreaming).toBe(false);
  expect(other.result.current.workspaceActivity).toBeNull();
  act(() => other.result.current.stopGenerating());
  expect(run.signal().aborted).toBe(false);
  const otherRun = streamRun();
  let otherSending: unknown;
  act(() => {
    otherSending = other.result.current.sendMessage('Question from B');
  });
  await waitFor(() => expect(other.result.current.workspaceActivity?.phase).toBe('generating'));
  expect(mocks.saveMessage).toHaveBeenLastCalledWith(
    initial.projectId,
    initial.workspaceAssistant.workspaceId,
    expect.objectContaining({ conversation_id: 'other', content: 'Question from B' })
  );
  act(() => other.result.current.stopGenerating());
  expect(otherRun.signal().aborted).toBe(true);
  expect(run.signal().aborted).toBe(false);
  await act(async () => {
    otherRun.text.reject(new DOMException('Stopped', 'AbortError'));
    await otherSending;
  });
  act(() => run.text.resolve());
  other.unmount();

  const returned = renderHook(() => useSourceThreadGeneration(initial));
  await waitFor(() =>
    expect(returned.result.current.streamingContent).toBe('Updating the selected field')
  );
  expect(returned.result.current.messages.map((m) => m.content)).toEqual(['Update the owner in A']);
  await act(async () => {
    run.finish.resolve();
    await sending;
  });
  expect(returned.result.current.messages.at(-1)?.id).toBe('assistant-turn');
  expect(initial.workspaceAssistant.onCandidate).toHaveBeenCalledOnce();
  expect(otherOptions.workspaceAssistant.onCandidate).not.toHaveBeenCalled();
  expect(mocks.stream).toHaveBeenCalledTimes(2);
});

it('clears a restored conversation only when the current history read confirms it is missing', async () => {
  const initial = options();
  const onConversationMissing = vi.fn();
  const oldRead = deferred<{ turns: never[] }>();
  mocks.listTurns
    .mockReturnValueOnce(oldRead.promise)
    .mockRejectedValueOnce(new Error('Offline'))
    .mockRejectedValueOnce(new ApiError('NOT_FOUND', 'Deleted'));
  const open = renderHook(
    (props) => useSourceThreadGeneration({ ...props, onConversationMissing }),
    { initialProps: initial }
  );
  open.rerender({ ...initial, conversationId: 'offline-chat' });
  await waitFor(() => expect(open.result.current.isLoading).toBe(false));
  await act(async () => oldRead.reject(new ApiError('NOT_FOUND', 'Deleted')));
  expect(onConversationMissing).not.toHaveBeenCalled();
  open.rerender({ ...initial, conversationId: 'deleted-chat' });
  await waitFor(() =>
    expect(onConversationMissing).toHaveBeenCalledExactlyOnceWith('deleted-chat')
  );
});

it('creates a fresh conversation after the last selection is cleared and hands off its running turn', async () => {
  const initial = options();
  const onConversationCreated = vi.fn();
  const onChatRevision = vi.fn();
  mocks.saveMessage
    .mockResolvedValueOnce({
      turn_hash: 'user-turn',
      conversation_id: 'fresh',
      workspace_revision: 8,
    })
    .mockResolvedValueOnce({
      turn_hash: 'user-turn',
      conversation_id: 'next',
      workspace_revision: 9,
    });
  const open = (conversationId?: string) =>
    renderHook(() =>
      useSourceThreadGeneration({
        ...initial,
        workspaceAssistant: { ...initial.workspaceAssistant, onChatRevision },
        conversationId,
        onConversationCreated,
      })
    );
  const deleted = open(initial.conversationId);
  await waitFor(() => expect(deleted.result.current.isLoading).toBe(false));
  deleted.unmount();

  const empty = open();
  const run = streamRun();
  let sending: unknown;
  act(() => {
    sending = empty.result.current.sendMessage('First message after deletion');
  });
  await waitFor(() => expect(mocks.stream).toHaveBeenCalledOnce());
  expect(mocks.saveMessage).toHaveBeenCalledExactlyOnceWith(
    initial.projectId,
    initial.workspaceAssistant.workspaceId,
    expect.objectContaining({ content: 'First message after deletion' })
  );
  expect(mocks.saveMessage.mock.calls[0]?.[2]).not.toHaveProperty('conversation_id');
  expect(mocks.stream.mock.calls[0]?.[2]).toEqual({
    conversationId: 'fresh',
    userTurnHash: 'user-turn',
  });
  expect(mocks.stream.mock.calls[0]?.[1].workspaceRevision).toBe(8);
  expect(onConversationCreated).toHaveBeenCalledExactlyOnceWith('fresh');
  expect(onChatRevision).toHaveBeenCalledExactlyOnceWith({
    previous_workspace_revision: 7,
    workspace_revision: 8,
  });
  empty.unmount();
  const fresh = open('fresh');
  expect(fresh.result.current.isStreaming).toBe(true);
  expect(fresh.result.current.messages.map((message) => message.id)).toEqual(['user-turn']);
  await act(async () => {
    run.text.resolve();
    run.finish.resolve();
    await sending;
  });
  expect(fresh.result.current.messages.at(-1)?.id).toBe('assistant-turn');
  fresh.unmount();

  const next = open();
  await act(async () => {
    await next.result.current.sendMessage('Start again');
  });
  expect(mocks.saveMessage).toHaveBeenCalledTimes(2);
  expect(mocks.saveMessage.mock.calls[1]?.[2]).not.toHaveProperty('conversation_id');
  expect(mocks.stream.mock.calls[1]?.[2]).toEqual({
    conversationId: 'next',
    userTurnHash: 'user-turn',
  });
});

it('acknowledges a first send before its outbox cleanup and conversation handoff finish', async () => {
  vi.stubGlobal('indexedDB', {});
  const initial = options();
  const cleanupWrite = deferred();
  mocks.readDraft.mockResolvedValue({});
  mocks.writeDraft.mockResolvedValue(undefined);
  mocks.saveMessage.mockImplementationOnce(async () => {
    mocks.writeDraft.mockReturnValueOnce(cleanupWrite.promise);
    return { turn_hash: 'user-turn', conversation_id: 'created', workspace_revision: 8 };
  });
  const onChatRevision = vi.fn();
  const onConversationCreated = vi.fn();
  const view = renderHook(() =>
    useSourceThreadGeneration({
      ...initial,
      conversationId: undefined,
      workspaceAssistant: { ...initial.workspaceAssistant, onChatRevision },
      onConversationCreated,
    })
  );
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  const stream = streamRun();
  let sending: unknown;
  act(() => {
    sending = view.result.current.sendMessage('First from A');
  });
  await waitFor(() =>
    expect(onChatRevision).toHaveBeenCalledExactlyOnceWith({
      previous_workspace_revision: 7,
      workspace_revision: 8,
    })
  );
  expect(onConversationCreated).not.toHaveBeenCalled();
  await act(async () => {
    cleanupWrite.resolve();
    stream.text.resolve();
    stream.finish.resolve();
    await sending;
  });
  expect(onConversationCreated).toHaveBeenCalledExactlyOnceWith('created');
});

it('retries a lost first-message receipt with the original id and uploaded materials', async () => {
  const initial = options();
  const openDraft = (draftKey: string) =>
    renderHook(() =>
      useSourceThreadGeneration({ ...initial, draftKey, conversationId: undefined })
    );
  const first = openDraft('A');
  const pdf = new File(['plan'], 'plan.pdf', { type: 'application/pdf' });
  mocks.upload.mockResolvedValue({ id: 'material-1', mime_type: pdf.type });
  mocks.saveMessage.mockRejectedValueOnce(new Error('Connection lost'));
  await act(async () => first.result.current.sendMessage('Read the plan', { files: [pdf] }));
  expect(first.result.current.pendingMessage).toEqual({
    text: 'Read the plan',
    attachments: ['plan.pdf'],
    canWithdraw: false,
  });
  expect(mocks.stream).not.toHaveBeenCalled();
  const firstCommand = mocks.saveMessage.mock.calls[0]?.[2];
  first.unmount();

  const other = openDraft('B');
  expect(other.result.current.pendingMessage).toBeNull();
  other.unmount();
  const restored = openDraft('A');
  const run = streamRun();
  act(() => {
    restored.result.current.retryPendingMessage();
    restored.result.current.retryPendingMessage();
  });
  await waitFor(() => expect(mocks.stream).toHaveBeenCalledTimes(1));
  expect(mocks.saveMessage.mock.calls[1]?.[2]).toEqual(firstCommand);
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.saveMessage).toHaveBeenCalledTimes(2);
  expect(restored.result.current.messages.map((m) => m.id)).toEqual(['user-turn']);
  expect(restored.result.current.pendingMessage).toBeNull();
  act(() => {
    run.text.resolve();
    run.finish.resolve();
  });
  await waitFor(() => expect(restored.result.current.isStreaming).toBe(false));
});

it('hydrates the outbox after reload and reconciles a turn already returned by history', async () => {
  vi.stubGlobal('indexedDB', {});
  const initial = options();
  const file = new File(['notes'], 'notes.txt', { type: 'text/plain' });
  const request = {
    request_id: 'request-before-reload',
    conversation_id: initial.conversationId,
    content: 'Read my notes',
  };
  mocks.readDraft.mockResolvedValue({
    'history.input': 'Next question',
    'generation.pending': {
      localId: request.request_id,
      request,
      text: request.content,
      options: { files: [file] },
      uploaded: [
        { kind: 'file', materialId: 'existing-material', title: 'notes.txt', mimeType: file.type },
      ],
    },
  });
  mocks.writeDraft.mockResolvedValue(undefined);
  mocks.listTurns.mockResolvedValue({
    turns: [
      {
        turn_hash: 'user-turn',
        conversation_id: initial.conversationId,
        role: 'user',
        content: request.content,
      },
    ],
  });
  const view = renderHook(() => useSourceThreadGeneration(initial));
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  expect(view.result.current.input).toBe('Next question');
  expect(view.result.current.pendingMessage?.attachments).toEqual(['notes.txt']);
  const run = streamRun();
  act(() => view.result.current.retryPendingMessage());
  await waitFor(() => expect(mocks.stream).toHaveBeenCalledOnce());
  expect(mocks.saveMessage.mock.calls[0]?.[2]).toMatchObject(request);
  expect(mocks.upload).not.toHaveBeenCalled();
  expect(view.result.current.messages.map((message) => message.id)).toEqual(['user-turn']);
  expect(view.result.current.input).toBe('Next question');
  act(() => {
    run.text.resolve();
    run.finish.resolve();
  });
  await waitFor(() => expect(view.result.current.isStreaming).toBe(false));
});

it('returns an unsent message and its file for editing when the local outbox is full', async () => {
  vi.stubGlobal('indexedDB', {});
  mocks.readDraft.mockResolvedValue({});
  mocks.writeDraft.mockRejectedValue(new DOMException('Quota exceeded', 'QuotaExceededError'));
  const initial = options();
  const file = new File(['PDF'], 'brief.pdf', { type: 'application/pdf' });
  const open = () => renderHook(() => useSourceThreadGeneration(initial));
  const view = open();
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  await act(async () => view.result.current.sendMessage('  Read this brief', { files: [file] }));
  expect(mocks.upload).not.toHaveBeenCalled();
  expect(mocks.saveMessage).not.toHaveBeenCalled();
  expect(view.result.current.pendingMessage?.canWithdraw).toBe(true);
  view.unmount();
  const restored = open();
  await waitFor(() => expect(restored.result.current.isLoading).toBe(false));
  act(() => {
    expect(restored.result.current.withdrawPendingMessage()).toEqual({
      text: '  Read this brief',
      options: { files: [file] },
    });
  });
  expect(restored.result.current.pendingMessage).toBeNull();
  expect(restored.result.current.messages).toHaveLength(0);
  mocks.writeDraft.mockResolvedValue(undefined);
  const run = streamRun();
  act(() => {
    run.text.resolve();
    run.finish.resolve();
  });
  await act(async () => restored.result.current.sendMessage('Read this brief'));
  expect(mocks.saveMessage).toHaveBeenCalledExactlyOnceWith(
    initial.projectId,
    initial.workspaceAssistant.workspaceId,
    expect.objectContaining({ content: 'Read this brief' })
  );
  expect(mocks.saveMessage.mock.lastCall![2]).not.toHaveProperty('content_blocks');
});

it('retains uploaded materials when the final local write fails before sending', async () => {
  vi.stubGlobal('indexedDB', {});
  mocks.readDraft.mockResolvedValue({});
  mocks.writeDraft.mockResolvedValue(undefined);
  mocks.upload.mockImplementationOnce(async () => {
    mocks.writeDraft.mockRejectedValueOnce(
      new DOMException('Quota exceeded', 'QuotaExceededError')
    );
    return { id: 'saved-material', mime_type: 'application/pdf' };
  });
  const initial = options();
  const view = renderHook(() => useSourceThreadGeneration(initial));
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  const file = new File(['PDF'], 'brief.pdf', { type: 'application/pdf' });
  await act(async () => view.result.current.sendMessage('', { files: [file] }));
  expect(mocks.saveMessage).not.toHaveBeenCalled();
  expect(view.result.current.pendingMessage).toMatchObject({
    canWithdraw: true,
    text: 'Attached file',
  });
  const run = streamRun();
  act(() => {
    run.text.resolve();
    run.finish.resolve();
    view.result.current.retryPendingMessage();
  });
  await waitFor(() => expect(view.result.current.pendingMessage).toBeNull());
  expect(mocks.upload).toHaveBeenCalledOnce();
  expect(mocks.saveMessage.mock.lastCall![2]).toMatchObject({
    content: 'Attached file',
    content_blocks: expect.arrayContaining([expect.objectContaining({ filename: 'brief.pdf' })]),
  });
});

it('keeps a lost receipt non-editable when retry fails before dispatch', async () => {
  vi.stubGlobal('indexedDB', {});
  mocks.readDraft.mockResolvedValue({});
  mocks.writeDraft.mockResolvedValue(undefined);
  const initial = options();
  const view = renderHook(() => useSourceThreadGeneration(initial));
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  mocks.saveMessage.mockRejectedValueOnce(new Error('Connection lost'));
  await act(async () => view.result.current.sendMessage('Keep this command'));
  const original = mocks.saveMessage.mock.lastCall![2];
  mocks.writeDraft.mockRejectedValue(new DOMException('Quota exceeded', 'QuotaExceededError'));
  act(() => view.result.current.retryPendingMessage());
  await waitFor(() => expect(view.result.current.isStreaming).toBe(false));
  expect(mocks.saveMessage).toHaveBeenCalledOnce();
  expect(view.result.current.pendingMessage?.canWithdraw).toBe(false);
  expect(view.result.current.withdrawPendingMessage()).toBeUndefined();
  mocks.writeDraft.mockResolvedValue(undefined);
  const run = streamRun();
  act(() => {
    run.text.resolve();
    run.finish.resolve();
    view.result.current.retryPendingMessage();
  });
  await waitFor(() => expect(view.result.current.pendingMessage).toBeNull());
  expect(mocks.saveMessage.mock.lastCall![2]).toEqual(original);
});

it('lets the user discard a rejected message but preserves retries with unknown outcomes', async () => {
  const initial = options();
  const view = renderHook(() => useSourceThreadGeneration(initial));
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  mocks.saveMessage.mockRejectedValueOnce(new ApiError('INVALID_REQUEST', 'Message is too long.'));
  await act(async () => view.result.current.sendMessage('Rejected'));
  expect(view.result.current.pendingMessage?.canWithdraw).toBe(true);
  act(() => view.result.current.withdrawPendingMessage());
  expect(view.result.current.pendingMessage).toBeNull();
  expect(view.result.current.messages).toHaveLength(0);
  mocks.saveMessage.mockRejectedValueOnce(new ApiError('TIMEOUT', 'Timed out'));
  await act(async () => view.result.current.sendMessage('Unconfirmed'));
  act(() => view.result.current.withdrawPendingMessage());
  expect(view.result.current.pendingMessage?.text).toBe('Unconfirmed');
  expect(mocks.stream).not.toHaveBeenCalled();
});

it('rechecks the workspace for a definitively rejected revision and keeps one local turn', async () => {
  const initial = options();
  const run = streamRun();
  const view = renderHook(() =>
    useSourceThreadGeneration({ ...initial, conversationId: undefined, draftKey: 'revision' })
  );
  mocks.saveMessage.mockRejectedValueOnce(
    new ApiError('CONFLICT', 'Workspace changed.', { reason: 'workspace_revision_mismatch' })
  );
  mocks.workspace.mockResolvedValue({ workspace: { revision: 10 } });
  await act(async () => view.result.current.sendMessage('Save after revision changes'));
  expect(mocks.stream).not.toHaveBeenCalled();
  act(() => view.result.current.retryPendingMessage());
  await waitFor(() => expect(mocks.stream).toHaveBeenCalledOnce());
  const commands = mocks.saveMessage.mock.calls.map((call) => call[2]);
  expect(commands[0].if_revision).toBe(7);
  expect(commands[1]).toEqual({ ...commands[0], if_revision: 10, request_id: expect.any(String) });
  expect(commands[0].request_id).not.toBe(commands[1].request_id);
  expect(view.result.current.messages.map((message) => message.id)).toEqual(['user-turn']);
  act(() => {
    run.text.resolve();
    run.finish.resolve();
  });
  await waitFor(() => expect(view.result.current.isStreaming).toBe(false));
});

it.each([
  'project',
  'conversation',
  'role',
  'revision',
])('keeps the same command pending when the %s receipt is invalid', async (field) => {
  const initial = options();
  const view = renderHook(() => useSourceThreadGeneration(initial));
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  mocks.saveMessage.mockResolvedValueOnce({
    turn_hash: 'foreign-turn',
    project_id: field === 'project' ? 'foreign-project' : initial.projectId,
    conversation_id: field === 'conversation' ? 'wrong-chat' : initial.conversationId,
    workspace_revision: field === 'revision' ? 0 : 8,
    role: field === 'role' ? 'assistant' : 'user',
  });
  await act(async () => view.result.current.sendMessage('Check this receipt'));
  const request = mocks.saveMessage.mock.calls[0]?.[2];
  expect(view.result.current.pendingMessage?.canWithdraw).toBe(false);
  expect(view.result.current.messages.some((m) => m.id === 'foreign-turn')).toBe(false);
  expect(mocks.stream).not.toHaveBeenCalled();
  const run = streamRun();
  run.text.resolve();
  run.finish.resolve();
  act(() => view.result.current.retryPendingMessage());
  await waitFor(() => expect(view.result.current.isStreaming).toBe(false));
  expect(mocks.saveMessage.mock.calls[1]?.[2]).toEqual(request);
  expect(mocks.stream).toHaveBeenCalledTimes(1);
  expect(view.result.current.pendingMessage).toBeNull();
});

it('saves words typed while the saved draft is still opening', async () => {
  vi.stubGlobal('indexedDB', {});
  const saved = deferred<Record<string, unknown>>();
  const file = new File(['PDF'], 'brief.pdf', { type: 'application/pdf' });
  mocks.readDraft.mockReturnValue(saved.promise);
  mocks.writeDraft.mockResolvedValue(undefined);
  const view = renderHook(() => {
    const session = useWorkspaceAssistantSession('project', 'early', undefined, 'typed-early');
    return useSourceThreadSessionState(session, 'history.input', '');
  });
  act(() => view.result.current[1]('Typed first'));
  // Writing now could replace what was saved before.
  expect(mocks.writeDraft).not.toHaveBeenCalled();
  await act(async () => saved.resolve({ 'compose.attachedFiles': [file], 'history.input': 'Old' }));
  expect(view.result.current[0]).toBe('Typed first');
  expect(mocks.writeDraft.mock.lastCall![1]).toEqual({
    'compose.attachedFiles': [file],
    'history.input': 'Typed first',
  });
});
