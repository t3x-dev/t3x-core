import { T3xApiError } from '@t3x-dev/api-client';
import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  resolveRepository: vi.fn(),
  readPublicRepository: vi.fn(),
  raisePublicIssue: vi.fn(),
  raiseIssue: vi.fn(),
  commentOnPublicPullRequest: vi.fn(),
  closePullRequest: vi.fn(),
  createProject: vi.fn(),
}));
vi.mock('../backend.js', () => ({ getApiClient: () => api }));

import { createRepositoryHandler } from '../tools/create-repository.js';
import { issueHandler } from '../tools/issue.js';
import { publicRepositoryHandler } from '../tools/public-repository.js';
import { updatePullRequestHandler } from '../tools/pull-request.js';

const repository = 'mira/kyoto';
const shared = {
  project: { projectId: 'p-9' },
  readme: '',
  values: { content: { trees: [{ key: 'trip', slots: {}, children: [] }] }, commits: [] },
  use: { kind: 'project', projectId: 'p-9', content: true, structure: false },
};
beforeEach(() => {
  vi.resetAllMocks();
  api.resolveRepository.mockRejectedValue(new T3xApiError('FORBIDDEN', 'No access', 403));
  api.readPublicRepository.mockResolvedValue(shared);
});
const read = (result: { content: { text: string }[] }) => JSON.parse(result.content[0]!.text);

it('writes as a visitor only where the person has no access', async () => {
  api.raisePublicIssue.mockResolvedValue({ number: 4, about: null, events: [] });
  await issueHandler({ repository, action: 'raise', title: 'Too far?' });
  expect(api.raisePublicIssue).toHaveBeenCalledWith('p-9', { title: 'Too far?' });
  expect(api.raiseIssue).not.toHaveBeenCalled();
  await updatePullRequestHandler({ repository, number: 2, action: 'comment', body: 'Hi' });
  expect(api.commentOnPublicPullRequest).toHaveBeenCalledWith('p-9', 2, 'Hi');
  expect((await updatePullRequestHandler({ repository, number: 2, action: 'close' })).isError).toBe(
    true
  );
  expect(api.closePullRequest).not.toHaveBeenCalled();
});

it('says the first reason when the repository is not public either', async () => {
  api.readPublicRepository.mockRejectedValue(new T3xApiError('NOT_FOUND', 'Not public', 404));
  const result = await issueHandler({ repository, action: 'raise', title: 'Too far?' });
  expect(result.content[0]!.text).toContain('No access');
});

it('gives the sections of a large repository, and then one of them', async () => {
  const large = { key: 'days', slots: { text: 'x'.repeat(50_000) }, children: [] };
  const trees = [shared.values.content.trees[0], large];
  api.readPublicRepository.mockResolvedValue({
    ...shared,
    values: { content: { trees }, commits: [] },
  });
  expect(read(await publicRepositoryHandler({ repository, action: 'read' }))).toMatchObject({
    sections: ['trip', 'days'],
  });
  const one = await publicRepositoryHandler({ repository, action: 'read', section: 'trip' });
  expect(read(one).content.key).toBe('trip');
});

it('copies a public repository into the account of the person', async () => {
  api.createProject.mockResolvedValue({ project_id: 'p-10', canonical_path: '/ben/kyoto' });
  const made = read(await createRepositoryHandler({ name: 'kyoto', copy_of: repository }));
  expect(made.repository).toBe('ben/kyoto');
  // Only the whole answer says whether it can be copied.
  expect(api.readPublicRepository).toHaveBeenCalledWith('mira', 'kyoto');
  expect(api.createProject).toHaveBeenCalledWith({
    name: 'kyoto',
    copy: { project_id: 'p-9', with_content: true },
  });
});
