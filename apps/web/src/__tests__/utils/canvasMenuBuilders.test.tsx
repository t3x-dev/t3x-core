// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { buildUnitNodeMenu } from '@/utils/canvasMenuBuilders';

describe('buildUnitNodeMenu', () => {
  it('offers comparison and branching without a direct merge action', () => {
    const groups = buildUnitNodeMenu({
      isDeveloperMode: true,
      onQuickDiff: vi.fn(),
      onCreateBranch: vi.fn(),
    });
    expect(groups.flatMap((group) => group.items.map((item) => item.label))).toEqual([
      'Compare with Parent',
      'Create Branch',
    ]);
  });

  it('exposes Delete for any uncommitted unit when a delete action is supplied', () => {
    const onDelete = vi.fn();

    const groups = buildUnitNodeMenu({
      hasConversation: true,
      isDeveloperMode: false,
      onCreateBranch: vi.fn(),
      onDelete,
    });
    const deleteItem = groups
      .flatMap((group) => group.items)
      .find((item) => item.label === 'Delete');

    expect(deleteItem).toBeDefined();
    deleteItem?.action();
    expect(onDelete).toHaveBeenCalledOnce();
  });
});
