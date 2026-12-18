// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { designSample } from '@/app/dev/workspace-shell/sample';
import { WorkspacePreview } from '@/app/dev/workspace-shell/WorkspacePreview';
import { applyInput } from '@/components/workspace-shell/examples/session';

const { exampleUpdate, initialSession } = designSample;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const panel = () => screen.getByRole('tabpanel');
const pick = (name: string | RegExp) =>
  fireEvent.click(
    within(screen.queryByRole('dialog') ?? screen.getByRole('tabpanel')).getByRole('button', {
      name,
    })
  );
const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const field = (name: string) => screen.getByRole('textbox', { name });
const input = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
function openEditor() {
  render(<WorkspacePreview />);
  click('打开工具');
  pick('编辑内容');
}
function guard() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('Applying local edits in the workspace preview', () => {
  it('compares fixed nested data by value across independently loaded examples', () => {
    const restored = structuredClone(initialSession);
    const [edited] = applyInput(restored, { timeoutSeconds: '120' });
    expect(edited.cumulative).toEqual(initialSession[0].cumulative);
    expect(edited.pending?.result.changes.map((field) => field.key)).toEqual(['timeoutSeconds']);
  });

  it('rejects an invalid group atomically and distinguishes a revert from a save', () => {
    for (const raw of ['-3', '', '1e2', '1.5', '9007199254740992']) {
      expect(applyInput(initialSession, { timeoutSeconds: '120', maxRetries: raw })).toBe(
        initialSession
      );
    }
    expect(applyInput(initialSession, { timeoutSeconds: '090' })).toBe(initialSession);
    const changed = applyInput(initialSession, { timeoutSeconds: '120', maxRetries: '0' });
    expect(changed[0].pending?.result.changes.map((item) => item.after)).toEqual([120, 0]);
    expect(changed[0].saved).toBe(initialSession[0].saved);
    expect(changed[1].work.data.timeoutSeconds).toEqual(90);
    const reset = applyInput(changed, { timeoutSeconds: '60', maxRetries: '3' });
    expect(reset[0].pending).toBeUndefined();
    expect(reset[0].work.version).toEqual({ kind: 'working', id: 'L3', revision: 7 });
    expect(reset[0].work.data).toEqual(reset[0].saved.data);
    expect(applyInput(exampleUpdate, { maxRetries: '4' })[0].pending?.result.changes).toHaveLength(
      1
    );
  });

  it('keeps a clean copy pinned even after applying and reverting again on the same draft', () => {
    openEditor();
    input('超时时间', '60');
    click('应用到工作副本');
    input('超时时间', '80');
    click('应用到工作副本');
    click('查看工作副本');
    click(/^切换内容版本/);
    pick(/当时的工作副本 L2/);
    tab('编辑内容');
    input('超时时间', '60');
    click('应用到工作副本');
    tab('网络设置 · 副本内容 L2');
    expect(panel()).toHaveTextContent('当时的工作副本 L2');
    expect(panel()).toHaveTextContent('60 秒');
    tab('网络设置 · 工作副本');
    expect(panel()).toHaveTextContent('工作副本 · 与草稿一致');
    expect(screen.queryByText('内容不可用')).toBeNull();
  });

  it('shares one editor and working view while keeping the old Chat target and review readable', () => {
    const request = vi.spyOn(globalThis, 'fetch');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    render(<WorkspacePreview />);
    click('网络设置 · 副本内容 L1');
    click('编辑内容');
    input('超时时间', '120');
    input('最大重试次数', '5');
    expect(panel()).toHaveTextContent('输入尚未应用');
    expect(guard()).toBe(true);
    click('查看工作副本');
    expect(panel()).toHaveTextContent('90 秒');
    expect(panel()).toHaveTextContent('3 次');
    click('添加工具');
    pick(/编辑内容已打开/);
    click('样稿控制');
    expect(screen.getByRole('button', { name: /暂停模拟更新/ })).toBeDisabled();
    pick('双卡');
    pick('应用到本页');
    click('关闭样稿控制');
    click('专注工具');
    click('恢复并排');
    click('收起工具');
    click('打开工具');
    expect(panel()).toHaveAccessibleName('编辑内容');
    expect(field('超时时间')).toHaveValue('120');
    expect(field('最大重试次数')).toHaveValue('5');
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    click('应用到工作副本');
    expect(panel()).toHaveTextContent('草稿仍为修订 7');
    expect(guard()).toBe(true);
    click('查看工作副本');
    expect(panel()).toHaveTextContent('120 秒');
    expect(panel()).toHaveTextContent('5 次');
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    click('查看本地差异');
    expect(panel()).toHaveTextContent('2 个字段');
    expect(panel()).toHaveTextContent('60 秒');
    expect(panel()).toHaveTextContent('120 秒');
    click('查看草稿差异');
    expect(panel()).not.toHaveTextContent('120 秒');
    expect(panel()).toHaveTextContent('2 项本地修改未保存');
    click('网络设置 · 副本内容 L1');
    expect(panel()).toHaveTextContent('更新前的本地副本 L1');
    expect(panel()).toHaveTextContent('90 秒');
    expect(within(panel()).queryByText('编辑内容')).toBeNull();
    click(/^切换内容版本/);
    pick(/固定审阅/);
    expect(panel()).toHaveTextContent('60 秒');
    click('关闭编辑内容');
    expect(screen.queryByRole('dialog')).toBeNull();
    tab('网络设置 · 副本内容 L2');
    click('编辑内容');
    expect(field('超时时间')).toHaveValue('120');
    expect(request).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('keeps invalid text on cancel and only discards unapplied input', async () => {
    openEditor();
    input('超时时间', '十秒');
    expect(field('超时时间')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: '应用到工作副本' })).toBeDisabled();
    click('关闭编辑内容');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(panel()).getByRole('group', { name: '关闭「编辑内容」？' })).toHaveTextContent(
      '输入有误'
    );
    expect(field('超时时间')).toHaveValue('十秒');
    expect(within(panel()).getByRole('button', { name: '应用并关闭' })).toBeDisabled();
    pick('继续编辑');
    await waitFor(() => expect(screen.getByRole('button', { name: '关闭编辑内容' })).toHaveFocus());
    expect(field('超时时间')).toHaveValue('十秒');
    input('超时时间', '120');
    click('应用到工作副本');
    input('超时时间', '130');
    click('关闭编辑内容');
    pick('放弃输入并关闭');
    await waitFor(() => expect(screen.queryByRole('tab')).toBeNull());
    click('打开工具');
    pick('编辑内容');
    expect(field('超时时间')).toHaveValue('120');
    expect(guard()).toBe(true);
  });

  it('cancels at the original control and drops the old close intent when the input changes', () => {
    openEditor();
    const originalInput = field('超时时间');
    input('超时时间', '120');
    const close = screen.getByRole('button', { name: '关闭编辑内容' });
    fireEvent.click(close);
    expect(close).toHaveAccessibleName('取消关闭编辑内容');
    expect(screen.getByRole('button', { name: '继续编辑' })).toHaveFocus();
    fireEvent.click(close, { detail: 2 });
    expect(close).toHaveAccessibleName('关闭编辑内容');
    expect(field('超时时间')).toBe(originalInput);
    expect(originalInput).toHaveValue('120');
    fireEvent.click(close);
    expect(within(panel()).getByRole('button', { name: '应用并关闭' })).toBeEnabled();
    input('超时时间', '十秒');
    expect(screen.queryByRole('button', { name: '应用并关闭' })).toBeNull();
    expect(originalInput).toHaveValue('十秒');
    fireEvent.click(close);
    expect(within(panel()).getByRole('button', { name: '应用并关闭' })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('button', { name: '继续编辑' }), { key: 'Escape' });
    expect(close).toHaveFocus();
    expect(originalInput).toHaveValue('十秒');
  });

  it('applies before closing and removes the unload warning when the local difference is gone', async () => {
    openEditor();
    input('超时时间', '60');
    expect(guard()).toBe(true);
    fireEvent.keyDown(screen.getByRole('tab', { name: '编辑内容' }), { key: 'Delete' });
    pick('应用并关闭');
    await waitFor(() => expect(screen.queryByRole('tab')).toBeNull());
    expect(guard()).toBe(false);
    click('打开工具');
    expect(
      within(screen.getByRole('tabpanel', { name: '选择工具' })).queryByText('查看本地修改')
    ).toBeNull();
    pick(/^浏览内容/);
    expect(panel()).toHaveTextContent('工作副本 · 与草稿一致，工作区修订 7');
    expect(panel()).toHaveTextContent('60 秒');
    click('添加工具');
    pick('操作记录');
    expect(within(panel()).getByRole('article', { name: '应用到工作副本' })).toHaveTextContent(
      '修改了超时时间'
    );
  });
});
