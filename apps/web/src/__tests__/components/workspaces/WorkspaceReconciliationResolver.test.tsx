// @vitest-environment jsdom
import '@testing-library/jest-dom';
import type { WorkspaceReconciliationPreparation } from '@t3x-dev/api-client';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceReconciliationResolver } from '@/components/workspaces/WorkspaceReconciliationResolver';

describe('WorkspaceReconciliationResolver', () => {
  it('shows both values as one change and requires a choice for every one', () => {
    const onResolve = vi.fn();
    render(
      <WorkspaceReconciliationResolver
        disabled={false}
        preparation={{
          schema: 't3x.application/workspace-reconciliation-preparation/v1',
          preparationDigest: `sha256:${'a'.repeat(64)}`,
          workspaceRevision: 4,
          refName: 'main',
          baseHead: `sha256:${'b'.repeat(64)}`,
          currentRefHead: `sha256:${'c'.repeat(64)}`,
          base: { candidate: { title: 'base' } },
          ours: { candidate: { title: 'mine' } },
          theirs: { candidate: { title: 'branch' } },
          merged: { candidate: { title: 'mine' } },
          conflicts: [
            {
              id: `sha256:${'d'.repeat(64)}`,
              path: '/candidate/title',
              scope: 'content',
              kind: 'value',
              base: { source: 'base', present: true, value: 'base' },
              ours: { source: 'workspace_draft', present: true, value: 'mine' },
              theirs: { source: 'branch', present: true, value: 'branch' },
            },
          ],
        }}
        onResolve={onResolve}
      />
    );
    expect(screen.getByText('Title')).toBeVisible();
    expect(screen.getByText('branch')).toBeVisible();
    expect(screen.getByText('mine')).toBeVisible();
    expect(screen.queryByText('base')).toBeNull();
    const apply = screen.getByRole('button', { name: 'Update draft' });
    expect(apply).toBeDisabled();
    expect(screen.getByText(/^0 of \d chosen$/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Keep main' }));
    expect(screen.getByRole('button', { name: 'Keep main' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByText(/^1 of \d chosen$/)).toBeVisible();
    expect(screen.queryByText('Needs decision')).toBeNull();
    expect(apply).toBeEnabled();
    fireEvent.click(apply);
    expect(onResolve).toHaveBeenCalledWith([
      { conflict_id: `sha256:${'d'.repeat(64)}`, choice: 'theirs' },
    ]);
  });

  it('keeps typed resolutions separate, counts only valid choices and preserves edits on retry', () => {
    const onResolve = vi.fn();
    const conflicts = [
      ['/timeout', 30, 60, 45],
      ['/name', 'base', 'mine', 'branch'],
    ] as const;
    const preparation = {
      refName: 'main',
      conflicts: conflicts.map(([path, base, ours, theirs]) => ({
        id: path,
        path,
        scope: 'content',
        kind: 'value',
        base: { source: 'base', present: true, value: base },
        ours: { source: 'workspace_draft', present: true, value: ours },
        theirs: { source: 'branch', present: true, value: theirs },
      })),
    } as WorkspaceReconciliationPreparation;
    const renderEditor = (disabled: boolean) => (
      <WorkspaceReconciliationResolver
        disabled={disabled}
        preparation={preparation}
        onResolve={onResolve}
      />
    );
    const { rerender } = render(renderEditor(false));
    const apply = screen.getByRole('button', { name: 'Update draft' });
    const [timeout, name] = screen.getAllByRole('button', { name: 'Write my own' });
    fireEvent.click(timeout!);
    const input = screen.getByRole('textbox', { name: 'My own value for Timeout' });
    expect(input).toHaveValue('60');
    fireEvent.click(name!);
    fireEvent.change(screen.getByRole('textbox', { name: 'My own value for Name' }), {
      target: { value: '007' },
    });
    for (const value of ['', '50s', '1e309']) {
      fireEvent.change(input, { target: { value } });
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid number.');
      expect(screen.getByText(/^1 of \d chosen$/)).toBeVisible();
      expect(apply).toBeDisabled();
      fireEvent.click(apply);
      expect(onResolve).not.toHaveBeenCalled();
    }
    fireEvent.change(input, { target: { value: '50' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(apply).toBeEnabled();
    fireEvent.click(apply);
    expect(onResolve).toHaveBeenCalledWith([
      { conflict_id: '/timeout', choice: 'custom', value: 50 },
      { conflict_id: '/name', choice: 'custom', value: '007' },
    ]);
    rerender(renderEditor(true));
    expect(input).toBeDisabled();
    expect(apply).toBeDisabled();
    rerender(renderEditor(false));
    expect(input).toHaveValue('50');
    fireEvent.click(screen.getAllByRole('button', { name: 'Keep main' })[0]!);
    fireEvent.click(apply);
    expect(onResolve).toHaveBeenLastCalledWith([
      { conflict_id: '/timeout', choice: 'theirs' },
      { conflict_id: '/name', choice: 'custom', value: '007' },
    ]);
    fireEvent.click(timeout!);
    expect(screen.getByRole('textbox', { name: 'My own value for Timeout' })).toHaveValue('50');
  });

  it('shows only the changed keyed collection item', () => {
    const onResolve = vi.fn();
    render(
      <WorkspaceReconciliationResolver
        disabled={false}
        preparation={{
          schema: 't3x.application/workspace-reconciliation-preparation/v1',
          preparationDigest: `sha256:${'a'.repeat(64)}`,
          workspaceRevision: 4,
          refName: 'main',
          baseHead: `sha256:${'b'.repeat(64)}`,
          currentRefHead: `sha256:${'c'.repeat(64)}`,
          base: {},
          ours: {},
          theirs: {},
          merged: {},
          conflicts: [
            {
              id: `sha256:${'d'.repeat(64)}`,
              path: '/content/trees',
              scope: 'content',
              kind: 'collection',
              base: {
                source: 'base',
                present: true,
                value: [
                  { key: 'unchanged-item', slots: { title: 'common-value' } },
                  { key: 'ai_qa', slots: { title: 'base-title' } },
                ],
              },
              ours: {
                source: 'workspace_draft',
                present: true,
                value: [
                  { key: 'unchanged-item', slots: { title: 'common-value' } },
                  { key: 'ai_qa', slots: { title: 'draft-title' } },
                ],
              },
              theirs: {
                source: 'branch',
                present: true,
                value: [
                  { key: 'unchanged-item', slots: { title: 'common-value' } },
                  { key: 'ai_qa', slots: { title: 'branch-title' } },
                ],
              },
            },
          ],
        }}
        onResolve={onResolve}
      />
    );

    expect(screen.queryByText(/common-value/)).not.toBeInTheDocument();
    expect(screen.queryByText(/unchanged-item/)).not.toBeInTheDocument();
    expect(screen.getByRole('listitem')).toHaveTextContent('draft-title');
    expect(screen.getByRole('listitem')).toHaveTextContent('branch-title');
    expect(screen.getByText('Ai qa › Title')).toBeInTheDocument();
    expect(document.querySelector('pre')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Write my own' }));
    const title = screen.getByRole('textbox', { name: 'My own value for Ai qa › Title' });
    expect(title).toHaveValue('draft-title');
    fireEvent.change(title, { target: { value: 'combined' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update draft' }));
    expect(onResolve).toHaveBeenCalledWith([
      {
        conflict_id: `sha256:${'d'.repeat(64)}`,
        choice: 'custom',
        value: [
          { key: 'unchanged-item', slots: { title: 'common-value' } },
          { key: 'ai_qa', slots: { title: 'combined' } },
        ],
      },
    ]);
  });

  it.each([
    ['/trip/days/[date=2 March]/plan', 'Trip › Days › 2 March › Plan'],
    ['/content/trees/[key=trip]/children/[key=food]/slots/place', 'Trip › Food › Place'],
  ])('names the place %s as people know it', (path, name) => {
    const side = (source: 'base' | 'workspace_draft' | 'branch', value: string) => ({
      source,
      present: true,
      value,
    });
    render(
      <WorkspaceReconciliationResolver
        disabled={false}
        preparation={{
          schema: 't3x.application/workspace-reconciliation-preparation/v1',
          preparationDigest: `sha256:${'a'.repeat(64)}`,
          workspaceRevision: 4,
          refName: 'main',
          baseHead: null,
          currentRefHead: null,
          base: {},
          ours: {},
          theirs: {},
          merged: {},
          conflicts: [
            {
              id: `sha256:${'d'.repeat(64)}`,
              path,
              scope: 'content',
              kind: 'value',
              base: side('base', 'Beach'),
              ours: side('workspace_draft', 'Boat'),
              theirs: side('branch', 'Hike'),
            },
          ],
        }}
        onResolve={() => {}}
      />
    );
    expect(screen.getByRole('group', { name: `Choose ${name}` })).toBeInTheDocument();
  });

  it('shows a compact Schema contract choice instead of raw JSON', () => {
    const snapshot = (name: string, version: string) => ({
      status: 'bound',
      schemaHash: `sha256:${name}`,
      definition: { name, nodes: { hidden: { slots: { title: { type: 'string' } } } } },
      bindings: [{ canonicalName: name, schemaName: name, version }],
    });
    render(
      <WorkspaceReconciliationResolver
        disabled={false}
        preparation={{
          schema: 't3x.application/workspace-reconciliation-preparation/v1',
          preparationDigest: `sha256:${'a'.repeat(64)}`,
          workspaceRevision: 4,
          refName: 'main',
          baseHead: `sha256:${'b'.repeat(64)}`,
          currentRefHead: `sha256:${'c'.repeat(64)}`,
          base: {},
          ours: {},
          theirs: {},
          merged: {},
          conflicts: [
            {
              id: `sha256:${'d'.repeat(64)}`,
              path: '/schema',
              scope: 'schema',
              kind: 'schema',
              base: { source: 'base', present: true, value: snapshot('Base contract', 'r1') },
              ours: {
                source: 'workspace_draft',
                present: true,
                value: snapshot('My contract', 'r2'),
              },
              theirs: {
                source: 'branch',
                present: true,
                value: snapshot('Branch contract', 'r3'),
              },
            },
          ],
        }}
        onResolve={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: 'Write my own' })).toBeNull();
    expect(screen.getByText('Schema')).toBeInTheDocument();
    const row = screen.getByRole('listitem');
    expect(row).toHaveTextContent('My contract · r2');
    expect(row).toHaveTextContent('Branch contract · r3');
    expect(screen.queryByText(/hidden/)).not.toBeInTheDocument();
    expect(document.querySelector('pre')).not.toBeInTheDocument();
  });
});
