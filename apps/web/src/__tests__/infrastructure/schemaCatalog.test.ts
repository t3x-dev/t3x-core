import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchExploreRelease, fetchGuestRelease } from '@/infrastructure/explore';
import {
  fetchSchemaCatalog,
  fetchSchemaIntroduction,
  fetchSchemaReleaseReading,
} from '@/infrastructure/schemaCatalog';

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('@/infrastructure/core', () => ({
  API_V1: '/api/v1',
  fetchWithTimeout: mocks.fetch,
  handleResponse: async (response: unknown) => response,
}));
const commit = `sha256:${'a'.repeat(64)}`;
const digest = `sha256:${'b'.repeat(64)}`;
const result = {
  commitDigest: commit,
  stateDigest: `sha256:${'c'.repeat(64)}`,
  createdBy: null,
  createdAt: null,
  presentation: {
    digest,
    document: {
      schema: 't3x.dev/state-presentation/v1',
      description: 'Author text',
      readme: '',
      tags: [],
      avatarPath: null,
      resources: [],
    },
  },
};
beforeEach(() => mocks.fetch.mockReset());
it('keeps global and project catalog routes separate', async () => {
  mocks.fetch.mockResolvedValue({ items: [], next_cursor: null, has_more: false });
  const { signal } = new AbortController();
  await fetchSchemaCatalog(null, 'selection=editor-picks&limit=24', signal);
  await fetchSchemaCatalog('project/a', 'q=release&limit=24', signal);
  expect(mocks.fetch).toHaveBeenNthCalledWith(
    1,
    '/api/v1/yschema/catalog?selection=editor-picks&limit=24',
    undefined,
    undefined,
    signal
  );
  expect(mocks.fetch).toHaveBeenNthCalledWith(
    2,
    '/api/v1/projects/project%2Fa/yschema/catalog?q=release&limit=24',
    undefined,
    undefined,
    signal
  );
});
describe('exact release introduction', () => {
  it('requests the authorized project and exact commit and presentation digest', async () => {
    mocks.fetch.mockResolvedValue(result);
    expect(
      await fetchSchemaIntroduction({
        projectId: 'project/a',
        commitDigest: commit,
        presentationDigest: digest,
      })
    ).toEqual(result.presentation);
    expect(mocks.fetch).toHaveBeenCalledWith(
      `/api/v1/projects/project%2Fa/commits/${encodeURIComponent(commit)}/presentation?presentation_digest=${encodeURIComponent(digest)}`
    );
  });
  it('rejects mismatched or absent introductions instead of rendering another revision', async () => {
    for (const response of [
      { ...result, commitDigest: digest },
      { ...result, presentation: { ...result.presentation, digest: commit } },
      { ...result, presentation: null },
    ]) {
      mocks.fetch.mockResolvedValue(response);
      await expect(
        fetchSchemaIntroduction({
          projectId: 'p',
          commitDigest: commit,
          presentationDigest: digest,
        })
      ).rejects.toThrow('Introduction does not match');
    }
  });
});

it('reads an exact source without creating a Studio candidate and rejects a changed hash', async () => {
  const release = {
    artifactHash: digest,
    readme: '# Author',
    manifest: { canonicalName: 'team/template', version: '1' },
  };
  mocks.fetch.mockResolvedValue(release);
  expect(await fetchSchemaReleaseReading('p', 'team/template', '1', digest, 'source')).toEqual(
    release
  );
  expect(mocks.fetch.mock.calls[0]![0]).toContain('sourceProjectId=source');
  await expect(fetchSchemaReleaseReading('p', 'team/template', '1', commit)).rejects.toThrow(
    'selected hash'
  );
});

it('accepts the server-verified hash of a short public link and still checks the exact identity', async () => {
  const item = {
    identity: {
      artifactId: 'template',
      canonicalName: 'team/template',
      ownerProjectId: null,
      displayName: 'Template',
      description: null,
      tags: [],
      family: 'open',
      publisher: 'team',
      visibility: 'community',
      metadataRevision: 1,
    },
    release: {
      artifactVersionId: 'template-1',
      version: '1.0.0',
      hash: digest,
      kind: 'schema',
      status: 'published',
      publishedAt: '2026-01-01',
    },
    presentationRef: null,
    contentKind: 'definition',
    definition: { pathCount: 0, nodes: [], provides: [], requires: [] },
    formats: ['yaml'],
    validation: 'not-run',
    license: null,
  };
  const response = { item, artifactHash: digest, readme: null, manifest: {} };
  mocks.fetch.mockResolvedValue(response);
  const query = 'canonicalName=team%2Ftemplate&version=1.0.0';
  await expect(fetchExploreRelease(query)).resolves.toMatchObject({ artifactHash: digest });
  await expect(fetchGuestRelease(query)).resolves.toMatchObject({ artifactHash: digest });
  expect(mocks.fetch).toHaveBeenLastCalledWith(
    `/api/v1/public/explore/schema-release?${query}`,
    { credentials: 'omit' },
    undefined,
    undefined
  );
  await expect(fetchExploreRelease(query + '&expectedHash=' + commit)).rejects.toThrow(
    'does not match'
  );
  await expect(fetchExploreRelease('canonicalName=team%2Ftemplate&version=2.0.0')).rejects.toThrow(
    'does not match'
  );
  mocks.fetch.mockResolvedValue({
    ...response,
    item: { ...item, identity: { ...item.identity, ownerProjectId: 'p' } },
  });
  await expect(fetchExploreRelease(query)).rejects.toThrow('does not match');
});
