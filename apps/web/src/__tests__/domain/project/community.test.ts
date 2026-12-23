import { describe, expect, it } from 'vitest';
import { collaborators, communityLocation, recentContributions } from '@/domain/project/community';

const ada = {
  kind: 'human',
  principal_id: 'one',
  display_name: 'Alex',
  email: null,
  avatar_url: null,
} as const;
const pr = {
  project_id: 'project',
  author_id: 'user:one',
  author_kind: 'human',
  title: 'Project change',
  number: 7,
  created_at: '2026-12-17T02:55:00.000Z',
} as const;
const commit = {
  project_id: 'project',
  hash: 'sha256:' + 'a'.repeat(64),
  committed_by: { kind: 'human', id: 'user:one' },
  address_number: '14',
  message: 'Publish the export',
  committed_at: '2026-12-17T03:00:00.000Z',
} as const;

describe('Community evidence', () => {
  it('keeps both sources on the same principal and keeps namesakes separate', () => {
    const people = collaborators(
      [
        { principal: ada, status: 'active', role: 'owner' },
        { principal: { ...ada, principal_id: 'two' }, status: 'active', role: 'viewer' },
        { principal: { ...ada, principal_id: 'three' }, status: 'suspended', role: 'viewer' },
      ],
      [
        { principal: ada, status: 'active', role: 'editor' },
        { principal: { ...ada, principal_id: 'past' }, status: 'revoked', role: 'viewer' },
      ]
    );
    expect(people.size).toBe(2);
    expect(people.get('human:one')).toMatchObject({
      duplicateName: true,
      namespaceRole: 'owner',
      guestRole: 'editor',
    });
    expect(people.get('human:two')).toMatchObject({ duplicateName: true, namespaceRole: 'viewer' });
    expect(people.get('human:two')?.guestRole).toBeUndefined();
  });

  it('links exact recorded versions, de-duplicates branch results and returns to the contribution', () => {
    const issues = recentContributions('project', '/team/name/community', [pr], [commit, commit]);
    const entries = issues.get('human:one')!;
    expect(entries.map((row) => row.label)).toEqual(['Commit #14', 'PR #7']);
    const history = new URL(entries[0].href, 'http://test');
    expect(history.pathname).toEqual('/team/name/history');
    expect(history.searchParams.get('commit')).toEqual(commit.hash);
    expect(history.searchParams.get('returnTo')).toEqual(
      '/team/name/community#contribution-commit-' + 'a'.repeat(64)
    );
    expect(entries[1].href).toContain('/team/name/pull-requests?pr=7&prTab=overview');
    expect(communityLocation('project x', '/project/project%20x', 'pr-7')).toBe(
      '/project/project%20x?tab=community#contribution-pr-7'
    );
  });

  it('does not infer a contributor from an id without a kind, a name or an unrelated repository', () => {
    const entries = recentContributions(
      'project',
      '/team/name/community',
      [
        { ...pr, author_kind: undefined },
        { ...pr, author_id: 'Alex' },
        { ...pr, author_id: 'one' },
        { ...pr, author_kind: 'agent' },
        { ...pr, project_id: 'other' },
        { ...pr, number: 0 },
      ],
      [
        { ...commit, hash: 'abcd1234' },
        { ...commit, committed_by: null, decided_by: null },
        { ...commit, project_id: 'other' },
      ]
    );
    expect(entries.size).toBe(0);
  });

  it('labels a decision separately when no commit actor was recorded', () => {
    const entries = recentContributions(
      'project',
      '/team/name/community',
      [],
      [{ ...commit, committed_by: null, decided_by: commit.committed_by }]
    );
    expect(entries.get('human:one')?.[0].label).toBe('Decision on commit #14');
  });

  it('attributes an API key action to its agent, never to a same-named human', () => {
    const entries = recentContributions(
      'project',
      '/project/project',
      [{ ...pr, author_id: 'agent:api-key:one', author_kind: 'agent' }],
      []
    );
    expect(entries.has('human:one')).toBe(false);
    expect(entries.get('agent:one')![0].href).toContain('/project/project?tab=pull-requests&pr=7');
  });
});
