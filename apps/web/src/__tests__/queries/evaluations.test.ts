import { afterEach, expect, it, vi } from 'vitest';
import { evaluationFor } from '@/domain/project/evaluation';
import { evaluationPageQuery, evaluationQuery } from '@/queries/evaluations';

const raw = {
  projectId: 'p',
  runId: 'e1',
  status: 'completed',
  resultJson: null,
  fullTraceJson: JSON.stringify({
    run_id: 'e1',
    project_id: 'p',
    inputs: { question: 'When?' },
    output: 'Now.',
  }),
};
function reply(data: unknown) {
  const fetch = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify({ success: true, data }), { status: 200 }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
afterEach(() => vi.unstubAllGlobals());
it('reads only the selected project page, requesting one lookahead row', async () => {
  const get = reply({
    runs: Array.from({ length: 21 }, (_, i) => ({ ...raw, runId: `e${i}`, fullTraceJson: null })),
    limit: 21,
    offset: 20,
  });
  const result = await evaluationPageQuery('p', 2);
  const url = new URL(get.mock.calls[0][0], 'http://localhost');
  expect(url.searchParams.get('project_id')).toBe('p');
  expect(url.searchParams.get('offset')).toBe('20');
  expect(url.searchParams.get('limit')).toBe('21');
  expect(result.hasMore).toBe(true);
  expect(result.rows).toHaveLength(20);
});
it('retains separately stored trace data without inventing a passed evaluation', async () => {
  reply(raw);
  expect(evaluationFor(await evaluationQuery('e1', 'p'))).toMatchObject({
    input: { question: 'When?' },
    output: 'Now.',
    outcome: 'Not recorded',
  });
});
it('does not request an unscoped list or expose wrong-project data', async () => {
  const get = reply({ runs: [raw] });
  await expect(evaluationPageQuery('', 1)).rejects.toThrow();
  expect(get).not.toHaveBeenCalled();
  await expect(evaluationPageQuery('other', 1)).rejects.toThrow();
  reply(raw);
  await expect(evaluationQuery('e1', 'other')).rejects.toThrow();
});
