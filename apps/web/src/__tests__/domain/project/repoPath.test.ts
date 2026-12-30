import { describe, expect, it } from 'vitest';
import { getProjectRepoPath, toRepoSlug } from '@/domain/project/repoPath';

describe('repoPath', () => {
  it('uses only backend-confirmed paths and preserves exact names', () => {
    expect(
      getProjectRepoPath({
        id: 'proj_test',
        name: 'HoloCure_fishing_auto',
        canonical_path: '/alice/HoloCure_fishing_auto',
      })
    ).toBe('/alice/HoloCure_fishing_auto');
    expect(getProjectRepoPath({ id: 'proj_test', name: '中文' })).toBe('/project/proj_test');
    expect(getProjectRepoPath({ id: 'proj_test', name: 'Demo' }, 'You')).toBe('/project/proj_test');
    expect(toRepoSlug('Release-2026101500000')).toBe('Release-2026101500000');
  });
});
