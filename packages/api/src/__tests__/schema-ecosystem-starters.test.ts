import { readFileSync } from 'node:fs';
import type { YValue } from '@t3x-dev/yops';
import {
  compileYSchemaCompositionV2,
  sha256CompositionValue,
  validateTree,
} from '@t3x-dev/yschema';
import { expect, it } from 'vitest';
import { schemaEcosystemStarters } from '../lib/schema-ecosystem-starters';
import { schemaEditorPicks } from '../lib/schema-editor-picks';
import { featuredSchemaStarters } from '../lib/schema-featured-starters';

it.each(
  schemaEcosystemStarters
)('$canonicalName compiles and validates its original sample, but rejects missing required structure', async (module) => {
  const result = await compileYSchemaCompositionV2({
    composition: {
      apiVersion: 't3x.dev/yschema-composition/v2',
      id: 'starter-check',
      revision: 1,
      status: 'draft',
      modules: [
        { canonicalName: module.canonicalName, version: module.version, presentationOrder: 10 },
      ],
    },
    modules: [module],
  });
  expect(result.report.valid, JSON.stringify(result.report)).toBe(true);
  const valid = validateTree({ schema: result.schema, tree: module.starter as YValue });
  expect(valid.errors).toEqual([]);
  expect(valid.gaps).toEqual([]);
  const invalid = validateTree({ schema: result.schema, tree: {} });
  expect(invalid.errors.length + invalid.gaps.length).toBeGreaterThan(0);
  // Discover's first templates have no separate example project.
  if (featuredSchemaStarters.includes(module)) return;
  const slug = module.canonicalName.split('/')[1];
  const project = JSON.parse(
    readFileSync(
      new URL(`../../../../examples/official-projects/${slug}/project.json`, import.meta.url),
      'utf8'
    )
  );
  expect(project.companionSchema).toEqual({
    canonicalName: module.canonicalName,
    version: module.version,
  });
  expect(project.initial).toEqual(module.starter);
  const revised = validateTree({ schema: result.schema, tree: project.demonstration.value });
  expect(revised.errors).toEqual([]);
  expect(revised.gaps).toEqual([]);
});
it('keeps tags open and makes no external execution claim', () => {
  const collectionTags = [
    'infrastructure',
    'devops',
    'homelab',
    'ai',
    'agents',
    'evaluation',
    'science',
    'research',
    'security',
    'detection',
    'devices',
    'iot',
    'automation',
    'data',
    'visualization',
    'planning',
    'work',
    'care',
  ];
  expect(schemaEcosystemStarters).toHaveLength(36);
  for (const module of schemaEcosystemStarters) {
    expect(module.license).toBe('Apache-2.0');
    expect(module.provides.every((item) => item.capability.startsWith('t3x.starter.'))).toBe(true);
    expect(module.tags.some((tag) => collectionTags.includes(tag))).toBe(true);
  }
  expect(schemaEcosystemStarters[2]?.readme).toContain('does not validate port syntax');
});

it('shows exactly the featured templates first in Discover, at their current content', async () => {
  const current = await Promise.all(
    featuredSchemaStarters.map(async (item) => [
      item.canonicalName,
      await sha256CompositionValue(item),
    ])
  );
  expect(schemaEditorPicks.map((pick) => [pick.canonicalName, pick.hash]).sort()).toEqual(
    current.sort()
  );
});
