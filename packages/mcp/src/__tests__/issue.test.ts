import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  resolveRepository: vi.fn(),
  raiseIssue: vi.fn(),
  changeIssue: vi.fn(),
}));
vi.mock('../backend.js', () => ({ getApiClient: () => api }));

import { issueHandler } from '../tools/issue.js';

const issue = { number: 5, title: 'Too far?', status: 'open', about: null, events: [] };
beforeEach(() => {
  vi.resetAllMocks();
  api.resolveRepository.mockResolvedValue({ project_id: 'p-1' });
  api.raiseIssue.mockResolvedValue(issue);
  api.changeIssue.mockResolvedValue({ ...issue, status: 'closed' });
});
const call = (args: object) => issueHandler({ repository: 'dana/japan', ...args });

it('raises an issue about one value and closes it with a reason', async () => {
  const about = { path: 'bookings/hotel' };
  const raised = await call({ action: 'raise', title: 'Too far?', about });
  expect(JSON.parse(raised.content[0]!.text)).toMatchObject({ number: 5, status: 'open' });
  expect(api.raiseIssue).toHaveBeenCalledWith('p-1', { title: 'Too far?', about });
  await call({ action: 'close', number: 5, body: 'It is near the station.' });
  expect(api.changeIssue).toHaveBeenCalledWith('p-1', 5, {
    kind: 'closed',
    body: 'It is near the station.',
  });
});

it('asks for what an action needs before it sends anything', async () => {
  for (const args of [
    { action: 'raise' },
    { action: 'answer', number: 5 },
    { action: 'close', body: 'Why' },
    { action: 'delete', number: 5 },
  ])
    expect((await call(args)).isError).toBe(true);
  expect(api.resolveRepository).not.toHaveBeenCalled();
});
