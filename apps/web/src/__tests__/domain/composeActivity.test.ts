import type { WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import { describe, expect, it } from 'vitest';
import { activityOperation, groupComposeActivity } from '@/domain/composeActivity';

function action(
  sequence: number,
  minute: number,
  channel: WorkspaceAuthoringAction['channel'] = 'manual',
  actor = 'Maya'
): WorkspaceAuthoringAction {
  return {
    actionId: `action-${sequence}`,
    sequence,
    channel,
    actor: { id: actor, kind: channel === 'manual' ? 'human' : 'agent' },
    publishedAt: new Date(Date.UTC(2026, 8, 21, 9, minute)).toISOString(),
    beforeRevision: sequence - 1,
    afterRevision: sequence,
    operations: [],
  };
}

describe('Compose event grouping', () => {
  it('keeps each published action as its own P', () => {
    const actions = Array.from({ length: 7 }, (_, i) => action(i + 1, i * 20));
    const events = groupComposeActivity(actions.toReversed());
    expect(events).toHaveLength(7);
    expect(events.every((event) => event.actions.length === 1)).toBe(true);
    expect(events[0].id).toBe('action-7');
    expect(events[6].id).toBe('action-1');
  });

  it('does not fold later manuals into the previous P', () => {
    const events = groupComposeActivity([action(1, 0), action(2, 29), action(3, 59)]);
    expect(events.map((event) => event.actions.length)).toEqual([1, 1, 1]);
    expect(events.every((event) => event.idleBeforeMs === 0)).toBe(true);
  });

  it('splits manual edits around MCP and AI, even for the same actor', () => {
    const events = groupComposeActivity([
      action(1, 0),
      action(2, 1, 'mcp'),
      action(3, 2),
      action(4, 3, 'assistant'),
      action(5, 4, 'assistant'),
    ]);
    expect(events).toHaveLength(5);
    expect(events.map((event) => event.actions[0].channel)).toEqual([
      'assistant',
      'assistant',
      'manual',
      'mcp',
      'manual',
    ]);
    expect(events.every((event) => event.idleBeforeMs === 0)).toBe(true);
  });

  it('keeps frequent AI edits separate regardless of the idle gap', () => {
    const events = groupComposeActivity([
      action(1, 0, 'assistant'),
      action(2, 17, 'assistant'),
      action(3, 40, 'assistant'),
      action(4, 70, 'assistant'),
    ]);
    expect(events.map((event) => event.actions.length)).toEqual([1, 1, 1, 1]);
  });

  it('does not bridge actors, missing actions, mismatched revisions or invalid timestamps', () => {
    expect(groupComposeActivity([action(1, 0), action(2, 1, 'manual', 'Alex')])).toHaveLength(2);
    expect(groupComposeActivity([action(1, 0), action(3, 1)])).toHaveLength(2);
    expect(
      groupComposeActivity([action(1, 0), { ...action(2, 1), beforeRevision: 9 }])
    ).toHaveLength(2);
    expect(
      groupComposeActivity([action(1, 0), { ...action(2, 1), publishedAt: 'unknown' }])
    ).toHaveLength(2);
    expect(groupComposeActivity([action(1, 0), action(1, 0)])).toHaveLength(1);
  });

  it('keeps a deletion of false without inventing source evidence', () => {
    const operation = activityOperation({ nodeId: 'n', path: 'rollout/approval', before: false });
    expect(operation.op).toBe('unset');
    expect(operation.beforeValue).toBe(false);
    expect(operation.sourceRefs).toBeUndefined();
  });
});
