// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ComposeNodeHistoryPanel } from '@/components/workspaces/ComposeNodeHistoryPanel';
import { activityOperation, type ComposeActivitySelection } from '@/domain/composeActivity';
import { composeObjectChangeCards } from '@/domain/workspaces/composeObjectChanges';
import { MANUAL_STAGING_EVENT_ID } from '@/domain/workspaces/manualStaging';
import { clearQueryCache } from '@/hooks/shared/useQuery';
import type { useComposeActivity } from '@/hooks/workspaces/useComposeActivity';

const actorProfiles = vi.hoisted(() => ({ resolveCollaborationUsers: vi.fn() }));
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({
    resolveCollaborationUsers: actorProfiles.resolveCollaborationUsers,
  }),
}));

function activityFixture() {
  const actions = [
    {
      actionId: 'a2',
      sequence: 2,
      beforeRevision: 1,
      afterRevision: 2,
      channel: 'manual',
      actor: { id: 'human:local-user', kind: 'human' },
      publishedAt: '2026-10-09T12:00:00Z',
      operations: [],
      reason: 'Raise allocation again',
    },
    {
      actionId: 'a1',
      sequence: 1,
      beforeRevision: 0,
      afterRevision: 1,
      channel: 'manual',
      actor: { id: 'human:local-user', kind: 'human' },
      publishedAt: '2026-10-09T11:00:00Z',
      operations: [{ set: { path: 'rollout/allocation', value: 25 } }],
      reason: 'Start a smaller canary',
    },
  ];
  const cards = {
    a2: [{ nodeId: 'allocation', path: 'rollout/allocation', before: 25, after: 30 }],
    a1: [{ nodeId: 'allocation', path: 'rollout/allocation', before: 20, after: 25 }],
  };
  return {
    actions,
    cards,
    compositionRevision: 2,
    cursor: null,
    nodeCursor: null,
    loading: false,
    nodeLoading: false,
    nodeError: null,
    notice: null,
    inspectNode: vi.fn(),
    loadOlderNode: vi.fn(),
    loadOlder: vi.fn(),
    publish: vi.fn().mockResolvedValue({ kind: 'published' }),
    view: {
      current: { rollout: { allocation: 30 } },
      netDiff: [{ nodeId: 'allocation', path: 'rollout/allocation', before: 20, after: 30 }],
    },
    node: {
      nodeId: 'allocation',
      path: 'rollout/allocation',
      current: 30,
      state: 'present',
      entries: actions.map((action) => ({
        ...action,
        revision: action.afterRevision,
        ownerNodeId: 'allocation',
        before: action.sequence === 2 ? 25 : 20,
        after: action.sequence === 2 ? 30 : 25,
        isSelected: action.actionId === 'a1',
      })),
    },
  } as unknown as ReturnType<typeof useComposeActivity>;
}

const selection: ComposeActivitySelection = {
  operation: {
    id: 'allocation',
    path: 'rollout/allocation',
    op: 'set',
    beforeValue: 20,
    afterValue: 25,
    summary: 'Start a smaller canary',
  },
  meta: { eventId: 'a1', actionId: 'a1', comparison: 'event' },
};

describe('Compose field Details', () => {
  beforeEach(() => {
    clearQueryCache();
    actorProfiles.resolveCollaborationUsers.mockReset().mockResolvedValue({ users: [] });
  });

  it('keeps the current value distinct from a historical action and edits the current value', async () => {
    const activity = activityFixture();
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={selection}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    expect(screen.getByRole('region', { name: 'Current Draft value' })).toHaveTextContent('30');
    expect(screen.getByText('Selected action · A1')).toBeInTheDocument();
    expect(screen.getByText('Start a smaller canary')).toBeInTheDocument();
    const details = screen.getByRole('region', { name: 'Action details' });
    expect(details).toHaveTextContent('2026');
    expect(details).toHaveTextContent('Who');
    expect(details).toHaveTextContent('You / Manual');
    expect(details).toHaveTextContent('How');
    expect(details).toHaveTextContent('set');
    fireEvent.click(screen.getByText('View exact YOps · 1 operation'));
    await waitFor(() => expect(details).toHaveTextContent('"rollout/allocation"'));
    expect(screen.queryByText('Raise allocation again')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
    expect(screen.getByLabelText('New value')).toHaveValue(30);
    fireEvent.change(screen.getByLabelText('New value'), { target: { value: '35' } });
    fireEvent.change(screen.getByLabelText('Comment (optional)'), {
      target: { value: 'Expand after checks' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
    await waitFor(() =>
      expect(activity.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          operations: [{ set: { path: 'rollout/allocation', value: 35 } }],
          reason: 'Expand after checks',
        })
      )
    );
  });

  it('shows one recorded operation field in the shared Details card', () => {
    const activity = activityFixture();
    const path = 'requirements/learning_reminder';
    const after = { acceptance: 'Remind users', priority: 'should', title: 'Learning reminder' };
    activity.node = null;
    activity.nodeError = 'No node inspection for operation fields';
    activity.cards.a1 = [{ nodeId: 'reminder', path, after }];
    activity.view!.current = { requirements: { learning_reminder: after } };
    activity.view!.netDiff = activity.cards.a1;
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={{
          operation: activityOperation({
            nodeId: 'reminder',
            path: `${path}/priority`,
            after: 'must',
          }),
          meta: { eventId: 'a1', actionId: 'a1', comparison: 'event', operationIndex: 1 },
        }}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    expect(activity.inspectNode).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Selected field details')).toBeInTheDocument();
    const current = screen.getByRole('region', { name: 'Current Draft value' });
    expect(current).toHaveTextContent('should');
    expect(current).not.toHaveTextContent('Remind users');
    expect(current).not.toHaveTextContent('Learning reminder');
    expect(screen.getByText('Selected action · A1 · YOp 1')).toBeInTheDocument();
    expect(screen.getByText('must')).toBeInTheDocument();
  });

  it('opens Chat and historical actions with the selected field context', () => {
    const onDiscuss = vi.fn();
    const onOpenAction = vi.fn();
    render(
      <ComposeNodeHistoryPanel
        activity={activityFixture()}
        selection={selection}
        onOpenAction={onOpenAction}
        onDiscuss={onDiscuss}
        onOpenStructure={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }));
    expect(onDiscuss).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText('History'));
    fireEvent.click(screen.getByRole('button', { name: 'View historical action A2' }));
    expect(onOpenAction).toHaveBeenCalledWith('a2', 'allocation', 'rollout/allocation');
  });

  it('uses Base to current Draft values for All changes', () => {
    const activity = activityFixture();
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={{ ...selection, meta: { eventId: 'all', comparison: 'draft' } }}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    expect(screen.getByText('Whole draft · Base → r2')).toBeInTheDocument();
    const details = screen.getByRole('region', { name: 'Action details' });
    expect(details).toHaveTextContent('Latest saved action · A2');
    expect(details).toHaveTextContent('The comparison above covers the whole Draft.');
    expect(details).toHaveTextContent('Raise allocation again');
    expect(details).not.toHaveTextContent('Start a smaller canary');
    expect(screen.queryByText('Selected action · A1')).not.toBeInTheDocument();
  });

  it('shows generated provenance and real YOps in the default single-action Draft details', async () => {
    const activity = activityFixture();
    actorProfiles.resolveCollaborationUsers.mockResolvedValue({
      users: [{ user_id: 'user_fbe808916687', username: 'ui-test-b1' }],
    });
    const generated = {
      ...activity.actions[1],
      channel: 'assistant' as const,
      actor: {
        kind: 'service' as const,
        id: 'service:t3x-proposal-generator',
        delegator: { kind: 'human', id: 'user:user_fbe808916687' },
      },
      reason: 'Apply generated changes to Draft',
      operations: [{ append: { path: 'requirements/children', value: { key: 'new-card' } } }],
      generation: {
        transitionId: 'trn_1',
        preparationDigest: 'sha256:test',
        preparation: { bindings: [{ reason: 'Capture the requested learning goal.' }] },
      },
    };
    activity.actions = [generated];
    activity.node!.entries = [activity.node!.entries[1]];
    activity.compositionRevision = 1;
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={{ ...selection, meta: { eventId: 'all', comparison: 'draft' } }}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );

    expect(screen.getByText('Whole draft · Base → r1')).toBeInTheDocument();
    const details = screen.getByRole('region', { name: 'Action details' });
    expect(details).toHaveTextContent('Latest saved action · A1');
    expect(details).toHaveTextContent('2026');
    expect(details).toHaveTextContent('T3X proposal generator / AI');
    expect(details).toHaveTextContent('Published by');
    await waitFor(() => expect(details).toHaveTextContent('@ui-test-b1'));
    expect(actorProfiles.resolveCollaborationUsers).toHaveBeenCalledWith(['user_fbe808916687']);
    expect(details).not.toHaveTextContent('User fbe808916687');
    expect(details).toHaveTextContent('Capture the requested learning goal.');
    expect(details).toHaveTextContent('append');
    fireEvent.click(screen.getByText('View exact YOps · 1 operation'));
    await waitFor(() => expect(details).toHaveTextContent('"requirements/children"'));
  });

  it('shows the generated reason, publishing principal, and original append operation for an older action', async () => {
    const activity = activityFixture();
    const generated = {
      ...activity.actions[1],
      channel: 'assistant' as const,
      actor: {
        kind: 'service' as const,
        id: 'service:t3x-proposal-generator',
        delegator: { kind: 'human', id: 'human:local-user' },
      },
      reason: 'Apply generated changes to Draft',
      operations: [{ append: { path: 'requirements/children', value: { key: 'new-card' } } }],
      generation: {
        transitionId: 'trn_1',
        preparationDigest: 'sha256:test',
        preparation: {
          bindings: [{ reason: 'Capture the requested learning goal.' }],
        },
      },
    };
    activity.actions = [activity.actions[0]];
    activity.inspectedAction = generated;
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={selection}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );

    const details = screen.getByRole('region', { name: 'Action details' });
    expect(details).toHaveTextContent('T3X proposal generator / AI');
    expect(details).toHaveTextContent('Published by');
    expect(details).toHaveTextContent('Capture the requested learning goal.');
    expect(details).toHaveTextContent('append');
    expect(details).not.toHaveTextContent('Apply generated changes to Draft');
    fireEvent.click(screen.getByText('View exact YOps · 1 operation'));
    await waitFor(() => expect(details).toHaveTextContent('"requirements/children"'));
  });

  it('preserves primitive types when a field is expanded from a container action', () => {
    const activity = activityFixture();
    activity.node = {
      nodeId: 'allocation',
      path: 'rollout',
      state: 'present',
      current: { allocation: 30 },
      entries: [],
    };
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={selection}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
    expect(screen.getByLabelText('New value')).toHaveValue(30);
    expect(screen.getByLabelText('New value')).toHaveAttribute('type', 'number');
  });

  it('edits the selected field from an All changes row without replacing its containing object', async () => {
    const activity = activityFixture();
    const parent = { nodeId: 'rollout', path: 'rollout' };
    activity.view!.netDiff = [
      {
        ...parent,
        before: { allocation: 20, enabled: true },
        after: { allocation: 30, enabled: true },
      },
    ];
    activity.cards = {
      a1: [{ ...parent, before: { allocation: 20 }, after: { allocation: 25 } }],
      a2: [{ ...parent, before: { allocation: 25 }, after: { allocation: 30 } }],
    };
    activity.node = {
      ...parent,
      state: 'present',
      current: { allocation: 30, enabled: true },
      entries: [],
    };
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={{
          operation: { ...selection.operation, id: 'rollout' },
          meta: { eventId: 'all', comparison: 'draft', editRequest: 1 },
        }}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    expect(screen.getByLabelText('New value')).toHaveValue(30);
    fireEvent.change(screen.getByLabelText('New value'), { target: { value: '35' } });
    fireEvent.change(screen.getByLabelText('Comment (optional)'), {
      target: { value: 'Expand after checks' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
    await waitFor(() =>
      expect(activity.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          operations: [{ set: { path: 'rollout/allocation', value: 35 } }],
        })
      )
    );
  });

  it('shows real YAML and opens the existing full view without changing the draft', () => {
    const activity = activityFixture();
    const onOpenStructure = vi.fn();
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={selection}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={onOpenStructure}
      />
    );
    fireEvent.click(screen.getByText('Structure & YAML'));
    fireEvent.click(screen.getByRole('button', { name: 'YAML', exact: true }));
    expect(screen.getByText(/allocation: 30/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open full view' }));
    expect(onOpenStructure).toHaveBeenCalledWith('yaml');
    expect(activity.publish).not.toHaveBeenCalled();
  });
});

describe('Compose object Details', () => {
  const path = 'tasks/[key=kaifeiji]';
  const before = { key: 'kaifeiji', slots: { goal: '开飞机的任务', done: false }, children: [] };
  const after = { ...before, slots: { goal: '学习开飞机', done: true } };
  const current = { ...after, slots: { goal: '准备飞行', done: false } };
  function objectFixture() {
    const activity = activityFixture();
    const first = composeObjectChangeCards(
      [
        {
          nodeId: 'goal-id',
          path: `${path}/slots/goal`,
          before: before.slots.goal,
          after: after.slots.goal,
        },
        { nodeId: 'done-id', path: `${path}/slots/done`, before: false, after: true },
      ],
      { tasks: [before] },
      { tasks: [after] }
    );
    const latest = composeObjectChangeCards(
      [
        { nodeId: 'done-id', path: `${path}/slots/done`, before: true, after: false },
        {
          nodeId: 'goal-id',
          path: `${path}/slots/goal`,
          before: after.slots.goal,
          after: current.slots.goal,
        },
      ],
      { tasks: [after] },
      { tasks: [current] }
    );
    activity.cards = { a1: first, a2: latest };
    activity.view!.current = { tasks: [current] };
    activity.view!.netDiff = composeObjectChangeCards([
      { nodeId: 'task', path, before, after: current },
    ]);
    return {
      activity,
      selected: {
        operation: activityOperation(first[0]),
        meta: { eventId: 'a1', actionId: 'a1', comparison: 'event' },
      } as ComposeActivitySelection,
    };
  }

  it('shows the latest saved action in the default object Draft details', () => {
    const { activity, selected } = objectFixture();
    activity.actions = [activity.actions[1]];
    activity.cards = { a1: activity.cards.a1 };
    activity.compositionRevision = 1;
    activity.view!.current = { tasks: [after] };
    activity.view!.netDiff = composeObjectChangeCards([{ nodeId: 'task', path, before, after }]);
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={{ ...selected, meta: { eventId: 'all', comparison: 'draft' } }}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );

    expect(screen.getByLabelText('Selected object details')).toBeInTheDocument();
    expect(screen.getByText('Whole draft · Base → r1')).toBeInTheDocument();
    const details = screen.getByRole('region', { name: 'Action details' });
    expect(details).toHaveTextContent('Latest saved action · A1');
    expect(details).toHaveTextContent('Start a smaller canary');
  });

  it('shows every selected field, the latest actual object, and history without requesting a fake object ID', () => {
    const { activity, selected } = objectFixture();
    const onOpenAction = vi.fn();
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={selected}
        onOpenAction={onOpenAction}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    expect(screen.getByLabelText('Selected object details')).toBeInTheDocument();
    const currentValue = screen.getByRole('region', { name: 'Current Draft value' });
    expect(currentValue).toHaveTextContent('准备飞行');
    expect(currentValue).toHaveTextContent('No child objects');
    expect(currentValue).not.toHaveTextContent('"slots"');
    expect(currentValue.querySelectorAll('dt')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'JSON' }));
    expect(screen.getByRole('region', { name: 'Current Draft value' })).toHaveTextContent(
      '"slots"'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Fields' }));
    expect(screen.getByRole('region', { name: 'Field change: goal' })).toHaveTextContent(
      '开飞机的任务'
    );
    expect(screen.getByRole('region', { name: 'Field change: goal' })).toHaveTextContent(
      '学习开飞机'
    );
    expect(screen.getByRole('region', { name: 'Field change: done' })).toHaveTextContent('false');
    expect(screen.getByRole('region', { name: 'Field change: done' })).toHaveTextContent('true');
    expect(screen.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled();
    expect(activity.inspectNode).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('History'));
    fireEvent.click(screen.getByRole('button', { name: 'View historical action A2' }));
    expect(onOpenAction).toHaveBeenCalledWith('a2', 'done-id', path);
    fireEvent.click(screen.getByText('Full object comparison'));
    expect(
      screen.getAllByRole('region', { name: 'Before selected change' }).length
    ).toBeGreaterThan(2);
  });

  it('edits the current object slots instead of historical values and stages only changed fields', async () => {
    const { activity, selected } = objectFixture();
    const onSubmit = vi.fn().mockResolvedValue(true);
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={selected}
        onSubmit={onSubmit}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
    expect(screen.getByLabelText('goal')).toHaveValue('准备飞行');
    expect(screen.getByLabelText('done')).toHaveValue('false');
    fireEvent.change(screen.getByLabelText('done'), { target: { value: 'true' } });
    fireEvent.change(screen.getByLabelText('Comment (optional)'), {
      target: { value: 'Ready to fly' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledExactlyOnceWith(
        [{ set: { path: `${path}/slots/done`, value: true } }],
        'Ready to fly'
      )
    );
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Edit current value' })).not.toBeInTheDocument()
    );
    expect(activity.publish).not.toHaveBeenCalled();
    expect(activity.inspectNode).not.toHaveBeenCalled();
  });

  it('edits local pending slot values while keeping published current and historical values separate', () => {
    const { activity, selected } = objectFixture();
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={{ ...selected, meta: { eventId: 'all', comparison: 'draft' } }}
        workingCurrent={{
          tasks: [{ ...current, slots: { ...current.slots, goal: 'Pending goal' } }],
        }}
        onSubmit={vi.fn()}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    expect(screen.getByRole('region', { name: 'Current Draft value' })).toHaveTextContent(
      '准备飞行'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
    expect(screen.getByLabelText('goal')).toHaveValue('Pending goal');
  });

  it('does not edit deleted objects or invent slots in empty objects', () => {
    const { activity, selected } = objectFixture();
    activity.view!.current = { tasks: [] };
    const props = {
      activity,
      selection: selected,
      onSubmit: vi.fn(),
      onOpenAction: vi.fn(),
      onDiscuss: vi.fn(),
      onOpenStructure: vi.fn(),
    };
    const { rerender } = render(<ComposeNodeHistoryPanel {...props} />);
    expect(screen.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled();
    rerender(
      <ComposeNodeHistoryPanel
        {...props}
        activity={{
          ...activity,
          view: { ...activity.view!, current: { tasks: [{ ...current, slots: {} }] } },
        }}
      />
    );
    expect(screen.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled();
    expect(activity.publish).not.toHaveBeenCalled();
  });

  it('uses Base-to-current field differences and keeps event history when an object returns to Base', () => {
    const { activity, selected } = objectFixture();
    activity.view!.current = { tasks: [before] };
    activity.view!.netDiff = [];
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={{ ...selected, meta: { eventId: 'all', comparison: 'draft' } }}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    expect(screen.getByText('Matches Base · no change')).toBeInTheDocument();
    fireEvent.click(screen.getByText('History'));
    expect(screen.getAllByRole('button', { name: /View historical action/ })).toHaveLength(2);
    expect(screen.getByRole('region', { name: 'Current Draft value' })).toHaveTextContent(
      '开飞机的任务'
    );
  });

  it('reverts the original field paths instead of writing a grouped object', async () => {
    const { activity, selected } = objectFixture();
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={selected}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText('History'));
    fireEvent.click(screen.getByRole('button', { name: 'Revert latest change' }));
    await waitFor(() =>
      expect(activity.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          operations: [
            { set: { path: `${path}/slots/done`, value: true } },
            { set: { path: `${path}/slots/goal`, value: '学习开飞机' } },
          ],
        })
      )
    );
    expect(activity.inspectNode).not.toHaveBeenCalled();
  });

  it('keeps an ancestor-record revert scoped to the selected object, preserving sibling objects', async () => {
    const { activity, selected } = objectFixture();
    const sibling = { key: 'other', slots: { goal: 'Other task', done: true }, children: [] };
    const source = {
      nodeId: 'actual-collection-id',
      path: 'tasks',
      beforePath: 'tasks',
      afterPath: 'tasks',
      before: [after, sibling],
      after: [current, sibling],
    };
    activity.cards.a2 = composeObjectChangeCards(
      [source],
      { tasks: source.before },
      { tasks: source.after }
    );
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={selected}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText('History'));
    fireEvent.click(screen.getByRole('button', { name: 'Revert latest change' }));
    await waitFor(() =>
      expect(activity.publish).toHaveBeenCalledWith(
        expect.objectContaining({ operations: [{ set: { path, value: after } }] })
      )
    );
  });

  it('keeps unsaved preview separate from the published object and never publishes on selection', () => {
    const { activity, selected } = objectFixture();
    render(
      <ComposeNodeHistoryPanel
        activity={activity}
        selection={{ ...selected, meta: { eventId: MANUAL_STAGING_EVENT_ID, comparison: 'event' } }}
        onOpenAction={vi.fn()}
        onDiscuss={vi.fn()}
        onOpenStructure={vi.fn()}
      />
    );
    expect(screen.getByText('Unsaved change · not yet applied to Draft')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Current Draft value' })).toHaveTextContent(
      '准备飞行'
    );
    expect(activity.publish).not.toHaveBeenCalled();
    expect(activity.inspectNode).not.toHaveBeenCalled();
  });
});
