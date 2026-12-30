import { expect, it } from 'vitest';
import { branchWorkspaceId, withoutOthersDrafts } from '@/domain/workspaces/navigation';

it('leaves out the private drafts of other people, on every branch', () => {
  const mine = branchWorkspaceId('main', 'user:a');
  const ids = [
    mine,
    branchWorkspaceId('main', 'user:b'),
    branchWorkspaceId('try this', 'user:b'),
    branchWorkspaceId('main'),
    'workspace_shared',
  ];
  const kept = withoutOthersDrafts(ids.map((id) => ({ id })) as never, mine);
  expect(kept.map(({ id }) => id)).toEqual([mine, 'workspace_branch:main', 'workspace_shared']);
});
