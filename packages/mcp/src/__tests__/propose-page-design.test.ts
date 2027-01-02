import { T3xApiError } from '@t3x-dev/api-client';
import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  resolveRepository: vi.fn(),
  findApiBranch: vi.fn(),
  proposePageDesign: vi.fn(),
}));
vi.mock('../backend.js', () => ({ getApiClient: () => api }));
vi.mock('../tools/repository-location.js', async (original) => ({
  ...(await original<typeof import('../tools/repository-location.js')>()),
  findApiBranch: api.findApiBranch,
}));

import { proposePageDesignHandler } from '../tools/propose-page-design.js';

const head = `sha256:${'a'.repeat(64)}`;
const html = '<h1>{{@project}}</h1>';

async function run(args: Record<string, unknown> = {}) {
  const result = await proposePageDesignHandler({ repository: 'dana/japan', html, ...args });
  return { isError: result.isError, ...JSON.parse(result.content[0]!.text) };
}

beforeEach(() => {
  vi.resetAllMocks();
  api.resolveRepository.mockResolvedValue({ project_id: 'p-1' });
  api.findApiBranch.mockResolvedValue({ name: 'main', head_commit_hash: head });
  api.proposePageDesign.mockResolvedValue({
    digest: head,
    not_shown: ['trip/insurance'],
    text: 'Kyoto trip 7',
    share_path: '/dana/japan?share=page',
    share_url: 'https://t3x.example.test/dana/japan?share=page',
  });
});

it('sends the design against the latest version and says a person decides', async () => {
  expect(await run()).toMatchObject({
    status: 'needs_approval',
    design_page: 'https://t3x.example.test/dana/japan?share=page',
    fields_not_shown: ['trip/insurance'],
    page_text: 'Kyoto trip 7',
  });
  expect(api.proposePageDesign).toHaveBeenCalledWith('p-1', head, html);
});

it('opens the branch whose values filled the design', async () => {
  expect((await run({ ref: 'plan b' })).design_page).toBe(
    'https://t3x.example.test/dana/japan?share=page&branch=plan%20b'
  );
});

it('gives back every problem, so the design can be fixed in one go', async () => {
  api.proposePageDesign.mockRejectedValue(
    new T3xApiError('INVALID_REQUEST', 'First problem.\nSecond problem.', 400)
  );
  const result = await run();
  expect(result.isError).toBe(true);
  expect(result.error.message).toBe('First problem.\nSecond problem.');
});

it('refuses a wrong address, an empty design and a branch without a version', async () => {
  for (const args of [{ repository: 'japan' }, { html: ' ' }, { ref: '' }])
    expect((await run(args)).error.code).toBe('INVALID_ARGUMENT');
  api.findApiBranch.mockResolvedValue({ name: 'main', head_commit_hash: null });
  expect((await run()).error.code).toBe('NO_COMMITTED_VERSION');
  expect(api.proposePageDesign).not.toHaveBeenCalled();
});
