// @vitest-environment jsdom
/**
 * Canary tests for useCanvasCommitActions (v2 Phase 1.3 PR 7d).
 *
 * Validates that async commit flows (addFromConversation, addConversationFromCommit) now live in the hook and that the slice exposes only
 * appendNodeAndEdge as a passive setter.
 */
import type { Node } from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupRoots, renderHook, waitForHook } from './renderHook';

vi.mock('@/commands/conversations', () => ({
  createConversation: vi.fn(),
}));
vi.mock('@/queries/turns', () => ({
  fetchTurns: vi.fn(),
}));

import { createConversation } from '@/commands/conversations';
import { useCanvasCommitActions } from '@/hooks/canvas/useCanvasCommitActions';
import { useCanvasStore } from '@/store/canvasStore';
import { PENDING_UNIT_LIMIT_MESSAGE } from '@/store/canvasStoreUtils';
import type { CanvasNodeData } from '@/types/nodes';

function committedMainUnit(id: string, commitHash: string): Node<CanvasNodeData> {
  return {
    id,
    type: 'unit',
    position: { x: 0, y: 0 },
    data: {
      kind: 'unit',
      entryId: id,
      title: 'Main',
      summary: '',
      status: 'committed',
      timestamp: 'now',
      tags: [],
      commitStatus: 'committed',
      commitHash,
      branchType: 'main',
    },
  };
}

function stagingUnit(id: string): Node<CanvasNodeData> {
  return {
    id,
    type: 'unit',
    position: { x: 0, y: 0 },
    data: {
      kind: 'unit',
      entryId: id,
      title: 'Pending',
      summary: '',
      status: 'staging',
      timestamp: 'now',
      tags: [],
      commitStatus: 'staging',
      conversationId: id,
    },
  };
}

function resetStore() {
  useCanvasStore.setState({
    nodes: [],
    edges: [],
    projectId: null,
    hasMainCommit: false,
    latestMainCommitId: undefined,
    notifyCallback: null,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetStore();
});

afterEach(() => {
  cleanupRoots();
});

describe('useCanvasCommitActions.addConversationFromCommit', () => {
  it('creates a conversation and appends node+edge via appendNodeAndEdge', async () => {
    useCanvasStore.setState({
      projectId: 'proj_1',
      nodes: [committedMainUnit('unit-1', 'sha256:abc')],
    });
    vi.mocked(createConversation).mockResolvedValueOnce({
      conversation_id: 'conv_new',
      title: 'Untitled Unit',
      created_at: '2026-04-13T00:00:00Z',
    } as never);

    const { result } = renderHook(() => useCanvasCommitActions());
    await result.current.addConversationFromCommit('unit-1');
    await waitForHook();

    expect(createConversation).toHaveBeenCalledWith(
      'proj_1',
      'Untitled Unit',
      'sha256:abc',
      expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) })
    );
    const state = useCanvasStore.getState();
    expect(state.nodes).toHaveLength(2);
    expect(state.nodes[1].id).toBe('conv_new');
    expect(state.edges).toHaveLength(1);
    expect(state.edges[0]).toMatchObject({ source: 'unit-1', target: 'conv_new' });
  });

  it('throws when no project is selected', async () => {
    useCanvasStore.setState({
      projectId: null,
      nodes: [committedMainUnit('unit-1', 'sha256:abc')],
    });
    const { result } = renderHook(() => useCanvasCommitActions());
    await expect(result.current.addConversationFromCommit('unit-1')).rejects.toThrow(
      'no project selected'
    );
  });

  it('does not create another conversation while a pending unit exists', async () => {
    const notify = vi.fn();
    useCanvasStore.setState({
      projectId: 'proj_1',
      nodes: [committedMainUnit('unit-1', 'sha256:abc'), stagingUnit('conv_pending')],
      notifyCallback: notify,
    });

    const { result } = renderHook(() => useCanvasCommitActions());
    await result.current.addConversationFromCommit('unit-1');
    await waitForHook();

    expect(notify).toHaveBeenCalledWith(PENDING_UNIT_LIMIT_MESSAGE, 'warning');
    expect(createConversation).not.toHaveBeenCalled();
    expect(useCanvasStore.getState().nodes.map((node) => node.id)).toEqual([
      'unit-1',
      'conv_pending',
    ]);
  });
});
