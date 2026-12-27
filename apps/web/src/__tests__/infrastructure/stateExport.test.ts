import { createHash } from 'node:crypto';
import { dump, JSON_SCHEMA, load } from 'js-yaml';
import { expect, it, vi } from 'vitest';
import {
  fetchStateExport,
  verifyDownloadArtifact,
  verifyStateExport,
} from '@/infrastructure/stateExport';

const commitDigest = `sha256:${'a'.repeat(64)}` as const;
const content = '{"portable":true}\n';
const artifact = {
  format: 'bundle' as const,
  scope: 'portable-commit' as const,
  mimeType: 'application/json' as const,
  filename: 'artifact.t3x.json',
  content,
  byteLength: Buffer.byteLength(content),
  byteDigest: `sha256:${createHash('sha256').update(content).digest('hex')}` as const,
  sourceCommit: { kind: 'commit' as const, schema: 't3x/commit/v2' as const, digest: commitDigest },
  sourceState: {
    kind: 'state' as const,
    schema: 't3x/state/v1' as const,
    digest: `sha256:${'b'.repeat(64)}` as const,
  },
  schemaDigest: `sha256:${'c'.repeat(64)}` as const,
  serialization: 't3x.portable-artifact/v1' as const,
};

it('verifies portable artifact identity and bytes before download', async () => {
  await expect(verifyDownloadArtifact(artifact, commitDigest, 'bundle')).resolves.toBe(artifact);
  await expect(
    verifyDownloadArtifact({ ...artifact, content: '{}\n' }, commitDigest, 'bundle')
  ).rejects.toThrow('Export integrity check failed');
});

const api = vi.hoisted(() => ({ fetch: vi.fn(), response: vi.fn() }));
vi.mock('@/infrastructure/core', () => ({
  API_V1: '/v1',
  fetchWithTimeout: api.fetch,
  handleResponse: api.response,
}));

it.each([
  'json',
  'yaml',
] as const)('reads all stored values and relations through the exact %s export contract', async (format) => {
  const value = {
    domain: 't3x.dev/semantic-content',
    version: 1,
    content: {
      trees: [
        {
          key: 'origin',
          slots: { list: [false, 'false', null, 0, '', { order: '一' }] },
          children: [],
        },
        { key: 'target', slots: { answer: 'ok' }, children: [] },
      ],
      relations: [{ from: 'origin', type: 'references', to: 'target' }],
    },
  };
  const content = format === 'yaml' ? dump(value, { schema: JSON_SCHEMA }) : JSON.stringify(value);
  const exact = {
    format,
    scope: 'full-state-value',
    content,
    mimeType: `application/${format}`,
    filename: `state.${format}`,
    sourceCommit: artifact.sourceCommit,
    sourceState: artifact.sourceState,
    byteLength: Buffer.byteLength(content),
    byteDigest: `sha256:${createHash('sha256').update(content).digest('hex')}`,
    codec: { mediaType: 'application/json', version: '1' },
    serialization: `t3x.${format}-value/v1`,
  };
  api.response.mockResolvedValueOnce(exact);
  const confirmed = await fetchStateExport('p', commitDigest, format, 'full-state-value');
  expect(api.fetch).toHaveBeenLastCalledWith(
    `/v1/commits/${encodeURIComponent(commitDigest)}/export?project_id=p&format=${format}&scope=full-state-value`,
    undefined,
    undefined,
    undefined
  );
  expect(confirmed.content).toBe(content);
  expect(
    format === 'yaml'
      ? load(confirmed.content, { schema: JSON_SCHEMA })
      : JSON.parse(confirmed.content)
  ).toEqual(value);
  await expect(verifyStateExport(confirmed, artifact.sourceState.digest, format)).rejects.toThrow(
    /selected revision/
  );
  await expect(
    verifyStateExport(confirmed, commitDigest, format === 'yaml' ? 'json' : 'yaml')
  ).rejects.toThrow(/selected revision/);
  await expect(
    verifyStateExport({ ...confirmed, content: content + ' ' }, commitDigest, format)
  ).rejects.toThrow(/integrity/);
  api.response.mockResolvedValueOnce(exact);
  await expect(fetchStateExport('p', commitDigest, format, 'document')).rejects.toThrow(
    /selected contents/
  );
  api.response.mockResolvedValueOnce({ ...exact, scope: 'tree-only' });
  await expect(fetchStateExport('p', commitDigest, format, 'full-state-value')).rejects.toThrow();
});
