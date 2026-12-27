import type { SchemaPreparationPreview } from '@t3x-dev/api-client';
import { expect, it } from 'vitest';
import { requiredContentChange } from '@/components/schemas/schemaPreparationSuggestions';

const suggest = (after: unknown, path: string) =>
  requiredContentChange(
    {
      rootKey: 'app',
      after,
      schema: {
        nodes: {
          kind: { required: true, value: { const: 'Deployment' } },
          meta: { children: { owner: { value: { type: 'string', default: 'ops' } } } },
        },
      },
    } as unknown as SchemaPreparationPreview,
    { code: 'REQUIRED_SLOT_MISSING', path, message: '' } as never
  );

it('suggests a missing single value at the top level and inside a node', () => {
  const kind = JSON.stringify(suggest({ app: {} }, 'kind'));
  expect(kind).toContain('app/kind');
  expect(kind).toContain('Deployment');
  const owner = JSON.stringify(suggest({ app: { meta: {} } }, 'meta/owner'));
  expect(owner).toContain('app/meta/owner');
  expect(owner).toContain('ops');
});

it('sets a top-level value on the root of a structured draft, not as a child', () => {
  const after = {
    domain: 't3x.dev/semantic-content',
    version: 1,
    content: { trees: [{ key: 'app', slots: {}, children: [] }], relations: [] },
  };
  expect(JSON.stringify(suggest(after, 'kind'))).toContain('content/trees/[0]/slots/kind');
});
