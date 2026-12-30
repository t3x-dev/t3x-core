import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceCandidate } from '@/types/workspaces';

const fetchWithTimeoutMock = vi.fn();
const handleResponseMock = vi.fn();

vi.mock('@/infrastructure/core', () => ({
  API_V1: 'https://api.test/api/v1',
  fetchWithTimeout: (...args: unknown[]) => fetchWithTimeoutMock(...args),
  handleResponse: (...args: unknown[]) => handleResponseMock(...args),
}));

import {
  decideProjectWorkspaceTransition,
  listProjectWorkspaces,
  reviewProjectWorkspaceTransition,
  saveProjectWorkspace,
} from '@/infrastructure/workspaces';

describe('infrastructure/workspaces', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads encoded project workspaces', async () => {
    const response = new Response('{}');
    const workspaces = [
      {
        id: 'workspace_prd_handoff',
        projectId: 'proj/with space',
        title: 'Persisted workspace',
      },
    ] as WorkspaceCandidate[];

    fetchWithTimeoutMock.mockResolvedValueOnce(response);
    handleResponseMock.mockResolvedValueOnce({ workspaces });

    await expect(listProjectWorkspaces('proj/with space')).resolves.toBe(workspaces);

    expect(fetchWithTimeoutMock).toHaveBeenCalledWith(
      'https://api.test/api/v1/projects/proj%2Fwith%20space/workspaces'
    );
    expect(handleResponseMock).toHaveBeenCalledWith(response);
  });

  it('loads only the requested branch and forwards cancellation', async () => {
    const signal = new AbortController().signal;
    fetchWithTimeoutMock.mockResolvedValueOnce(new Response('{}'));
    handleResponseMock.mockResolvedValueOnce({ workspaces: [] });

    await expect(
      listProjectWorkspaces('proj/with space', 'feature/detail', signal)
    ).resolves.toEqual([]);
    expect(fetchWithTimeoutMock).toHaveBeenCalledWith(
      'https://api.test/api/v1/projects/proj%2Fwith%20space/workspaces?branch=feature%2Fdetail',
      { signal }
    );
  });

  it('saves reviewed workspace state with encoded route ids', async () => {
    const response = new Response('{}');
    const workspace = {
      id: 'workspace_prd_handoff',
      projectId: 'proj/with space',
      title: 'Reviewed workspace',
    } as WorkspaceCandidate;

    fetchWithTimeoutMock.mockResolvedValueOnce(response);
    handleResponseMock.mockResolvedValueOnce({
      candidate_id: 'candidate:workspace_prd_handoff',
      workspace,
    });

    await expect(
      saveProjectWorkspace('proj/with space', 'workspace/prd handoff', workspace)
    ).resolves.toEqual({
      candidate_id: 'candidate:workspace_prd_handoff',
      workspace,
    });

    expect(fetchWithTimeoutMock).toHaveBeenCalledWith(
      'https://api.test/api/v1/projects/proj%2Fwith%20space/workspaces/workspace%2Fprd%20handoff',
      expect.objectContaining({
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspace }),
      })
    );
    expect(handleResponseMock).toHaveBeenCalledWith(response);
  });

  it('requests a Transition review with content, rationale, and revision only', async () => {
    const response = new Response('{}');
    const content = {
      relations: [],
      trees: [{ key: 'prd', slots: { title: 'Reviewed PRD' }, children: [] }],
    };
    fetchWithTimeoutMock.mockResolvedValueOnce(response);
    handleResponseMock.mockResolvedValueOnce({ transition: { mode: 'transition' } });

    await reviewProjectWorkspaceTransition(
      'proj/with space',
      'workspace/prd handoff',
      content,
      'Keep the audience current.',
      7
    );

    expect(fetchWithTimeoutMock).toHaveBeenCalledWith(
      'https://api.test/api/v1/projects/proj%2Fwith%20space/workspaces/workspace%2Fprd%20handoff/transition/review',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content,
          why: 'Keep the audience current.',
          if_revision: 7,
        }),
      })
    );
  });

  it('decides snapshot-bound changes with the immutable precondition and no Workspace content', async () => {
    const response = new Response('{}');
    const precondition = {
      workspace_revision: 7,
      ref_head: null,
      effect_digest: `sha256:${'a'.repeat(64)}`,
      proposal_digest: `sha256:${'b'.repeat(64)}`,
      statement_digests: [`sha256:${'c'.repeat(64)}`],
      policy_digest: `sha256:${'d'.repeat(64)}`,
    };
    fetchWithTimeoutMock.mockResolvedValueOnce(response);
    handleResponseMock.mockResolvedValueOnce({ transition: { mode: 'transition' } });

    await decideProjectWorkspaceTransition('proj_1', 'workspace_prd_handoff', {
      transitionId: `trn_${'1'.repeat(32)}`,
      why: 'Keep the audience current.',
      outcome: 'overridden',
      decisionReason: 'The known gap is acceptable for this draft.',
      precondition,
    });

    const body = JSON.parse(String(fetchWithTimeoutMock.mock.calls[0]?.[1]?.body));
    expect(body).toEqual({
      transition_id: `trn_${'1'.repeat(32)}`,
      why: 'Keep the audience current.',
      outcome: 'overridden',
      decision_reason: 'The known gap is acceptable for this draft.',
      precondition,
    });
    expect(body).not.toHaveProperty('actor');
    expect(body).not.toHaveProperty('issuer');
    expect(body).not.toHaveProperty('policy');
    expect(body).not.toHaveProperty('capabilities');
    expect(body).not.toHaveProperty('result');
  });
});
