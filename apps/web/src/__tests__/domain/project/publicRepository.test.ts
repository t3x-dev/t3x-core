import { expect, it } from 'vitest';
import { publicRepositoryRoute } from '@/domain/project/publicRepository';

it('reads the three parts of a project that everyone may open', () => {
  expect(publicRepositoryRoute('/dana/kyoto')).toEqual({
    owner: 'dana',
    name: 'kyoto',
    view: 'state',
  });
  expect(publicRepositoryRoute('/dana/my%20trip/schemas')).toMatchObject({
    name: 'my trip',
    view: 'schemas',
  });
  expect(publicRepositoryRoute('/dana/kyoto/history/')).toMatchObject({ view: 'history' });
});

it.each([
  '/.well-known/oauth-authorization-server',
  '/dana',
  '/dana/kyoto/settings',
  '/dana/kyoto/branches/draft/reviews',
  '/dana/new',
  '/dana/settings',
  '/settings/profile',
  '/explore/schemas',
  '/dana/%E0%A4%A',
])('does not take %s for a public project', (path) => {
  expect(publicRepositoryRoute(path)).toBeNull();
});

it('reads a branch and a pull request, which the server shows only when they are shared', () => {
  expect(publicRepositoryRoute('/dana/kyoto/branches/food%2Fkyoto')).toMatchObject({
    view: 'state',
    branch: 'food/kyoto',
  });
  expect(publicRepositoryRoute('/dana/kyoto/branches/food/history')).toMatchObject({
    view: 'history',
    branch: 'food',
  });
  expect(publicRepositoryRoute('/dana/kyoto/reviews', '?state=done')).toMatchObject({
    view: 'reviews',
  });
  expect(publicRepositoryRoute('/dana/kyoto/pull-requests', '?pr=3&prTab=overview')).toMatchObject({
    view: 'reviews',
    pullRequest: '3',
  });
});

it('leaves drafts and everything else in the address to the people with access', () => {
  expect(publicRepositoryRoute('/dana/kyoto', '?branch=draft')).toBeNull();
  expect(publicRepositoryRoute('/dana/kyoto/pull-requests', '?new=1')).toBeNull();
  expect(publicRepositoryRoute('/dana/kyoto/pull-requests', '?pr=x')).toBeNull();
  expect(publicRepositoryRoute('/dana/kyoto/reviews', '?workspace=w')).toBeNull();
});

it('opens the issues of a public project with what their pages keep in the address', () => {
  expect(publicRepositoryRoute('/dana/kyoto/community', '?state=done&before=9')).toMatchObject({
    view: 'community',
  });
  expect(publicRepositoryRoute('/dana/kyoto/community', '?new=1')).toMatchObject({
    view: 'community',
  });
  expect(publicRepositoryRoute('/dana/kyoto/issues/12')).toMatchObject({
    view: 'community',
    issue: '12',
  });
  expect(publicRepositoryRoute('/dana/kyoto/community', '?on=plan')).toBeNull();
  expect(publicRepositoryRoute('/dana/kyoto/issues/0')).toBeNull();
  expect(publicRepositoryRoute('/dana/kyoto/issues')).toBeNull();
});
