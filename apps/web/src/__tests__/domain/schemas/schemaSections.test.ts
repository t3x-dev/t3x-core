import { describe, expect, it } from 'vitest';
import { schemaDocumentScope } from '@/domain/schemas/schemaDocumentRoute';
import { schemaWorkspaceHref } from '@/domain/schemas/schemaNavigation';
import { opensStudio } from '@/domain/schemas/schemaReading';
import {
  readingIdentity,
  schemaSection,
  setSchemaSection,
  studioReaderHref,
} from '@/domain/schemas/schemaSections';

const base = '/team/project';
const path = base + '/branches/main/schemas';
describe('Schema view and mode handoffs', () => {
  it('shares the initial document only for changes of tab and selected field', () => {
    const direct = path + '?schemaCommit=5&schemaField=a&definitionField=items%2Fx';
    expect(schemaDocumentScope(direct)).toBe(
      schemaDocumentScope(path + '?schemaTab=rules&schemaCommit=5&schemaField=a&definitionField=y')
    );
    expect(schemaDocumentScope(path + '?schemaTab=structure')).toBe(path);
    for (const q of [
      'workspace=w',
      'schemaCommit=6',
      'schemaRevision=2',
      'schemaMode=edit',
      'schemaHash=h',
      'candidate=abc',
      'importSource=src',
      'branch=dev',
      'schemaField=b',
    ])
      expect(schemaDocumentScope(direct + '&' + q)).not.toBe(schemaDocumentScope(direct));
    expect(schemaDocumentScope(direct.replace('/main/', '/dev/'))).not.toBe(
      schemaDocumentScope(direct)
    );
  });
  it('carries only verified reader parameters back from Studio', () => {
    const query = new URLSearchParams({
      workspace: 'w',
      candidate: 'abc',
      importSource: 'src',
      readCommit: '5',
      schemaField: 'a',
      returnTo: '//external',
    });
    const result = studioReaderHref(base, 'main', query, 'Rules', 'items/x');
    const url = new URL(result, 'https://local');
    expect(opensStudio(url.searchParams)).toBe(false);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      schemaMode: 'read',
      schemaTab: 'rules',
      schemaCommit: '5',
      schemaField: 'a',
      definitionField: 'items/x',
    });
    expect(readingIdentity(result)).toBe(
      readingIdentity(path + '?schemaCommit=5&definitionField=items%2Fx&schemaField=a')
    );
    expect(readingIdentity(result)).not.toBe(
      readingIdentity(path + '?schemaCommit=6&definitionField=items%2Fx&schemaField=a')
    );
  });
  it('pins an adopted definition and strips old field context on a workspace switch', () => {
    const query = new URLSearchParams({
      workspace: 'w',
      readRevision: '0',
      readHash: 'sha256:s',
      definitionField: 'x',
      schemaField: 'items/a/x',
    });
    const result = studioReaderHref(base, 'main', query, 'Structure', 'x');
    const url = new URL(result, 'https://local');
    expect(opensStudio(url.searchParams)).toBe(false);
    expect(url.searchParams.get('schemaRevision')).toBe('0');
    expect(url.searchParams.get('schemaHash')).toBe('sha256:s');
    expect(url.searchParams.get('workspace')).toBe('w');
    const changed = new URL(
      schemaWorkspaceHref(path, query.toString(), { id: 'z', targetBranch: 'test' }, true),
      'https://local'
    );
    expect(changed.pathname).toBe('/team/project/branches/test/schemas');
    expect([...changed.searchParams]).toEqual([['workspace', 'z']]);
  });
  it('follows a saved candidate only while the draft and adopted definition still match', () => {
    const current = { id: 'w', revision: 5, hash: 'adopted' };
    const link = (draft: typeof current) => {
      const source = new URLSearchParams({
        workspace: 'w',
        readRevision: '4',
        readHash: 'adopted',
      });
      return new URL(
        studioReaderHref(base, 'main', source, 'Relations', undefined, draft),
        'https://local'
      ).searchParams;
    };
    expect(link(current).get('schemaRevision')).toBe('5');
    for (const other of [
      { ...current, id: 'other' },
      { ...current, hash: 'new' },
      { ...current, revision: 3 },
    ]) {
      expect(link(other).get('schemaRevision')).toBe('4');
      expect(link(other).get('schemaHash')).toBe('adopted');
    }
  });
  it('falls back to Structure for unknown views', () => {
    expect(schemaSection('relations')).toBe('Relations');
    expect(schemaSection('old')).toBe('Structure');
    const q = new URLSearchParams('schemaTab=changes');
    setSchemaSection(q, 'Structure');
    expect(q.get('schemaTab')).toBe('structure');
  });
});
