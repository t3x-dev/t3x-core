// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspacePreview } from '@/app/dev/workspace-shell/WorkspacePreview';
import { useAppearance } from '@/components/workspace-shell/appearance';
import { AppearanceSettings } from '@/components/workspace-shell/cards/AppearanceSettings';
import { renderDesignSample } from './renderDesignSample';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const choose = (name: string) =>
  fireEvent.click(
    within(screen.getByRole('tabpanel')).getByRole('button', {
      name,
    })
  );
const radio = (name: string) => screen.getByRole('radio', { name });
const input = (name: string) => screen.getByRole('textbox', { name });
const workspace = () => screen.getByRole('region', { name: '工作区' });
const appearanceTab = () => screen.getByRole('tab', { name: '外观设置' });

const tag = () => screen.getByRole('button', { name: /^项目标签/ });

function StandaloneSettings() {
  const appearance = useAppearance('inset');
  return <AppearanceSettings appearance={appearance} />;
}

describe('Workspace appearance', () => {
  it('previews several styles on its own and restores focus to the resulting choice', () => {
    renderDesignSample(<StandaloneSettings />);
    expect(radio('右侧嵌板')).toBeChecked();
    expect(button('应用到本页')).toBeDisabled();
    fireEvent.click(radio('双卡'));
    fireEvent.click(radio('通栏'));
    expect(radio('通栏')).toHaveAccessibleDescription(/试看中/);
    expect(radio('右侧嵌板')).toHaveAccessibleDescription(/已应用/);
    click('取消试看');
    expect(radio('右侧嵌板')).toBeChecked();
    expect(radio('右侧嵌板')).toHaveFocus();
    fireEvent.click(radio('双卡'));
    click('应用到本页');
    expect(radio('双卡')).toHaveFocus();
    expect(radio('双卡')).toHaveAccessibleDescription(/已应用/);
    expect(button('应用到本页')).toBeDisabled();
    fireEvent.click(radio('通栏'));
    fireEvent.click(radio('双卡'));
    expect(screen.queryByText('取消试看')).toBeNull();
    expect(button('应用到本页')).toBeDisabled();
  });

  it('opens the same controls card from the header and catalog with a single shared trial', async () => {
    render(<WorkspacePreview />);
    click('样稿控制');
    choose('双卡');
    expect(workspace()).toHaveAttribute('data-space', 'split');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(workspace()).toHaveAttribute('data-appearance', 'cards');
    expect(button('双卡')).toHaveAttribute('aria-pressed', 'true');
    expect(button('右侧嵌板')).toHaveAccessibleDescription('已应用');
    choose('打开外观设置');
    await waitFor(() => expect(appearanceTab()).toHaveFocus());
    expect(radio('双卡')).toBeChecked();
    click('取消试看');
    expect(workspace()).toHaveAttribute('data-appearance', 'inset');
    fireEvent.click(radio('通栏'));
    click('收起工具');
    click('样稿控制');
    expect(button('通栏')).toHaveAccessibleDescription('试看中');
    choose('取消试看');
    expect(workspace()).toHaveAttribute('data-space', 'split');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(workspace()).toHaveAttribute('data-appearance', 'inset');
    expect(button('应用到本页')).toBeDisabled();
    click('添加工具');
    choose('样稿控制已打开');
    expect(screen.getByRole('tab', { name: '样稿控制' })).toHaveFocus();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    click('关闭样稿控制');
    click('添加工具');
    choose('外观设置已打开');
    expect(screen.getAllByRole('tab')).toHaveLength(1);
  });

  it('applies a style in the preview card and restores it on a later discarded trial', async () => {
    render(<WorkspacePreview />);
    click('打开工具');
    choose('样稿控制');
    choose('通栏');
    choose('应用到本页');
    expect(button('通栏')).toHaveFocus();
    expect(button('通栏')).toHaveAccessibleDescription('已应用');
    choose('双卡');
    click('关闭样稿控制');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('tabpanel', { name: '样稿控制' })).toHaveTextContent('放弃试看并关闭');
    click('取消关闭样稿控制');
    expect(workspace()).toHaveAttribute('data-appearance', 'cards');
    click('关闭样稿控制');
    click('放弃试看并关闭');
    await waitFor(() => expect(screen.queryByRole('tab')).toBeNull());
    expect(workspace()).toHaveAttribute('data-appearance', 'continuous');
    click('样稿控制');
    expect(button('通栏')).toHaveAccessibleDescription('已应用');
  });

  it('keeps the last applied choice until reload, with no device, account or network writes', () => {
    const request = vi.spyOn(globalThis, 'fetch');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const { unmount } = render(<WorkspacePreview />);
    click('打开工具');
    choose('外观设置');
    fireEvent.click(radio('双卡'));
    click('应用到本页');
    click('关闭外观设置');
    expect(screen.queryByRole('dialog')).toBeNull();
    click('样稿控制');
    expect(button('双卡')).toHaveAccessibleDescription('已应用');
    choose('通栏');
    choose('打开外观设置');
    click('取消试看');
    expect(workspace()).toHaveAttribute('data-appearance', 'cards');
    unmount();
    render(<WorkspacePreview />);
    expect(workspace()).toHaveAttribute('data-appearance', 'inset');
    expect(request).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('guards only the appearance tab and retains unrelated inputs and a selected row', async () => {
    render(<WorkspacePreview />);
    fireEvent.change(input('输入消息'), { target: { value: '还没有发送' } });
    click('离线查看');
    fireEvent.change(input('目标用户'), { target: { value: '出差同事' } });
    click('功能清单');
    fireEvent.click(tag());
    click('添加工具');
    choose('外观设置');
    fireEvent.click(radio('通栏'));
    click('专注工具');
    click('样稿控制');
    choose('双卡');
    choose('打开外观设置');
    expect(workspace()).toHaveAttribute('data-space', 'focus');
    expect(radio('双卡')).toBeChecked();
    fireEvent.keyDown(appearanceTab(), { key: 'Delete' });
    click('继续试看');
    await waitFor(() => expect(appearanceTab()).toHaveFocus());
    expect(workspace()).toHaveAttribute('data-appearance', 'cards');
    click('恢复并排');
    click('打开会话侧栏');
    click('同步策略');
    click('跨设备同步');
    click('关闭跨设备同步');
    fireEvent.mouseDown(appearanceTab(), { button: 0 });
    expect(radio('双卡')).toBeChecked();
    fireEvent.mouseDown(screen.getByRole('tab', { name: '功能清单' }), { button: 0 });
    expect(tag()).toHaveAttribute('aria-pressed', 'true');
    click('关闭外观设置');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('tabpanel', { name: '外观设置' })).toHaveTextContent('继续试看');
    expect(radio('双卡')).toBeChecked();
    click('放弃试看并关闭');
    await waitFor(() => expect(screen.queryByRole('tab', { name: '外观设置' })).toBeNull());
    expect(workspace()).toHaveAttribute('data-appearance', 'inset');
    expect(tag()).toHaveAttribute('aria-pressed', 'true');
    click('需求讨论');
    expect(input('输入消息')).toHaveValue('还没有发送');
    click('离线查看');
    expect(input('目标用户')).toHaveValue('出差同事');
    click('关闭离线查看');
    expect(button('放弃示例输入并关闭')).toBeVisible();
  });
});
