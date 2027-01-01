import { beforeEach, expect, it, vi } from 'vitest';
import { readHandler } from '../tools/read.js';

const client = vi.hoisted(() => ({ resolveRepository: vi.fn(), readRepository: vi.fn() }));
vi.mock('../backend.js', () => ({ getApiClient: () => client }));

const run = async (args: Record<string, unknown>) => {
  const result = await readHandler(args);
  return { isError: result.isError, ...JSON.parse(result.content[0]!.text) };
};

beforeEach(() => {
  vi.resetAllMocks();
  client.resolveRepository.mockResolvedValue({ project_id: 'p-1' });
  client.readRepository.mockResolvedValue({ value: 3 });
});

it('reads one small part by repository address', async () => {
  const result = await run({
    action: 'content',
    repository: 'dana/japan',
    ref: 'trip',
    path: 'budget',
    from: 20,
  });
  expect(client.resolveRepository).toHaveBeenCalledWith('dana', 'japan');
  expect(client.readRepository).toHaveBeenCalledWith(
    'p-1',
    'content',
    expect.objectContaining({ at: 'trip', path: 'budget', from: 20 })
  );
  expect(result).toMatchObject({ project_id: 'p-1', value: 3 });
});

it('asks nothing of the server for an unknown action or address', async () => {
  for (const args of [
    { action: 'delete', repository: 'dana/japan' },
    { action: 'content', repository: 'dana/..' },
    { action: 'content', repository: 'dana' },
  ])
    expect((await run(args)).error.code).toBe('INVALID_ARGUMENT');
  expect(client.resolveRepository).not.toHaveBeenCalled();
});
