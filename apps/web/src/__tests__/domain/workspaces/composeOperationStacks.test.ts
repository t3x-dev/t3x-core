import type { WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import type { YOp } from '@t3x-dev/yops';
import { describe, expect, it } from 'vitest';
import { composeActionOperationItems } from '@/domain/workspaces/composeOperationStacks';

function action(id: string, sequence: number, operations: YOp[]): WorkspaceAuthoringAction {
  return {
    actionId: id,
    sequence,
    channel: 'assistant',
    actor: { kind: 'service', id: 'generator' },
    publishedAt: `2026-11-12T0${sequence}:00:00Z`,
    beforeRevision: sequence - 1,
    afterRevision: sequence,
    operations,
  };
}

describe('recorded operation field stacks', () => {
  it('keeps nested slot values as one field card and hides recorded asserts', () => {
    const base = { candidate: { key: 'candidate', slots: {}, children: [] } };
    const operations: YOp[] = [
      { assert: { path: 'candidate', exists: true } },
      { set: { path: 'candidate/slots/config', value: { mode: 'guided', retries: 2 } } },
      { unset: { path: 'candidate/slots/config' } },
    ];
    const items = composeActionOperationItems(action('a1', 1, operations), base);
    expect(items.map((item) => item.name)).toEqual(['set', 'unset']);
    expect(items[0]!.fields).toEqual([
      expect.objectContaining({
        op: 'set',
        path: 'candidate/slots/config',
        after: { mode: 'guided', retries: 2 },
      }),
    ]);
    expect(items[1]!.fields).toEqual([
      expect.objectContaining({ op: 'unset', path: 'candidate/slots/config' }),
    ]);
  });
});
