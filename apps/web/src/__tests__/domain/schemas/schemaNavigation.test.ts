import { expect, it } from 'vitest';
import {
  libraryReturnParams,
  schemaBrowseHref,
  schemaReviewHref,
  schemaSourceHref,
  schemaStateReturn,
  schemaWorkspaceHref,
} from '@/domain/schemas/schemaNavigation';

it('keeps browsing separate from returning to an exact release', () => {
  expect(schemaBrowseHref('project', 'feature-draft', 'feature')).toBe(
    '/explore/browse?type=schemas&studioTarget=project&branch=feature&workspace=feature-draft'
  );
  const href = schemaSourceHref(
    '/explore?catalogName=team%2Fbase&catalogHash=sha256%3Aabc&q=care&studioTarget=old&workspace=old&branch=main',
    'project',
    'feature-draft',
    'feature'
  );
  const params = new URL(href!, 'http://local').searchParams;
  expect(params.get('catalogHash')).toBe('sha256:abc');
  expect(params.get('q')).toBe('care');
  expect(params.get('studioTarget')).toBe('project');
  expect(params.get('workspace')).toBe('feature-draft');
  expect(params.get('branch')).toBe('feature');
  expect(schemaSourceHref('https://external.example', 'project')).toBeUndefined();
});
it('returns to the short release path after selecting an adoption target', () => {
  expect(
    schemaSourceHref('/explore/schemas/team/base/1.0.0?view=browse&workspace=old', 'project', 'new')
  ).toBe('/explore/schemas/team/base/1.0.0?view=browse&workspace=new&studioTarget=project');
});
it('switches both Workspace and branch without reusing the previous candidate', () => {
  const href = schemaWorkspaceHref(
    '/team/repo/schemas',
    'workspace=main&branch=main&candidate=old&importSource=release&mode=compose&returnTo=%2Fexplore%3Fq%3Dcare',
    { id: 'feature-draft', targetBranch: 'feature/test' },
    true
  );
  const url = new URL(href, 'http://local');
  expect(url.pathname).toBe('/team/repo/branches/feature%2Ftest/schemas');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    workspace: 'feature-draft',
    returnTo: '/explore?q=care',
  });
});
it('preserves the incoming candidate when normalizing an initial target', () => {
  const href = schemaWorkspaceHref('/project/p', 'tab=schemas&candidate=exact', {
    id: 'draft',
    targetBranch: 'main',
  });
  const params = new URL(href, 'http://local').searchParams;
  expect(params.get('candidate')).toBe('exact');
  expect(params.get('tab')).toBe('schemas');
});

it('opens the complete review in Workspace and preserves exact identifiers', () => {
  const url = new URL(
    schemaReviewHref('p', 'draft/a', 'snapshot:a+b', 'feature/a'),
    'http://local'
  );
  expect(Object.fromEntries(url.searchParams)).toEqual({
    tab: 'workspaces',
    workspaceMode: 'review',
    workspace: 'draft/a',
    reviewSnapshot: 'snapshot:a+b',
    branch: 'feature/a',
  });
});

it('permits only read-only State returns for a fixed version of the same repository', () => {
  const base = '/team/repo';
  for (const url of [
    '/team/repo/commits/25?view=structure&field=source%2Fpath',
    '/team/repo/branches/feature%2Fx?view=code&commit=legacy',
    '/team/repo?commit=legacy&view=overview',
  ])
    expect(schemaStateReturn(url, base)).toBe(url);
  for (const url of [
    '//outside.com/team/repo?commit=123&view=structure',
    '/team/other/commits/25?view=structure',
    '/team/repo2/commits/25?view=structure',
    '/team/repo/commits/25?view=structure&commit=other',
    '/team/repo/branches/main/workspaces?view=structure&commit=abc',
    '/team/repo?tab=workspaces&commit=abc&view=structure',
    '/team/repo?view=overview',
  ])
    expect(schemaStateReturn(url, base)).toBeUndefined();
});

it('returns from the library to the same pinned field without replaying arbitrary link parameters', () => {
  const reading = new URLSearchParams({
    schemaCommit: '10',
    schemaField: 'goal',
    definitionField: 'items/goal',
    schemaTab: 'structure',
    importSource: 'never',
    returnTo: 'https://unsafe.test',
  });
  const url = new URL(schemaBrowseHref('project', 'draft', 'feature/x', reading), 'http://local');
  expect(url.searchParams.get('branch')).toBe('feature/x');
  expect(Object.fromEntries(libraryReturnParams(url.searchParams))).toEqual({
    schemaMode: 'read',
    workspace: 'draft',
    schemaCommit: '10',
    schemaField: 'goal',
    definitionField: 'items/goal',
    schemaTab: 'structure',
  });
  expect(url.searchParams.has('importSource')).toBe(false);
  expect(
    libraryReturnParams(new URLSearchParams('workspace=w&catalogName=untrusted')).toString()
  ).toBe('schemaMode=edit&workspace=w');
});

it('can leave the editor for a release without losing its section or rule', () => {
  const from = new URL(
    schemaBrowseHref('p', 'draft', 'main', undefined, {
      section: 'Rules',
      field: 'task/title',
      rule: 'due',
    }),
    'http://local'
  );
  expect(Object.fromEntries(libraryReturnParams(from.searchParams))).toEqual({
    schemaMode: 'edit',
    schemaTab: 'rules',
    definitionField: 'task/title',
    ruleField: 'due',
    workspace: 'draft',
  });
});
