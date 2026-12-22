import { expect, it } from 'vitest';
import {
  changedFieldUses,
  compareCandidate,
  describeDefinitionChanges,
  publishedDefinitions,
  releasePair,
  type SchemaComparisonData,
  workspaceRelease,
} from '@/domain/schemas/schemaComparison';
import { schemaImpactLocations } from '@/domain/schemas/schemaImpactLocation';
import type { PublishedSchemaVersionManifest } from '@/types/schemaModules';

const before = {
  nodes: {
    tasks: { repeated: true, slots: { owner: { type: 'string' }, done: { type: 'boolean' } } },
  },
};
const after = {
  nodes: { tasks: { repeated: true, requiredSlots: ['owner'], slots: before.nodes.tasks.slots } },
};
const bindings = [{ rootKey: 'candidate', schemaHash: 'bound' }];
function fixture() {
  return {
    projectId: 'p',
    workspace: {
      id: 'w',
      projectId: 'p',
      revision: 4,
      targetBranch: 'main',
      schemaBindings: bindings,
    },
    hasCandidate: true,
    expectedCandidate: { candidateId: 'e', revision: 2 },
    authoring: {
      workspaceRevision: 4,
      basis: { refName: 'main' },
      currentSchema: { status: 'bound', bindings, schemaHash: 'bound', definition: before },
      current: {
        domain: 't3x.dev/semantic-content',
        content: {
          relations: [],
          trees: [
            {
              key: 'candidate',
              children: [
                {
                  key: 'tasks',
                  children: [
                    { key: 'existing', slots: { owner: 'Tina', done: false } },
                    { key: 'missing', slots: { done: true } },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
    preview: {
      workspace: { id: 'w', revision: 4, binding: bindings[0] },
      schema: after,
      schemaHash: 'changed',
      report: { valid: true },
      freshness: {
        candidateId: 'e',
        candidateRevision: 2,
        workspaceRevision: 4,
        schemaHash: 'changed',
      },
    },
  } as unknown as SchemaComparisonData;
}
it('keeps adoption and the selected candidate distinct and counts only stored values', () => {
  const data = fixture();
  expect(compareCandidate(data)).toMatchObject({
    before,
    after,
    beforeHash: 'bound',
    afterHash: 'changed',
    revision: 4,
  });
  expect(changedFieldUses(data)).toEqual([
    { definition: 'tasks/owner', path: 'candidate/tasks/existing/owner' },
  ]);
  expect(changedFieldUses({ ...data, authoring: undefined })).toBeUndefined();
});
it('counts existing values on added fields without counting nested data or a selected action', () => {
  const data = fixture();
  const raw = {
    candidate: { tasks: { first: { title: { text: 'Hello' } }, second: { title: null } } },
  };
  data.authoring!.current = raw;
  data.preview!.schema = {
    nodes: {
      tasks: { repeated: true, slots: { ...before.nodes.tasks.slots, title: { type: 'object' } } },
    },
  };
  expect(changedFieldUses(data)?.map((item) => item.path)).toEqual([
    'candidate/tasks/first/title',
    'candidate/tasks/second/title',
  ]);
  data.authoring!.current = { wrong: raw.candidate };
  expect(changedFieldUses(data)).toBeUndefined();
});
it('requires fresh Workspace, branch, candidate, definition and binding before showing changes', () => {
  const data = fixture();
  for (const mismatch of [
    { ...data, projectId: 'other' },
    { ...data, workspace: { ...data.workspace!, revision: 5 } },
    { ...data, workspace: { ...data.workspace!, id: 'other' } },
    { ...data, workspace: { ...data.workspace!, targetBranch: 'dev' } },
    { ...data, expectedCandidate: { candidateId: 'other', revision: 2 } },
    { ...data, expectedCandidate: { candidateId: 'e', revision: 1 } },
    { ...data, preview: { ...data.preview!, schemaHash: 'stale' } },
    {
      ...data,
      authoring: {
        ...data.authoring!,
        currentSchema: { ...data.authoring!.currentSchema!, schemaHash: 'unknown' },
      },
    },
  ]) {
    const result = compareCandidate(mismatch, after);
    expect(result.issue).toBeTruthy();
    expect(result.before).toBeUndefined();
    expect(result.impact).toBeUndefined();
  }
});
it('keeps comparisons in one published family without substituting for missing versions', () => {
  const history = publishedDefinitions([
    {
      artifactId: 'other',
      artifactVersionId: 'x2',
      canonicalName: 'other',
      version: '2',
      schema: after,
    },
    {
      artifactId: 'one',
      artifactVersionId: 'a3',
      canonicalName: 'one',
      version: '3',
      schema: after,
      status: 'draft',
    },
    {
      artifactId: 'one',
      artifactVersionId: 'a2',
      canonicalName: 'one',
      version: '2',
      schema: after,
      artifactHash: 'artifact',
      registry: { schemaHash: 'definition' },
    },
    {
      artifactId: 'one',
      artifactVersionId: 'a1',
      canonicalName: 'one',
      version: '1',
      schema: before,
    },
  ] as unknown as PublishedSchemaVersionManifest[]);
  expect(history).toHaveLength(3);
  expect(releasePair(history, {})).toMatchObject({
    target: { id: 'a2', hash: 'definition' },
    base: { id: 'a1' },
  });
  expect(releasePair(history, { target: 'a1', base: 'a2' }).target?.version).toBe('1');
  expect(releasePair(history, { target: 'x2', base: 'a1' }).base).toBeUndefined();
  expect(releasePair(history, { target: 'missing' }).target).toBeUndefined();
  expect(releasePair(history, { target: 'a1', base: 'a1' }).base).toBeUndefined();
});

it('identifies an adopted release by pinned origin, not just a matching contract or version text', () => {
  const data = fixture();
  const release = {
    artifactId: 'a',
    artifactVersionId: 'v1',
    canonicalName: 'org/checks',
    version: '1.0',
    registry: { schemaHash: 'bound' },
    schema: before,
  };
  const alternatives = publishedDefinitions([
    release,
    { ...release, version: '2.0', artifactVersionId: 'v2' },
  ] as unknown as PublishedSchemaVersionManifest[]);
  const source = {
    projectId: 'p',
    canonicalName: 'org/checks',
    version: '1.0',
    artifactVersionId: 'v1',
    hash: 'artifact',
  };
  const pinned = {
    ...bindings[0],
    schemaName: 'org/checks',
    version: '1.0',
    mode: 'pinned' as const,
    canonicalName: 'studio:sha256:identity',
    studioSources: [source],
  };
  data.workspace!.schemaBindings = [pinned];
  expect(workspaceRelease(alternatives, data, 'bound')).toBe(alternatives[0]);
  expect(workspaceRelease(alternatives, data, 'missing')).toBeUndefined();
  expect(workspaceRelease(alternatives, data, null)).toBeUndefined();
  for (const replacement of [
    { ...pinned, mode: 'draft_override' as const },
    { ...pinned, studioSources: [{ ...source, projectId: 'other' }] },
    { ...pinned, studioSources: [{ ...source, artifactVersionId: 'v2' }] },
    { ...pinned, studioSources: [source, source] },
    { ...pinned, studioSources: [] },
  ]) {
    data.workspace!.schemaBindings = [replacement];
    expect(workspaceRelease(alternatives, data, 'bound')).toBeUndefined();
  }
  data.workspace!.schemaBindings = [
    { ...pinned, studioSources: undefined, canonicalName: 'org/checks' },
  ];
  expect(workspaceRelease(alternatives, data, 'bound')).toBe(alternatives[0]);
  expect(workspaceRelease([...alternatives, alternatives[0]], data, 'bound')).toBeUndefined();
});

it('links to one existing value or the actual containing node for a missing field, never another draft', () => {
  const data = fixture();
  const identify = schemaImpactLocations(data, '/org/repo')!;
  const existing = identify('candidate/tasks/existing/owner', 'field')!;
  expect(existing.containing).toBe(false);
  expect(existing.path).toBe('candidate/tasks/existing/owner');
  const link = new URL(existing.href, 'https://local');
  expect(link.searchParams.get('tool')).toBe('schema-field');
  expect(link.searchParams.has('workspace')).toBe(false);
  expect(link.searchParams.get('returnTo')).toContain('schemaRevision=4');
  expect(link.searchParams.get('returnTo')).toContain('schemaCompare=impact');
  expect(identify('tasks/missing/owner', 'missing')).toMatchObject({
    path: 'candidate/tasks/missing',
    containing: true,
  });
  expect(identify('tasks/missing/owner', 'field')).toBeUndefined();
  expect(identify('unknown/value', 'missing')).toBeUndefined();
  expect(identify('../tasks/existing/owner', 'missing')).toBeUndefined();
  expect(
    schemaImpactLocations({ ...data, workspace: { ...data.workspace!, revision: 5 } }, '/org/repo')
  ).toBeUndefined();
  data.authoring!.current = {
    candidate: { tasks: { existing: { owner: 'Tina' }, missing: { done: true } } },
  };
  expect(
    schemaImpactLocations(data, '/org/repo')?.('tasks/missing/owner', 'missing')?.containing
  ).toBe(true);
});
it('explains only exact contract paths in a definition preview', () => {
  expect(describeDefinitionChanges(before, after).get('nodes.tasks.requiredSlots')).toEqual([
    'tasks/owner is now required.',
  ]);
  expect(describeDefinitionChanges(after, before).get('nodes.tasks.requiredSlots')).toEqual([
    'tasks/owner is now optional.',
  ]);
  expect(
    describeDefinitionChanges(before, {
      nodes: { 'tasks.slots': { slots: { owner: { type: 'boolean' } }, requiredSlots: ['owner'] } },
    }).size
  ).toBe(0);
});
