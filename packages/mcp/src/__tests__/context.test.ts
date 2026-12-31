import { T3xApiError } from '@t3x-dev/api-client';
import { beforeEach, expect, it, vi } from 'vitest';
import { contextHandler } from '../tools/context.js';

const { getCredentialContext, isApiBackend, client } = vi.hoisted(() => ({
  getCredentialContext: vi.fn(),
  client: {
    resolveRepository: vi.fn(),
    listBranches: vi.fn(),
    listBranchComments: vi.fn(),
    listPullRequests: vi.fn(),
  },
  isApiBackend: vi.fn(),
}));

vi.mock('../backend.js', () => ({
  getApiClient: () => ({ getCredentialContext, ...client }),
  isApiBackend,
}));

beforeEach(() => {
  vi.resetAllMocks();
  isApiBackend.mockReturnValue(true);
});

it('reads the current credential context through the shared client', async () => {
  const context = {
    actor_kind: 'agent',
    credential_kind: 'agent',
    project_id: 'project',
    namespace_id: null,
    transition_scopes: ['transition:inspect'],
  };
  getCredentialContext.mockResolvedValue(context);
  const result = await contextHandler({});

  expect(getCredentialContext).toHaveBeenCalledOnce();
  expect(JSON.parse(result.content[0].text)).toEqual(context);
});

it('preserves authentication denial and refuses storage mode', async () => {
  getCredentialContext.mockRejectedValue(new T3xApiError('UNAUTHORIZED', 'Invalid API key', 401));
  const denied = await contextHandler({});
  expect(denied.isError).toBe(true);
  expect(JSON.parse(denied.content[0].text)).toEqual({
    error: { code: 'UNAUTHORIZED', message: 'Invalid API key', status: 401 },
  });

  isApiBackend.mockReturnValue(false);
  const storage = await contextHandler({});
  expect(storage.isError).toBe(true);
  expect(getCredentialContext).toHaveBeenCalledOnce();
});

it('gives the open pull requests and the comments that still wait on a branch', async () => {
  getCredentialContext.mockResolvedValue({ actor_kind: 'agent' });
  client.resolveRepository.mockResolvedValue({ project_id: 'p-1' });
  client.listBranches.mockResolvedValue({ branches: [{ name: 'ideas' }] });
  client.listPullRequests.mockResolvedValue({
    pull_requests: [
      {
        number: 3,
        title: 'Hotels',
        source_branch: 'ideas',
        target_branch: 'main',
        status: 'ready',
        description: 'long',
      },
    ],
  });
  client.listBranchComments.mockResolvedValue({
    comments: [
      {
        id: 'pract_1',
        pull_request_number: 3,
        body: 'Too early',
        author_id: 'user:kim',
        created_at: '2026-12-31T10:00:00.000Z',
        about: {
          change_id: 'c',
          node: 'trip/hotel',
          path: '/price',
          value: 95,
          commit: 'sha256:1',
        },
        resolved: null,
        answered: null,
      },
    ],
  });
  const result = await contextHandler({ repository: 'dana/japan', ref: 'ideas' });
  expect(client.listBranchComments).toHaveBeenCalledWith('p-1', 'ideas');
  expect(JSON.parse(result.content[0].text)).toEqual({
    actor_kind: 'agent',
    project_id: 'p-1',
    branch: 'ideas',
    open_pull_requests: [
      { number: 3, title: 'Hotels', branch: 'ideas', into: 'main', status: 'ready' },
    ],
    open_comments: [
      {
        id: 'pract_1',
        pull_request_number: 3,
        words: 'Too early',
        about: 'trip/hotel/price',
        value: 95,
        created_at: '2026-12-31T10:00:00.000Z',
      },
    ],
  });
  expect((await contextHandler({ repository: 'japan' })).isError).toBe(true);
});
