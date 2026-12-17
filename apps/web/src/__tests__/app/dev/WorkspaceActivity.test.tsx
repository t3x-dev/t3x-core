// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkspacePreview } from '@/app/dev/workspace-shell/WorkspacePreview';

afterEach(cleanup);
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const card = () => screen.getByRole('tabpanel');
const openTool = (name: string) =>
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
const row = (name: string) => within(card()).getByRole('article', { name });
const follow = (item: string, link: string) =>
  fireEvent.click(within(row(item)).getByRole('button', { name: link }));
const update = () => {
  click('样稿控制');
  openTool('模拟草稿更新');
};

describe('Operation records and receipts', () => {
  it('separates an individual save from the cumulative draft comparison after an update', () => {
    render(<WorkspacePreview />);
    click('保存回执 · 修订 7');
    expect(card()).toHaveTextContent('30 秒改为 60 秒');
    expect(card()).not.toHaveTextContent('90 秒');
    update();
    expect(card()).toHaveAccessibleName('保存回执 · 修订 7');
    expect(card()).not.toHaveTextContent('90 秒');
    click('本次差异');
    expect(card()).toHaveTextContent('4 个字段');
    click('保存回执 · 修订 8');
    expect(card()).toHaveTextContent('工作区修订 8');
    click('本次差异');
    expect(card()).toHaveTextContent('9 个字段');
    expect(card()).toHaveTextContent('修订 7');
    expect(card()).toHaveTextContent('修订 8');
    expect(card()).toHaveTextContent('60 秒');
    expect(card()).not.toHaveTextContent('30 秒');
    fireEvent.click(within(card()).getByText('超时时间'));
    click('查看草稿累计差异');
    expect(card()).toHaveTextContent('12 个字段');
    expect(card()).toHaveTextContent('基线提交 A');
    expect(card()).toHaveTextContent('30 秒');
    click('网络设置 · 草稿差异 8');
    expect(card()).toHaveAccessibleName('网络设置 · 草稿差异 8');
    click('保存回执 · 修订 8');
    click('本次差异');
    expect(within(card()).getByText('client.network.timeoutSeconds')).toBeVisible();
    expect(screen.getAllByRole('tab')).toHaveLength(5);
  });

  it('adds the new event once and keeps every old record associated with its original source', () => {
    render(<WorkspacePreview />);
    click('打开工具');
    openTool('操作记录');
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(row('修改工作副本')).toHaveTextContent('本地副本 L1');
    update();
    expect(card()).toHaveAccessibleName('操作记录');
    expect(screen.getAllByRole('article')).toHaveLength(4);
    follow('准备固定审阅', '查看快照');
    expect(card()).toHaveTextContent('固定审阅 S1');
    expect(card()).toHaveTextContent('60 秒');
    click('保存回执 · 修订 7');
    click('操作记录');
    follow('修改工作副本', '当时的副本');
    expect(card()).toHaveTextContent('更新前的本地副本 L1');
    expect(card()).toHaveTextContent('90 秒');
    expect(card()).toHaveTextContent('空值 (null)');
    click('添加工具');
    openTool('操作记录已打开');
    follow('保存网络设置', '保存回执');
    click('草稿内容');
    expect(card()).toHaveTextContent('工作区修订 8');
    expect(card()).toHaveTextContent('网络恢复后重试');
    click('保存回执 · 修订 8');
    click('操作记录');
    follow('保存对话中的修改', '保存回执');
    expect(card()).toHaveAccessibleName('保存回执 · 修订 7');
    expect(screen.getAllByRole('tab')).toHaveLength(6);
  });
});
