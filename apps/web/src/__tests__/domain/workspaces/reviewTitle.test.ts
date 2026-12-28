import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { describe, expect, it } from 'vitest';
import { reviewTitle } from '@/domain/workspaces/reviewTitle';

const view = (netDiff: unknown[], schemaHasChanges = false) =>
  ({ netDiff, base: {}, current: {}, schemaHasChanges }) as unknown as Pick<
    WorkspaceAuthoringView,
    'netDiff' | 'base' | 'current' | 'schemaHasChanges'
  >;

describe('review title', () => {
  it('names a Schema-only or empty draft', () => {
    expect(reviewTitle(view([], true))).toBe('Update Schema');
    expect(reviewTitle(view([]))).toBe('Review Workspace draft');
  });

  it('says what changed, adds the Schema, and stays on one short line', () => {
    const edit = (path: string) => ({
      nodeId: 'a',
      path,
      before: { limit: 1 },
      after: { limit: 2 },
    });
    expect(reviewTitle(view([edit('network')]))).toBe('Update Limit in Network');
    expect(reviewTitle(view([edit('network')], true))).toBe(
      'Update Limit in Network and update Schema'
    );
    const long = reviewTitle(view([edit('😀'.repeat(200))]));
    expect(Array.from(long)).toHaveLength(120);
    expect(long.endsWith('😀…')).toBe(true);
  });
});
