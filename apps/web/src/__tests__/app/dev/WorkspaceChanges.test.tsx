// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { designSample, sample } from '@/app/dev/workspace-shell/sample';
import { WorkspacePreview } from '@/app/dev/workspace-shell/WorkspacePreview';
import { ChangeDetails } from '@/components/workspace-shell/cards/ChangeDetails';
import { WorkspaceShell } from '@/components/workspace-shell/WorkspaceShell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { renderDesignSample } from './renderDesignSample';

const { changeTools, networkDiscussion, initialSession } = designSample;
const { draft, local } = sample;

afterEach(cleanup);

const savedName = '网络设置 · 草稿差异';
const localName = '网络设置 · 本地差异';
const panel = () => screen.getByRole('tabpanel');
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('Change details', () => {
  it('uses the workspace, object, stages and exact ordered endpoints, never a label or position', () => {
    const renamed = { ...draft, name: '新名称', path: 'new.path' };
    expect(comparisonId(renamed)).toBe(comparisonId(draft));
    const targets = [
      draft,
      local,
      { ...draft, project: 'other' },
      { ...draft, branch: 'other' },
      { ...draft, workspace: 'other' },
      { ...draft, objectId: 'other' },
      { ...draft, from: draft.to, to: draft.from },
      { ...draft, from: { kind: 'local', id: 'A' } as const },
      { ...draft, from: { kind: 'commit', id: 'B' } as const },
      { ...draft, to: { kind: 'draft', revision: 8 } as const },
    ];
    expect(new Set(targets.map(comparisonId)).size).toBe(targets.length);
  });

  it('distinguishes missing, empty and failed reads, and presents no simulated write', () => {
    const { rerender } = renderDesignSample(
      <ChangeDetails comparison={{ ...draft, result: { status: 'loading' } }} />
    );
    expect(screen.getByRole('status')).toHaveTextContent('正在读取');
    rerender(
      <ChangeDetails
        comparison={{ ...draft, result: { status: 'unavailable', missing: 'from' } }}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent('无法读取基线提交 A');
    expect(screen.queryByText('0 个字段')).toBeNull();
    rerender(<ChangeDetails comparison={{ ...draft, result: { status: 'ready', changes: [] } }} />);
    expect(screen.getByRole('status')).toHaveTextContent('没有字段变化');
    expect(screen.getByText('0 个字段')).toBeVisible();
    rerender(<ChangeDetails comparison={draft} />);
    expect(screen.getByText('空字符串')).toBeVisible();
    expect(screen.getAllByText('无此字段').filter((el) => el.closest('summary'))).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /应用|保存|提交/ })).toBeNull();
    click('版本详情');
    expect(screen.getByText('t3x-dev/project-notes')).toBeVisible();
    expect(screen.getByText('main')).toBeVisible();
  });

  it('keeps a separate tab and expansion per range, including after reordering the tools', () => {
    const tools = changeTools(initialSession);
    const props = {
      threads: [{ id: 'test', name: '测试', messages: networkDiscussion }],
      current: 'test',
      title: '测试',
      appearance: 'inset' as const,
      onMessage: () => {},
    };
    const { rerender } = renderDesignSample(<WorkspaceShell {...props} tools={tools} />);
    fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '先别发送' } });
    click(savedName);
    fireEvent.click(within(panel()).getByText('超时时间'));
    expect(within(panel()).getByText('client.network.timeoutSeconds')).toBeVisible();
    click('查看本地差异');
    expect(panel()).toHaveAccessibleName(localName);
    expect(within(panel()).getByText('90 秒')).toBeVisible();
    expect(within(panel()).getByText('client.network.timeoutSeconds')).not.toBeVisible();
    rerender(<WorkspaceShell {...props} tools={[...tools].reverse()} />);
    click('添加工具');
    fireEvent.click(
      within(screen.getByRole('tabpanel', { name: '选择工具' })).getByRole('button', {
        name: new RegExp(savedName),
      })
    );
    expect(panel()).toHaveAccessibleName(savedName);
    expect(within(panel()).getByText('client.network.timeoutSeconds')).toBeVisible();
    expect(panel()).not.toHaveTextContent('90 秒');
    click(localName);
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      savedName,
      localName,
    ]);
    click('查看草稿差异');
    expect(screen.getByLabelText('输入消息')).toHaveValue('先别发送');
    click('关闭' + savedName);
    click(savedName);
    expect(within(panel()).getByText('client.network.timeoutSeconds')).not.toBeVisible();
  });

  it('pins the old draft and local view until a newer revision is explicitly opened', () => {
    render(<WorkspacePreview />);
    click(savedName);
    click('版本详情');
    click('查看本地差异');
    click('样稿控制');
    click('模拟草稿更新');
    click('关闭样稿控制');
    expect(panel()).toHaveTextContent('打开时的本地副本 L1');
    expect(panel()).not.toHaveTextContent('未保存');
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    click('查看修订 8');
    expect(panel()).toHaveTextContent('工作区修订 8');
    expect(within(panel()).getByText('90 秒')).toBeVisible();
    expect(within(panel()).getByText('空值 (null)')).toBeVisible();
    fireEvent.click(within(panel()).getByText('重试策略'));
    expect(within(panel()).getByText('client.network.retryPolicy')).toBeVisible();
    click('查看修订 7');
    expect(panel()).toHaveTextContent('工作区修订 7');
    expect(within(panel()).getByText('60 秒')).toBeVisible();
    expect(within(panel()).getByText('network-settings')).toBeVisible();
    click('网络设置 · 草稿差异 8');
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    expect(within(panel()).getByText('client.network.retryPolicy')).toBeVisible();
  });
});
