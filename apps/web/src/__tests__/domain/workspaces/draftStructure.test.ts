import { describe, expect, it } from 'vitest';
import {
  draftStructureRows,
  previewDraftValue,
  walkDraftStructure,
} from '@/domain/workspaces/draftStructure';

const envelope = {
  domain: 't3x.dev/semantic-content',
  version: 1,
  content: {
    trees: [
      {
        key: 'prd',
        slots: {},
        children: [
          {
            key: 'rollout',
            slots: { allocation: 25, canary: true },
            children: [],
          },
        ],
      },
    ],
    relations: [],
  },
};

describe('draftStructure', () => {
  it('describes single nested values and collections in a Review', () => {
    expect(previewDraftValue({ type: 'number' })).toBe('1 field');
    expect(previewDraftValue([true])).toBe('1 item');
    expect(previewDraftValue({ type: 'number', min: 1 })).toBe('2 fields');
    expect(previewDraftValue([])).toBe('0 items');
  });
  it('locates only actual Structure rows, including relations', () => {
    const rows = draftStructureRows({
      ...envelope,
      content: { ...envelope.content, relations: [{ from: 'a', to: 'b' }] },
    }).map((row) => row.path);
    expect(rows).toContain('content/relations/[0]/from');
    expect(rows).toContain('content/trees/[key=prd]');
    expect(rows).not.toContain('content/trees');
  });

  it('walks a semantic envelope with authoring paths', () => {
    const nodes = walkDraftStructure(envelope);
    expect(nodes.map((node) => node.path)).toEqual([
      'content/trees',
      'content/trees/[key=prd]',
      'content/trees/[key=prd]/children/[key=rollout]',
      'content/trees/[key=prd]/children/[key=rollout]/slots/allocation',
      'content/trees/[key=prd]/children/[key=rollout]/slots/canary',
    ]);
    expect(nodes.find((node) => node.key === 'allocation')?.kind).toBe('scalar');
    expect(nodes.find((node) => node.key === 'rollout')?.kind).toBe('tree');
  });
});
