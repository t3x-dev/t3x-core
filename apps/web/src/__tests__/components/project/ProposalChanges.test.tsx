// @vitest-environment jsdom
import '@testing-library/jest-dom';
import type { TransitionProtocolValue, WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProposalList, ProposalSummary } from '@/components/workspace-shell/live/ProposalChanges';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';

vi.mock('next/navigation', () => ({ usePathname: () => '/team/plan/workspace-shell' }));

afterEach(cleanup);

const group = 'content/trees/[key=candidate]/children/[key=evals]/children/[key=no_actions]/slots';
const examples: WorkspaceAuthoringCard[] = [
  { nodeId: 'a', path: group + '/expected_output', before: 'Old wording', after: 'New wording' },
  { nodeId: 'b', path: group + '/assertions', after: ['First', 'Second', 'Third', 'Fourth'] },
  { nodeId: 'c', path: 'network/retries', before: 0 },
];

describe('Shell proposal lists', () => {
  it('lists a few changes flat, separates edit kinds, and reveals exact paths and values on demand', () => {
    render(<ProposalList changes={proposalChanges(examples)} />);
    for (const label of ['3 changes', '1 added', '1 updated', '1 removed'])
      expect(screen.getByText(label)).toBeVisible();
    expect(screen.getByText('No actions › Expected output')).toBeVisible();
    expect(screen.getByText('Old').tagName).toBe('MARK');
    expect(screen.getByText('Old').closest('[data-side]')).toHaveTextContent('Old wording');
    expect(screen.getByText('New').closest('[data-kind]')).toHaveTextContent(
      '~Old wording→New wording'
    );
    expect(screen.getByText('0')).toBeVisible();
    expect(screen.getByText('+ 1 more')).toBeVisible();
    expect(screen.queryByText('Fourth')).toBeNull();
    expect(screen.queryByText('candidate/evals/no_actions/assertions')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Assertions · added/ }));
    expect(screen.getByText('candidate/evals/no_actions/assertions')).toBeVisible();
    expect(screen.getByText(/Fourth/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Assertions · added/ }));
    expect(screen.queryByText('candidate/evals/no_actions/assertions')).toBeNull();
  });

  it('summarizes a large receipt before listing fields, and preserves counts through folding', async () => {
    const cards = Array.from({ length: 69 }, (_, i) => ({
      path: 'area' + Math.floor(i / 6) + '/field' + i,
      nodeId: String(i),
      after: 'Value ' + i,
    }));
    render(<ProposalList changes={proposalChanges(cards)} />);
    expect(screen.getByText('69 changes')).toBeVisible();
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(12);
    expect(screen.queryByText('Value 0')).toBeNull();
    const last = screen.getByRole('button', { name: /^Area11 ·/ });
    const reveal = vi.fn();
    last.closest('section')!.scrollIntoView = reveal;
    fireEvent.click(last);
    await waitFor(() => expect(reveal).toHaveBeenCalledWith({ block: 'nearest' }));
    expect(screen.getByText('Value 68')).toBeVisible();
    expect(screen.queryByText('Value 0')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByText('Value 0')).toBeVisible();
    expect(screen.getByText('69 changes')).toBeVisible();
  });

  it('names the exact values that changed inside a list or mapping', () => {
    const slots = 'content/trees/[key=candidate]/children/[key=spec]/slots';
    const web = {
      name: 'web',
      image: 'nginx:1.27',
      env: [{ name: 'MODE', value: 'live' }],
      labels: { 'app.kubernetes.io/name': 'web' },
    };
    const rows = (before: TransitionProtocolValue, after: TransitionProtocolValue) =>
      proposalChanges([{ nodeId: 'a', path: slots + '/containers', before, after }]).groups.flatMap(
        (group) => group.rows.map(({ label, name, ...row }) => [label, name, row.before, row.after])
      );
    const path = 'candidate/spec/containers/[0]/';
    const level = { name: 'LOG_LEVEL', value: 'info' };
    expect(
      rows(
        [web],
        [
          {
            ...web,
            image: 'nginx:1.28',
            env: [...web.env, level],
            labels: { 'app.kubernetes.io/name': 'site' },
          },
        ]
      )
    ).toEqual([
      [path + 'image', 'Image', 'nginx:1.27', 'nginx:1.28'],
      [path + 'env', 'Env', web.env, [...web.env, level]],
      [path + 'labels/"app.kubernetes.io/name"', '"app.kubernetes.io/name"', 'web', 'site'],
    ]);
    // A removed first entry shifts the rest, so the whole list is the honest change.
    const sidecar = { name: 'sidecar', image: 'proxy:1' };
    expect(rows([web, sidecar], [sidecar])).toEqual([
      ['candidate/spec/containers', 'Containers', [web, sidecar], [sidecar]],
    ]);
  });

  it('lets one long group grow in batches without excluding the last change', () => {
    const cards = Array.from({ length: 17 }, (_, i) => ({
      path: 'network/field_' + i,
      nodeId: String(i),
      after: 'Value ' + i,
    }));
    render(<ProposalList changes={proposalChanges(cards)} />);
    expect(screen.getByText('Value 7')).toBeVisible();
    expect(screen.queryByText('Value 8')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Show 8 more/ }));
    expect(screen.getByText('Value 15')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Show 1 more/ }));
    expect(screen.getByText('Value 16')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Show/ })).toBeNull();
  });

  it('marks only the revised words and reads structured assertions without raw JSON', async () => {
    const before = '请提取全部行动项，并在每条行动项旁标明负责人。';
    const after = '请提取明确行动项，并在每条行动项旁标明负责人。';
    const { container } = render(
      <ProposalList
        changes={proposalChanges([
          { nodeId: 'a', path: 'rule/description', before, after },
          {
            nodeId: 'b',
            path: 'case/assertions',
            after: [{ matches: '检查投影设备' }, { excludes: '已打扫会议室' }],
          },
        ])}
      />
    );
    expect(Array.from(container.querySelectorAll('mark'), (node) => node.textContent)).toEqual([
      '全部',
      '明确',
    ]);
    expect(container.querySelector('[data-side="before"]')).toHaveTextContent(before);
    expect(container.querySelector('[data-side="after"]')).toHaveTextContent(after);
    fireEvent.click(screen.getByRole('button', { name: /Assertions · added/ }));
    expect(screen.getByRole('cell', { name: '检查投影设备' })).toBeVisible();
    expect(screen.getByRole('cell', { name: '已打扫会议室' })).toBeVisible();
    expect(container.querySelector('pre')).toBeNull();
    fireEvent.click(screen.getByText('Raw JSON'));
    const raw = (await screen.findByText('"excludes"')).closest('pre');
    expect(raw).toBeVisible();
    expect(JSON.parse(raw!.textContent!)).toEqual({
      after: [{ matches: '检查投影设备' }, { excludes: '已打扫会议室' }],
    });
  });

  it('keeps typed values distinct, including empty strings and null', () => {
    render(
      <ProposalList
        changes={proposalChanges([
          { nodeId: 'typed', path: 'network/timeout', before: '60', after: 60 },
          { nodeId: 'null', path: 'network/owner', before: '', after: null },
        ])}
      />
    );
    expect(screen.getByText('"60"')).toBeVisible();
    expect(screen.getByText('60')).toBeVisible();
    expect(screen.getByText('""')).toBeVisible();
    expect(screen.getByText('null')).toBeVisible();
  });

  it('lists the places of a large change and accounts for all 29 fields', () => {
    const card = (path: string) => ({ nodeId: path, path: 'candidate/' + path, after: 'new' });
    const cards = [
      ...['one', 'two', 'three'].map((key) => card('instructions/' + key)),
      card('checks/required'),
      card('manifest/format'),
      ...Array.from({ length: 6 }, (_, i) =>
        ['title', 'input', 'expected', 'assertions'].map((key) =>
          card('evals/case_' + i + '/' + key)
        )
      ).flat(),
    ];
    render(<ProposalSummary cards={cards} />);
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Instructionsnew3 changes',
      'Checksnew1 change',
      'Manifestnew1 change',
      'Case 0new4 changes',
      'Case 1new4 changes',
    ]);
    fireEvent.click(screen.getByRole('button', { name: '4 more' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(9);
    expect(proposalChanges(cards).total).toBe(29);
  });

  it('keeps the chat summary short and shows an explicit empty state', () => {
    const { rerender } = render(<ProposalSummary cards={examples} />);
    for (const count of ['1 added', '1 updated', '1 removed'])
      expect(screen.getByText(count)).toBeVisible();
    for (const place of ['No actions › Expected output', 'No actions › Assertions'])
      expect(screen.getByText(place)).toBeVisible();
    // An update shows both values, and a removal shows what is gone.
    const update = screen.getByText('No actions › Expected output').closest('li')!;
    expect(within(update).getByRole('img', { name: 'to' })).toBeVisible();
    expect(update).toHaveTextContent('New wording');
    expect(screen.getByText('Network › Retries').closest('li')).toHaveTextContent('−0');
    rerender(
      <ProposalSummary
        cards={[{ nodeId: 'l', path: 'tools/points', before: ['a'], after: ['a', 'b'] }]}
      />
    );
    expect(screen.getByText('Tools › Points').closest('li')).toHaveTextContent(
      '+b1 other item unchanged'
    );
    rerender(<ProposalList changes={proposalChanges([])} />);
    expect(screen.getByText('No content changes.')).toBeVisible();
  });
});
