import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { describe, expect, it } from 'vitest';
import { changeHeadline } from '@/domain/changes/changePresentation';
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

  it('never names the container that holds the sections', () => {
    const node = (key: string, slots: object, children: object[] = []) => ({
      key,
      slots,
      children,
    });
    const root = (after: object) => [{ nodeId: 'a', path: 'content/trees/[key=candidate]', after }];
    expect(reviewTitle(view(root(node('candidate', {})), true))).toBe('Update Schema');
    expect(reviewTitle(view(root(node('candidate', {}, [node('trip', { days: 4 })])), true))).toBe(
      'Add Days in Trip and update Schema'
    );
  });

  it('names every section of a first document that was never saved', () => {
    const draft = (after: object) => view([{ nodeId: 'a', path: 'candidate', after }], true);
    expect(reviewTitle(draft({}))).toBe('Update Schema');
    expect(reviewTitle(draft({ trip: { days: 4 } }))).toBe('Add Trip and update Schema');
    expect(
      changeHeadline([
        { kind: 'added', crumbs: ['Trip'] },
        { kind: 'added', crumbs: ['Food'] },
      ])
    ).toBe('Add Trip and Food');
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
