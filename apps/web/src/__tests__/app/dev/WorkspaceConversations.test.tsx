// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspacePreview } from '@/app/dev/workspace-shell/WorkspacePreview';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const input = (name: string) => screen.getByRole('textbox', { name });
const write = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const search = (value: string) =>
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索会话' }), { target: { value } });
const menu = async (name: string) => {
  fireEvent.keyDown(button(name + '的操作'), { key: 'Enter' });
  return within(await screen.findByRole('menu'));
};

describe('Project conversations', () => {
  it('keeps one sidebar across style changes and removes it from keyboard navigation when closed', async () => {
    render(<WorkspacePreview />);
    const sidebar = () => screen.queryByRole('navigation', { name: '项目与会话' });
    expect(sidebar()).toBeNull();
    write('输入消息', '稍后发送');
    click('打开会话侧栏');
    const original = sidebar();
    search('同步策略');
    click('样稿控制');
    for (const style of ['双卡', '通栏', '右侧嵌板']) {
      click(style);
      expect(sidebar()).toBe(original);
      expect(screen.getByRole('searchbox', { name: '搜索会话' })).toHaveValue('同步策略');
      expect(input('输入消息')).toHaveValue('稍后发送');
    }
    click('收起会话侧栏');
    expect(sidebar()).toBeNull();
    expect(original?.closest('[inert]')).not.toBeNull();
    await waitFor(() => expect(button('打开会话侧栏')).toHaveFocus());
    click('打开会话侧栏');
    expect(screen.getByRole('searchbox', { name: '搜索会话' })).toHaveFocus();
    expect(button('同步策略')).toBeVisible();
  });

  it('retains the input per conversation and independent instances of the same tool per project', () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    render(<WorkspacePreview />);
    write('输入消息', '暂未发送');
    click('打开会话侧栏');
    expect(screen.queryByRole('dialog')).toBeNull();
    click('同步策略');
    click('下载管理');
    const product = input('目标用户');
    write('目标用户', '出差同事');
    click('需求讨论');
    expect(input('输入消息')).toHaveValue('暂未发送');
    expect(input('目标用户')).toBe(product);
    click('下载指南');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('使用手册');
    expect(screen.queryByRole('tab')).toBeNull();
    expect(input('输入消息')).toHaveValue('');
    click('下载管理');
    expect(input('目标用户')).toHaveValue('');
    write('目标用户', '手册读者');
    click('专注工具');
    click('同步策略');
    expect(input('目标用户')).toHaveValue('出差同事');
    click('下载指南');
    expect(input('目标用户')).toHaveValue('手册读者');
    expect(input('输入消息')).toHaveFocus();
    expect(screen.getByRole('region', { name: '工作区' })).toHaveAttribute('data-space', 'split');
    expect(fetch).not.toHaveBeenCalled();
    expect(storage).not.toHaveBeenCalled();
  });

  it('keeps project tools and edits private while sharing page appearance', () => {
    render(<WorkspacePreview />);
    click('打开会话侧栏');
    click('打开工具');
    click('编辑内容');
    write('超时时间', '120');
    click('下载指南');
    click('打开工具');
    expect(screen.queryByRole('button', { name: '编辑内容' })).toBeNull();
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent('网络设置');
    fireEvent.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: '样稿控制' }));
    expect(screen.queryByRole('button', { name: '模拟草稿更新' })).toBeNull();
    click('双卡');
    click('应用到本页');
    click('需求讨论');
    expect(screen.getByRole('region', { name: '工作区' })).toHaveAttribute(
      'data-appearance',
      'cards'
    );
    expect(input('超时时间')).toHaveValue('120');
  });

  it('finds messages in a folded project, creates a chat there and titles it from the first send', () => {
    render(<WorkspacePreview />);
    click('打开会话侧栏');
    expect(screen.getByRole('searchbox', { name: '搜索会话' })).toHaveFocus();
    click('使用手册');
    expect(screen.queryByRole('button', { name: '下载指南' })).toBeNull();
    search('不存在的词');
    expect(screen.getByText('没有找到匹配的会话')).toBeVisible();
    search('出发前');
    expect(button('下载指南')).toHaveTextContent('出发前');
    expect(screen.queryByRole('button', { name: '同步策略' })).toBeNull();
    click('下载指南');
    expect(screen.getByRole('log')).toHaveAccessibleName('下载指南');
    expect(screen.getByRole('searchbox', { name: '搜索会话' })).toHaveValue('');
    click('在产品需求中新建对话');
    expect(input('输入消息')).toHaveFocus();
    write('输入消息', '保存策略');
    click('发送模拟消息');
    write('输入消息', '每五分钟保存一次');
    click('发送模拟消息');
    expect(screen.getByRole('log')).toHaveAccessibleName('保存策略');
    click('新对话');
    expect(screen.getByRole('log')).not.toHaveTextContent('每五分钟');
    search('每五分钟');
    expect(
      within(screen.getByRole('region', { name: '产品需求' })).getByRole('button', {
        name: '保存策略',
      })
    ).toBeVisible();
    click('保存策略');
    expect(screen.getByRole('log')).toHaveTextContent('每五分钟保存一次');
  });

  it('pins and renames without switching the current thread or replacing an unsent message', async () => {
    render(<WorkspacePreview />);
    click('打开会话侧栏');
    write('输入消息', '还没写完');
    fireEvent.click((await menu('同步策略')).getByRole('menuitem', { name: '置顶' }));
    const list = within(screen.getByRole('region', { name: '产品需求' })).getByRole('list');
    await waitFor(() => expect(list.firstElementChild).toHaveTextContent('同步策略'));
    fireEvent.click((await menu('同步策略')).getByRole('menuitem', { name: '取消置顶' }));
    await waitFor(() => expect(list.firstElementChild).toHaveTextContent('需求讨论'));
    fireEvent.click((await menu('需求讨论')).getByRole('menuitem', { name: '重命名' }));
    write('会话名称', '放弃的修改');
    fireEvent.keyDown(input('会话名称'), { key: 'Escape' });
    expect(button('需求讨论')).toBeVisible();
    fireEvent.click((await menu('需求讨论')).getByRole('menuitem', { name: '重命名' }));
    write('会话名称', '  离线阅读  ');
    click('确认重命名');
    expect(screen.getByRole('log')).toHaveAccessibleName('离线阅读');
    click('收起会话侧栏');
    await waitFor(() => expect(button('打开会话侧栏')).toHaveFocus());
    expect(input('输入消息')).toHaveValue('还没写完');
  });
});
