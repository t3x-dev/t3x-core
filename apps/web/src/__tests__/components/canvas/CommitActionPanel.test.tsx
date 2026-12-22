import { describe, expect, it, vi } from 'vitest';
import { buildCommitActions } from '@/components/canvas/CommitActionPanel';

describe('buildCommitActions', () => {
  it('returns neutral canvas actions without duplicating commit detail navigation', () => {
    const actions = buildCommitActions({});
    expect(actions.map((a) => a.label)).toEqual([]);
  });

  it('adds View Diff when a parent comparison is available', () => {
    const onViewDiff = vi.fn();
    const actions = buildCommitActions({ onViewDiff });
    expect(actions.map((a) => a.label)).toEqual(['View Diff']);
    actions[0].onClick();
    expect(onViewDiff).toHaveBeenCalledTimes(1);
  });
});
