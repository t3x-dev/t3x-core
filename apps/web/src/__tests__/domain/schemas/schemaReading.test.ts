import type { WorkspaceSchemaDefinitionSnapshot } from '@t3x-dev/api-client';
import { describe, expect, it } from 'vitest';
import {
  commitSchemaHref,
  draftSchemaHref,
  fieldAtBinding,
  opensStudio,
  schemaDraftReturn,
  schemaName,
  schemaReadingReturn,
} from '@/domain/schemas/schemaReading';

const sample: WorkspaceSchemaDefinitionSnapshot = {
  status: 'bound',
  schemaHash: 'sha256:sample',
  bindings: [{ rootKey: 'candidate', schemaName: 'Weekly checklist' }],
  definition: {
    nodes: {
      items: {
        repeated: true,
        requiredSlots: ['goal'],
        slots: { goal: { type: 'string' } },
        children: { actions: { repeated: true, slots: { who: { type: 'string' } } } },
      },
      list: { slots: { goal: { type: 'number' } } },
    },
  },
};
describe('Reading a Schema binding', () => {
  it('matches nested named instances to their definitions without guessing by leaf name', () => {
    expect(fieldAtBinding(sample, 'candidate/items/first/goal')).toMatchObject({
      semanticPath: 'items/goal',
      required: true,
      definition: { type: 'string' },
    });
    expect(fieldAtBinding(sample, '/candidate/items/first/actions/a/who')?.semanticPath).toBe(
      'items/actions/who'
    );
    expect(fieldAtBinding(sample, 'candidate/list/goal')?.definition.type).toBe('number');
    expect(fieldAtBinding(sample, 'candidate/list/first/goal')).toBeUndefined();
    expect(fieldAtBinding(sample, 'wrong/items/first/goal')).toBeUndefined();
    expect(fieldAtBinding(sample, 'candidate/items/first/other/goal')).toBeUndefined();
    expect(fieldAtBinding(sample, 'candidate/items/first/goal/more')).toBeUndefined();
    expect(fieldAtBinding(sample, 'candidate/items//goal')).toBeUndefined();
    expect(fieldAtBinding(sample, 'candidate/items/first')?.semanticPath).toBe('items');
    expect(fieldAtBinding(sample, 'candidate/items')?.semanticPath).toBe('items');
    expect(fieldAtBinding(null, 'goal')).toBeUndefined();
    expect(schemaName(sample)).toBe('Weekly checklist');
  });
  it('finds the rules of a library schema, which names its root section itself', () => {
    const library = {
      ...sample,
      bindings: [{ canonicalName: 't3x/prd', schemaName: 'PRD Schema' }],
    };
    expect(fieldAtBinding(library, 'prd/list/goal')?.semanticPath).toBe('list/goal');
    expect(fieldAtBinding(library, 'other/list/goal')).toBeUndefined();
  });
  it.each([
    '/org/repo',
    '/project/id',
  ])('resumes only the same State field through a draft reader at %s', (base) => {
    const entry = {
      intent: 'propose',
      commit: 'sha256:abcd',
      view: 'structure',
      field: 'a/b',
    } as const;
    const branch = 'feature/ref';
    const reader = (path: string) =>
      new URL(
        draftSchemaHref(base, branch, 'private', 5, 'binding', path, entry),
        'https://local'
      ).searchParams.get('returnTo')!;
    const back = reader('a/b');
    expect(back).toContain('resume=schema');
    expect(back).toContain('fromCommit=sha256%3Aabcd');
    expect(back).not.toContain('private');
    expect(schemaReadingReturn(base, branch, back, 'a/b')).toEqual({
      href: back,
      label: 'Back to Workspace',
    });
    expect(reader('a/c')).not.toContain('fromCommit');
    expect(schemaReadingReturn(base, 'main', back, 'a/b')).toBeUndefined();
    expect(schemaReadingReturn(base, branch, back, 'a/c')).toBeUndefined();
    expect(schemaReadingReturn(base, branch, back)).toBeUndefined();
    for (const invalid of [
      back + '&field=a%2Fb',
      back + '&workspace=other',
      back + '&returnTo=other',
      back.replace('propose', 'share'),
      back.replace('resume=schema', 'resume=history'),
      back.replace('sha256%3Aabcd', 'not%2Fa%2Fcommit'),
      '/outside' + back,
      '//remote' + back,
    ])
      expect(schemaReadingReturn(base, branch, invalid, 'a/b')).toBeUndefined();
  });
  it('opens an adopted field only against the exact draft on this branch', () => {
    const link = draftSchemaHref('/org/repo', 'main', 'w', 5, 'sha256:binding', 'a/b');
    const draft = { workspaceId: 'w', revision: 5, schemaHash: 'sha256:binding' };
    expect(schemaDraftReturn('/org/repo', 'main', link, draft)).toEqual({
      href: link,
      matches: true,
    });
    const fromStudio = link + '&schemaCompare=impact&schemaBack=studio&unrelated=1';
    const studio = schemaDraftReturn('/org/repo', 'main', fromStudio, draft);
    expect(studio?.href).toContain('schemaMode=edit');
    expect(studio?.href).toContain('schemaTab=changes');
    expect(studio?.href).not.toContain('unrelated');
    expect(
      schemaDraftReturn('/org/repo', 'main', fromStudio, { ...draft, revision: 6 })?.href
    ).not.toContain('schemaMode=edit');
    for (const patch of [
      { workspaceId: 'other' },
      { revision: 6 },
      { schemaHash: 'different' },
      { schemaHash: null },
    ])
      expect(schemaDraftReturn('/org/repo', 'main', link, { ...draft, ...patch })?.matches).toBe(
        false
      );
    expect(schemaDraftReturn('/org/repo', 'main', link)?.matches).toBe(false);
    expect(schemaDraftReturn('/org/repo', 'different', link, draft)).toBeUndefined();
    for (const bad of [
      '//external.domain',
      '/other/repo',
      link + '&schemaCommit=5',
      link + '&importSource=item',
      link + '&candidate=u',
    ])
      expect(schemaDraftReturn('/org/repo', 'main', bad, draft)).toBeUndefined();
  });
  it('refuses ambiguous node/slot addresses', () => {
    expect(
      fieldAtBinding(
        { ...sample, definition: { nodes: { task: { slots: { x: {} }, children: { x: {} } } } } },
        'task/x'
      )
    ).toBeUndefined();
  });
  it.each([
    'schemaView=studio',
    'schemaView=active&workspace=w',
    'workspace=w',
    'schemaMode=edit',
    'candidate=abc',
    'importSource=abc',
  ])('retains the editing entry %s', (query) => {
    expect(opensStudio(new URLSearchParams(query))).toBe(true);
  });
  it('keeps historical and bound links in read mode and limits back links to the original repository', () => {
    const location = '/org/repo/commits/5?view=structure&field=a%2Fb';
    const state = new URL(
      commitSchemaHref('/org/repo/branches/main/schemas', 'sha256:older', location, 'a/b'),
      'http://local'
    );
    expect(state.searchParams.get('schemaCommit')).toBe('sha256:older');
    expect(state.searchParams.get('schemaField')).toBe('a/b');
    expect(opensStudio(state.searchParams)).toBe(false);
    expect(schemaReadingReturn('/org/repo', 'main', state.searchParams.get('returnTo'))?.href).toBe(
      location
    );
    const draft = new URL(
      draftSchemaHref('/org/repo', 'branch/one', 'workspace:1', 5, 'sha256:binding', 'a/b'),
      'http://local'
    );
    expect(draft.pathname).toBe('/org/repo/branches/branch%2Fone/schemas');
    expect(opensStudio(draft.searchParams)).toBe(false);
    expect(draft.searchParams.get('schemaRevision')).toBe('5');
    expect(draft.searchParams.get('schemaHash')).toBe('sha256:binding');
    expect(
      schemaReadingReturn('/org/repo', 'branch/one', draft.searchParams.get('returnTo'))?.href
    ).toBe('/org/repo/branches/branch%2Fone/workspace-shell');
    expect(
      schemaReadingReturn('/org/repo', 'main', draft.searchParams.get('returnTo'))
    ).toBeUndefined();
    for (const next of [
      '//external',
      '/org/other/commits/5?view=structure',
      '/org/repo/workspace-shell?workspace=abc',
      '/org/repo/commits/5?view=code&returnTo=other',
    ])
      expect(schemaReadingReturn('/org/repo', 'main', next)).toBeUndefined();
  });
});
