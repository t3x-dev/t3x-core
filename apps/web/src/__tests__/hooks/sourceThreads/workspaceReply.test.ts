import { afterEach, describe, expect, it, vi } from 'vitest';
import { readReply } from '@/domain/workspaces/richMessages';
import { receiveWorkspaceReply } from '@/hooks/sourceThreads/workspaceReply';

vi.mock('@/infrastructure/core', () => ({
  API_V1: '/api/v1',
  injectAuthHeaders: async (headers: Headers) => headers,
  handleResponse: async (response: Response) => (await response.json()).data,
}));

const started = {
  type: 'operation',
  operationId: 'op',
  name: 'requestProposal',
  status: 'started',
};
const result = {
  kind: 'content',
  status: 'candidate',
  operationId: 'op',
  transitionId: 'candidate',
};
const completed = { ...started, status: 'completed', result };
const ready = { type: 'proposal_ready', transitionId: 'candidate' };
const done = { type: 'done', content: 'Saved reply.', turnHash: 'reply' };

function run(events: unknown[], richMessages = false) {
  const body = events
    .map(
      (event) => 'data: ' + (typeof event === 'string' ? event : JSON.stringify(event)) + '\r\n\r\n'
    )
    .join('');
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(body));
  const context = {
    workspaceId: 'workspace',
    workspaceRevision: 6,
    richMessages,
    sourceMaterialIds: [],
    onCandidate: vi.fn(),
    onSchemaSettings: vi.fn(),
  };
  const controller = new AbortController();
  const request = {
    projectId: 'project',
    context,
    turn: { conversationId: 'thread', userTurnHash: 'user' },
    options: { signal: controller.signal },
    assertOwner: vi.fn(),
    currentContext: vi.fn(() => context),
    onText: vi.fn(),
    onWarning: vi.fn(),
    onActivity: vi.fn(),
  };
  return { fetch, controller, request, receive: () => receiveWorkspaceReply(request) };
}

afterEach(() => vi.restoreAllMocks());

describe('Workspace reply stream and recovery', () => {
  it('shows live text, withdraws it for a tool, and keeps only the confirmed reply', async () => {
    const live = (content: string) => ({ type: 'text', content, provisional: true });
    const { request, receive } = run(
      [
        live('All done.'),
        { ...started, name: 'readStructure' },
        { type: 'operation', operationId: 'op', name: 'readStructure', status: 'completed' },
        live('Four '),
        live('replicas.'),
        { type: 'text', content: 'Four replicas.' },
        { ...done, content: 'Four replicas.' },
      ],
      true
    );
    const reply = await receive();
    expect(request.onText.mock.calls).toEqual([
      ['All done.', false],
      ['', false],
      ['Four ', false],
      ['Four replicas.', false],
      ['Four replicas.', false],
      ['Four replicas.', true],
    ]);
    expect(reply?.message.content).toBe('Four replicas.');
  });

  it('never keeps live text from a reply that was cut off', async () => {
    const { request, receive } = run([{ type: 'text', content: 'Half', provisional: true }], true);
    expect(await receive()).toBeUndefined();
    expect(request.onWarning).toHaveBeenCalled();
  });

  it('keeps one activity and one receipt despite repeated progress and late events', async () => {
    const { request, receive } = run([
      started,
      started,
      completed,
      completed,
      ready,
      ready,
      { type: 'text', content: 'Partial' },
      done,
      { type: 'error', message: 'late' },
    ]);
    const reply = await receive();
    expect(reply?.message).toMatchObject({
      id: 'reply',
      content: 'Saved reply.',
      rings: { workspace_assistant: { operations: [completed] } },
    });
    expect(request.onText.mock.calls).toEqual([
      ['Partial', false],
      ['Saved reply.', true],
    ]);
    expect(request.onActivity.mock.lastCall?.[0].operations).toHaveLength(1);
    expect(request.context.onCandidate).toHaveBeenCalledExactlyOnceWith('candidate', 'user');
  });

  it.each([
    [true, false],
    [false, true],
  ])('cannot transfer Compose authority when rich changes from %s to %s', async (from, to) => {
    const { request, receive } = run([completed, ready, done], from);
    const current = { ...request.context, richMessages: to, onCandidate: vi.fn() };
    request.currentContext.mockReturnValue(current);
    expect((await receive())?.message.id).toBe('reply');
    expect(current.onCandidate).not.toHaveBeenCalled();
    expect(request.context.onCandidate).not.toHaveBeenCalled();
  });

  it('does not expose unacknowledged rich content as a saved turn', async () => {
    const { receive, request } = run(
      [completed, ready, { type: 'done', content: 'Not saved.' }],
      true
    );
    await expect(receive()).rejects.toThrow('could not be verified');
    expect(request.context.onCandidate).not.toHaveBeenCalled();
    expect(request.onActivity.mock.lastCall?.[0].phase).toBe('error');
  });

  it('preserves the text of an unknown block without activating a legacy proposal', async () => {
    const { receive } = run([completed, { ...done, richMessage: { version: 42 } }], true);
    const reply = await receive();
    expect(reply?.message.content).toBe(done.content);
    expect(
      readReply(reply?.message.rings, { projectId: 'project', workspaceId: 'workspace' })
    ).toEqual({ unavailable: true });
  });

  it.each([
    'op',
    'different',
  ])('recovers only the exact interrupted proposal (%s) as a preview', async (operationId) => {
    const { fetch, request, receive } = run([started, { type: 'text', content: 'Partial' }]);
    fetch.mockResolvedValueOnce(Response.json({ data: { ...result, operationId } }));
    expect(await receive()).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]?.[0]).toContain('/assistant/operations/op');
    expect(fetch.mock.calls[1]?.[1]?.method).toBeUndefined();
    if (operationId === 'op')
      expect(request.context.onCandidate).toHaveBeenCalledExactlyOnceWith(
        'candidate',
        'user',
        true
      );
    else expect(request.context.onCandidate).not.toHaveBeenCalled();
    expect(request.onActivity.mock.lastCall?.[0].phase).toBe('error');
  });

  it('does not dispatch a result after cancellation during recovery', async () => {
    const { fetch, request, receive, controller } = run([started]);
    fetch.mockImplementationOnce(async () => {
      controller.abort();
      return Response.json({ data: result });
    });
    await expect(receive()).rejects.toMatchObject({ name: 'AbortError' });
    expect(request.context.onCandidate).not.toHaveBeenCalled();
  });

  it.each([
    { ...result, status: 'blocked' },
    { ...result, operationId: 'other' },
    { ...result, previewOnly: 'true' },
  ])('rejects ambiguous candidate data on completed operations', async (invalid) => {
    const { request, receive } = run([{ ...completed, result: invalid }, ready, done]);
    expect((await receive())?.message.id).toBe('reply');
    expect(request.context.onCandidate).not.toHaveBeenCalled();
  });

  it.each([
    '{invalid secret',
    { type: 'operation', status: 'completed', name: 'requestProposal' },
  ])('stops on an invalid frame without leaking its content', async (frame) => {
    const { receive, request } = run([frame, completed, ready, done]);
    await expect(receive()).rejects.toThrow(/^Invalid Workspace assistant response\.$/);
    expect(request.context.onCandidate).not.toHaveBeenCalled();
  });
});
