// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FileText } from 'lucide-react';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkspacePreview } from '@/app/dev/workspace-shell/WorkspacePreview';
import { resolveTool, type Thread, type Tool } from '@/components/workspace-shell/shell';
import { WorkspaceShell } from '@/components/workspace-shell/WorkspaceShell';
import { renderDesignSample } from './renderDesignSample';

afterEach(cleanup);

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const picker = () => within(screen.getByRole('tabpanel', { name: '选择工具' }));
const pick = (name: string | RegExp) => fireEvent.click(picker().getByRole('button', { name }));
const search = () => picker().getByRole('searchbox');
const type = (value: string) => fireEvent.change(search(), { target: { value } });

const thread: Thread = {
  id: 'test',
  name: '工作记录',
  messages: [
    { id: 'original', author: 'assistant', text: '旧链接', references: ['first', 'lost'] },
  ],
};
const props = {
  title: '测试',
  appearance: 'inset' as const,
  threads: [thread],
  current: thread.id,
  onMessage: () => {},
};
const merged: Tool = {
  id: 'card',
  aliases: ['first', 'second'],
  label: '合并后的卡',
  entries: [{ label: '开始', section: 'common' }],
  icon: FileText,
  tone: 'purple',
  render: ({ openTool }) => (
    <>
      <input aria-label="填写意见" />
      <button type="button" onClick={() => openTool('second')}>
        原来的另一个入口
      </button>
    </>
  ),
};

describe('Workspace tool choices', () => {
  it('opens a search result by keyboard and lets Escape cancel without side effects', async () => {
    render(<WorkspacePreview />);
    click('打开工具');
    expect(search()).toHaveFocus();
    expect(picker().getByRole('heading', { name: '更多工具' })).toBeVisible();
    expect(picker().getByRole('button', { name: '离线查看' })).toBeVisible();
    expect(picker().queryByRole('button', { name: '更多工具' })).toBeNull();
    type('找不到的关键词');
    expect(picker().getByText(/没有匹配/)).toBeVisible();
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(screen.getAllByRole('tab')).toEqual([screen.getByRole('tab', { name: '选择工具' })]);
    pick('清空搜索');
    expect(search()).toHaveFocus();
    expect(picker().getByRole('button', { name: '离线查看' })).toBeVisible();
    type('  CLIENT.network.timeoutSeconds    修订７  ');
    expect(picker().getByRole('button', { name: /查看变更.*网络设置/ })).toBeVisible();
    fireEvent.keyDown(search(), { key: 'Enter', isComposing: true });
    expect(screen.getAllByRole('tab')).toEqual([screen.getByRole('tab', { name: '选择工具' })]);
    expect(search()).toHaveFocus();
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(screen.getAllByRole('tab')).toEqual([screen.getByRole('tab', { name: '选择工具' })]);
    const options = picker()
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-label') !== '清空搜索');
    expect(options[0]).toHaveFocus();
    fireEvent.keyDown(options[0], { key: 'ArrowDown' });
    expect(options[1]).toHaveFocus();
    fireEvent.keyDown(options[1], { key: 'ArrowUp' });
    fireEvent.keyDown(options[0], { key: 'ArrowUp' });
    expect(search()).toHaveFocus();
    type('CLIENT.network.timeoutSeconds 修订７ 变更');
    fireEvent.keyDown(search(), { key: 'Enter' });
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: '网络设置 · 草稿差异' })).toHaveFocus()
    );
    click('添加工具');
    expect(search()).toHaveValue('');
    type('离线查看');
    fireEvent.keyDown(search(), { key: 'Escape' });
    await waitFor(() => expect(screen.getByRole('button', { name: '添加工具' })).toHaveFocus());
    expect(screen.getAllByRole('tab')).toHaveLength(1);
  });

  it('keeps one chooser while browsing tabs and replaces it with the selected destination', () => {
    render(<WorkspacePreview />);
    click('离线查看');
    const input = screen.getByLabelText('目标用户');
    fireEvent.change(input, { target: { value: '上班途中' } });
    click('功能清单');
    fireEvent.mouseDown(screen.getByRole('tab', { name: '离线查看' }), { button: 0 });
    click('添加工具');
    expect(screen.queryByRole('dialog')).toBeNull();
    type('编辑内容');
    fireEvent.mouseDown(screen.getByRole('tab', { name: '功能清单' }), { button: 0 });
    click('添加工具');
    click('添加工具');
    expect(search()).toHaveValue('编辑内容');
    expect(search()).toHaveFocus();
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(screen.getByRole('tab', { name: '功能清单' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.mouseDown(screen.getByRole('tab', { name: '离线查看' }), { button: 0 });
    click('添加工具');
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(screen.getByRole('tab', { name: '离线查看' })).toHaveAttribute('aria-selected', 'true');
    click('添加工具');
    type('离线查看');
    pick(/离线查看已打开/);
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByLabelText('目标用户')).toBe(input);
    expect(input).toHaveValue('上班途中');
  });

  it('moves current actions forward without moving open tabs, old message links or pinned results', () => {
    render(<WorkspacePreview />);
    click('网络设置 · 草稿差异');
    click('版本详情');
    click('样稿控制');
    click('模拟草稿更新');
    click('关闭样稿控制');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('工作区修订 7');
    click('添加工具');
    expect(picker().queryByText('网络设置 · 草稿差异 7')).toBeNull();
    expect(picker().queryByText('网络设置 · 本地差异 L1')).toBeNull();
    pick(/查看变更.*草稿差异 8/);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('工作区修订 8');
    click('添加工具');
    type('修订 7');
    pick(/查看变更.*草稿差异 7/);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('network-settings');
    click('关闭网络设置 · 草稿差异 7');
    click('网络设置 · 草稿差异 7');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('工作区修订 7');
    expect(screen.getAllByRole('tab')).toHaveLength(2);
  });

  it('maintains one live input across two former actions, a hidden menu item and a reordered catalog', () => {
    const other = { ...merged, id: 'unrelated', aliases: [], entries: [], label: '其他' };
    const { rerender } = renderDesignSample(<WorkspaceShell {...props} tools={[merged, other]} />);
    expect(screen.getByText('无法找到原引用')).toBeVisible();
    click('合并后的卡');
    const input = screen.getByLabelText('填写意见');
    fireEvent.change(input, { target: { value: '保留我的修改' } });
    click('原来的另一个入口');
    click('添加工具');
    pick(/开始/);
    rerender(<WorkspaceShell {...props} tools={[other, { ...merged, entries: [] }]} />);
    click('添加工具');
    expect(picker().queryByText('开始')).toBeNull();
    fireEvent.keyDown(search(), { key: 'Escape' });
    click('收起工具');
    click('合并后的卡');
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    expect(screen.getByLabelText('填写意见')).toBe(input);
    expect(input).toHaveValue('保留我的修改');
  });

  it('never resolves an ambiguous former reference by tool order or silently changes an open target', () => {
    const other = { ...merged, id: 'other', label: '另一对象' };
    expect(resolveTool([other, merged], 'first')).toBeUndefined();
    expect(resolveTool([merged, other], 'first')).toBeUndefined();
    expect(resolveTool([other, merged], 'card')).toBe(merged);
    const { rerender } = renderDesignSample(<WorkspaceShell {...props} tools={[merged]} />);
    click('合并后的卡');
    rerender(<WorkspaceShell {...props} tools={[]} />);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('无法找到原对象或版本');
    click('关闭内容不可用');
    expect(screen.queryByRole('tab')).toBeNull();
  });
});
