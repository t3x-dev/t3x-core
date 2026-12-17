// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WorkspaceShellPage from '@/app/dev/workspace-shell/page';
import { WorkspacePreview } from '@/app/dev/workspace-shell/WorkspacePreview';
import { initialLayout, layoutReducer } from '@/components/workspace-shell/shell';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function button(name: string) {
  return screen.getByRole('button', { name });
}
function click(name: string) {
  fireEvent.click(button(name));
}
function input(name: string, value: string) {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
}
function pick(name: string) {
  fireEvent.click(
    within(screen.getByRole('tabpanel')).getByRole('button', {
      name,
    })
  );
}
function tab(name: string) {
  return screen.getByRole('tab', { name });
}
function shell() {
  return screen.getByRole('region', { name: '工作区' });
}

describe('Workspace shell preview', () => {
  it('is unavailable in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(WorkspaceShellPage).toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  });

  it('starts with only Chat and cancels the first tool picker in place', async () => {
    render(<WorkspacePreview />);
    expect(shell()).toHaveAttribute('data-appearance', 'inset');
    expect(shell()).toHaveAttribute('data-space', 'chat');
    expect(screen.queryByRole('tablist')).toBeNull();
    click('打开工具');
    expect(tab('选择工具')).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    await waitFor(() => expect(button('打开工具')).toHaveFocus());
    expect(shell()).toHaveAttribute('data-space', 'chat');
  });

  it('retains both inputs through a reply, a style change, and all space transitions', () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const write = vi.spyOn(window.localStorage, 'setItem');
    render(<WorkspacePreview />);
    input('输入消息', '如果离线时');
    click('离线查看');
    expect(tab('离线查看')).toHaveFocus();
    input('限制条件', '只读');
    click('收起工具');
    expect(button('离线查看')).toHaveFocus();
    click('样稿控制');
    pick('追加示例回复');
    expect(shell()).toHaveAttribute('data-space', 'split');
    expect(screen.getByRole('log').querySelectorAll('strong')).toHaveLength(3);
    pick('双卡');
    expect(shell()).toHaveAttribute('data-appearance', 'cards');
    pick('应用到本页');
    click('关闭样稿控制');
    click('收起工具');
    click('打开工具');
    expect(tab('离线查看')).toHaveFocus();
    click('专注工具');
    expect(screen.queryByRole('log')).toBeNull();
    click('样稿控制');
    pick('通栏');
    pick('应用到本页');
    click('关闭样稿控制');
    expect(shell()).toHaveAttribute('data-space', 'focus');
    expect(shell()).toHaveAttribute('data-appearance', 'continuous');
    click('恢复并排');
    click('离线查看');
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    expect(screen.getByLabelText('限制条件')).toHaveValue('只读');
    expect(screen.getByRole('textbox', { name: '输入消息' })).toHaveValue('如果离线时');
    expect(fetch).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('keeps drafts per thread, tools per workspace, and local messages out of other threads', () => {
    render(<WorkspacePreview />);
    input('输入消息', '第一段');
    click('离线查看');
    input('目标用户', '旅客');
    click('打开会话侧栏');
    click('同步策略');
    expect(screen.getByRole('textbox', { name: '输入消息' })).toHaveValue('');
    expect(tab('离线查看')).toHaveAttribute('aria-selected', 'true');
    input('输入消息', '同步的例子');
    click('发送模拟消息');
    expect(screen.getByRole('log')).toHaveTextContent('同步的例子');
    input('输入消息', '第二段');
    click('跨设备同步');
    input('目标用户', '跨设备的读者');
    click('需求讨论');
    expect(screen.getByRole('log')).not.toHaveTextContent('同步的例子');
    expect(screen.getByRole('textbox', { name: '输入消息' })).toHaveValue('第一段');
    click('离线查看');
    expect(screen.getByRole('textbox', { name: '目标用户' })).toHaveValue('旅客');
    click('预览输入');
    expect(screen.getByRole('region', { name: '输入预览' })).toHaveTextContent('旅客');
    click('返回编辑');
    expect(screen.getByRole('textbox', { name: '目标用户' })).toHaveValue('旅客');
    click('专注工具');
    click('返回对话');
    click('同步策略');
    expect(screen.getByRole('textbox', { name: '输入消息' })).toHaveValue('第二段');
  });

  it('reuses references, preserves a selected row, and closes only the requested tab', () => {
    render(<WorkspacePreview />);
    click('功能清单');
    fireEvent.click(screen.getByRole('button', { name: /^项目标签/ }));
    click('添加工具');
    pick('更多工具');
    pick('离线查看');
    click('添加工具');
    pick('更多工具');
    pick('项目搜索');
    click('离线查看');
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    click('关闭离线查看');
    expect(tab('功能清单')).toHaveFocus();
    expect(screen.getByRole('button', { name: /^项目标签/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    click('关闭项目搜索');
    expect(tab('功能清单')).toHaveAttribute('aria-selected', 'true');
    click('关闭功能清单');
    expect(shell()).toHaveAttribute('data-space', 'chat');
  });

  it('restores focus and retains text on cancel, then drops only the discarded form', async () => {
    render(<WorkspacePreview />);
    click('打开工具');
    pick('更多工具');
    pick('离线查看');
    input('目标用户', '读者');
    click('关闭离线查看');
    click('取消');
    await waitFor(() => expect(button('关闭离线查看')).toHaveFocus());
    expect(screen.getByRole('textbox', { name: '目标用户' })).toHaveValue('读者');
    fireEvent.keyDown(tab('离线查看'), { key: 'Delete' });
    click('放弃示例输入并关闭');
    await waitFor(() => expect(button('打开工具')).toHaveFocus());
    click('离线查看');
    expect(screen.getByRole('textbox', { name: '目标用户' })).toHaveValue('');
    input('目标用户', '清空后无需保护');
    input('目标用户', '');
    click('关闭离线查看');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('离线查看')).toHaveFocus();
  });

  it('shows a background close on its own card and disarms it when the target changes', () => {
    render(<WorkspacePreview />);
    click('离线查看');
    input('目标用户', '读者');
    click('功能清单');
    click('关闭离线查看');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(tab('离线查看')).toHaveAttribute('aria-selected', 'true');
    const panel = screen.getByRole('tabpanel', { name: '离线查看' });
    expect(within(panel).getByRole('textbox', { name: '目标用户' })).toHaveValue('读者');
    expect(within(panel).getByRole('button', { name: '放弃示例输入并关闭' })).toBeVisible();
    fireEvent.mouseDown(tab('功能清单'), { button: 0 });
    fireEvent.mouseDown(tab('离线查看'), { button: 0 });
    expect(screen.queryByRole('button', { name: '放弃示例输入并关闭' })).toBeNull();
    expect(screen.getByRole('textbox', { name: '目标用户' })).toHaveValue('读者');
    fireEvent.mouseDown(tab('功能清单'), { button: 0 });
    click('关闭离线查看');
    click('放弃示例输入并关闭');
    expect(tab('功能清单')).toHaveFocus();
    expect(screen.queryByRole('tab', { name: '离线查看' })).toBeNull();
  });

  it('keeps the last side separate from the explicit layout, even with overflow tabs', () => {
    let state = initialLayout;
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      state = layoutReducer(state, { type: 'open', id });
    }
    state = layoutReducer(state, { type: 'side', side: 'chat' });
    expect(state).toMatchObject({ space: 'split', side: 'chat', active: 'h' });
    state = layoutReducer(state, { type: 'expand' });
    state = layoutReducer(state, { type: 'open', id: 'a' });
    expect(state).toMatchObject({ space: 'focus', side: 'tools', active: 'a' });
    state = layoutReducer(state, { type: 'close', id: 'a' });
    expect(state.active).toBe('b');
    const collapsed = layoutReducer(state, { type: 'collapse' });
    expect(collapsed.tabs).toEqual(['b', 'c', 'd', 'e', 'f', 'g', 'h']);
    expect(layoutReducer(collapsed, { type: 'open', id: 'b' })).toMatchObject({
      space: 'split',
      side: 'tools',
      active: 'b',
    });
  });
});
