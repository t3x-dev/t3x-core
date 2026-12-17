// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { designSample, sample } from '@/app/dev/workspace-shell/sample';
import { WorkspacePreview } from '@/app/dev/workspace-shell/WorkspacePreview';
import {
  applyInput,
  editableKeys,
  type Session,
  saveSelected,
} from '@/components/workspace-shell/examples/session';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';

const { exampleUpdate, initialSession } = designSample;
const { baseline, fixedReview, localCopy, savedDraft } = sample;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const panel = () => screen.getByRole('tabpanel');
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const pick = (name: string | RegExp) =>
  fireEvent.click(
    within(screen.queryByRole('dialog') ?? screen.getByRole('tabpanel')).getByRole('button', {
      name,
    })
  );
const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const check = (name: string) => screen.getByRole('checkbox', { name });
const input = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
const guard = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};
function applyPair() {
  render(<WorkspacePreview />);
  click('打开工具');
  pick('编辑内容');
  input('超时时间', '120');
  input('最大重试次数', '5');
  click('应用到工作副本');
}
function basis([step]: Session) {
  if (!step.pending) throw new Error('Expected local changes');
  return comparisonId(step.pending);
}

describe('A selection belongs to the exact working changes in the preview', () => {
  it('saves only selected fields for every subset and rebases the rest without mutating old snapshots', () => {
    const edited = applyInput(initialSession, {
      timeoutSeconds: '120',
      maxRetries: '5',
      retryDelayMs: '0',
    });
    for (let mask = 1; mask < 8; mask++) {
      const keys = editableKeys.filter((_, i) => mask & (1 << i));
      const result = saveSelected(edited, basis(edited), keys);
      const [head, old] = result;
      if (head.kind !== 'save') throw new Error('Expected save result');
      expect(head.saved.version).toEqual({ kind: 'draft', revision: 8 });
      expect(head.delta.from).toEqual(savedDraft.version);
      expect(head.delta.to).toEqual(head.saved.version);
      expect(head.delta.result.changes.map((field) => field.key)).toEqual(keys);
      expect(head.work.data).toEqual(edited[0].work.data);
      for (const key of Object.keys(head.work.data)) {
        const source = keys.some((k) => k === key) ? old.work : old.saved;
        expect(head.saved.data[key]).toEqual(source.data[key]);
      }
      const remaining = editableKeys.filter((key) => !keys.includes(key));
      expect(head.pending?.result.changes.map((field) => field.key) ?? []).toEqual(remaining);
      if (remaining.length) {
        expect(head.pending?.from).toEqual(head.saved.version);
        const [last] = saveSelected(result, basis(result), remaining);
        expect(last.saved.version.revision).toBe(9);
        expect(last.pending).toBeUndefined();
        expect(last.saved.data).toEqual(edited[0].work.data);
      } else expect(head.work.version.kind).toBe('working');
      expect(saveSelected(result, basis(edited), keys)).toBe(result);
    }
    expect(edited[0].saved).toBe(savedDraft);
    expect(savedDraft.data).toMatchObject({ timeoutSeconds: 60, maxRetries: 3, retryDelayMs: 500 });
    expect(fixedReview.data).toEqual(savedDraft.data);
    expect(localCopy.data.timeoutSeconds).toBe(90);
    expect(baseline.data.timeoutSeconds).toBe(30);
  });

  it('rejects stale, duplicate, empty or unknown selections and supports editing the alternate sample', () => {
    const edited = applyInput(initialSession, { timeoutSeconds: '120' });
    for (const keys of [
      [],
      ['maxRetries'],
      ['timeoutSeconds', 'timeoutSeconds'],
      ['timeoutSeconds', 'other'],
    ]) {
      expect(saveSelected(edited, basis(edited), keys)).toBe(edited);
    }
    expect(saveSelected(edited, basis(initialSession), ['timeoutSeconds'])).toBe(edited);
    const other = applyInput(exampleUpdate, { maxRetries: '5' });
    const [saved] = saveSelected(other, basis(other), ['maxRetries']);
    expect(saved.saved.version.revision).toBe(9);
    expect(saved.saved.data).toEqual({ ...exampleUpdate[0].saved.data, maxRetries: 5 });
    expect(saved.pending).toBeUndefined();
  });

  it('saves the timeout first, keeps retries local, then hides the menu entry without losing the open result', () => {
    const request = vi.spyOn(globalThis, 'fetch');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    applyPair();
    click('查看本地差异');
    click('保存修改');
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(button('保存选中项')).toBeDisabled();
    expect(check('超时时间')).not.toBeChecked();
    click('全选');
    expect(check('最大重试次数')).toBeChecked();
    click('取消全选');
    fireEvent.click(check('超时时间'));
    click('收起工具');
    click('打开工具');
    expect(check('超时时间')).toBeChecked();
    click('保存选中项');
    expect(panel()).toHaveTextContent('工作区修订 8');
    expect(panel()).toHaveTextContent('剩余 1 项未保存');
    expect(within(panel()).getByText('已保存 · 超时时间 120 秒').closest('output')).toHaveFocus();
    expect(panel()).toHaveTextContent('已保存 · 超时时间 120 秒');
    expect(check('最大重试次数')).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: '超时时间' })).toBeNull();
    expect(guard()).toBe(true);
    click('查看草稿');
    expect(panel()).toHaveTextContent('120 秒');
    expect(panel()).toHaveTextContent('3 次');
    click(/^切换内容版本/);
    pick(/工作副本 L3/);
    expect(panel()).toHaveTextContent('5 次');
    click('查看本地差异');
    expect(panel()).toHaveTextContent('1 个字段');
    expect(panel()).not.toHaveTextContent('超时时间');
    click('保存修改');
    fireEvent.click(check('最大重试次数'));
    click('保存选中项');
    expect(panel()).toHaveTextContent('工作区修订 9');
    expect(panel()).toHaveTextContent('工作副本与草稿一致');
    expect(panel()).toHaveTextContent('已保存 · 最大重试次数 5 次');
    expect(guard()).toBe(false);
    expect(screen.queryByRole('button', { name: '保存选中项' })).toBeNull();
    click('添加工具');
    const picker = screen.getByRole('tabpanel', { name: '选择工具' });
    expect(within(picker).queryByText('保存修改')).toBeNull();
    fireEvent.keyDown(within(picker).getByRole('searchbox'), { key: 'Escape' });
    expect(panel()).toHaveTextContent('工作区修订 9');
    click('查看草稿');
    expect(panel()).toHaveTextContent('120 秒');
    expect(panel()).toHaveTextContent('5 次');
    click(/^切换内容版本/);
    pick(/固定审阅/);
    expect(panel()).toHaveTextContent('60 秒');
    click(/^切换内容版本/);
    pick(/已提交版本 A/);
    expect(panel()).toHaveTextContent('30 秒');
    tab('网络设置 · 草稿内容 8');
    expect(panel()).toHaveTextContent('3 次');
    tab('网络设置 · 本地差异 L2');
    expect(within(panel()).queryByRole('button', { name: '保存修改' })).toBeNull();
    expect(request).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('displays each saved value on a multi-field receipt and leaves the same version visible through history', () => {
    applyPair();
    click('选择保存');
    click('全选');
    click('保存选中项');
    expect(panel()).toHaveTextContent('已保存 2 个字段');
    expect(panel()).toHaveTextContent('超时时间 120 秒、最大重试次数 5 次');
    click('保存回执');
    expect(panel()).toHaveTextContent('超时时间 120 秒、最大重试次数 5 次');
    click('本次差异');
    expect(panel()).toHaveTextContent('2 个字段');
    expect(panel()).not.toHaveTextContent('缓存有效期');
  });

  it('removes an outdated selection when a local edit is reverted to the draft', () => {
    render(<WorkspacePreview />);
    click('打开工具');
    pick('保存修改');
    click('全选');
    click('返回编辑');
    input('超时时间', '60');
    click('应用到工作副本');
    tab('保存修改');
    expect(panel()).toHaveTextContent('当前没有可保存的本地修改');
    expect(panel()).not.toHaveTextContent('请重新选择');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: '保存选中项' })).toBeNull();
  });

  it('separates two receipts, each exact save delta and the cumulative comparison', () => {
    applyPair();
    click('选择保存');
    fireEvent.click(check('超时时间'));
    click('保存选中项');
    click('保存回执');
    expect(panel()).toHaveAccessibleName('保存回执 · 修订 8');
    expect(panel()).toHaveTextContent('超时时间');
    expect(panel()).not.toHaveTextContent('最大重试次数');
    click('本次差异');
    expect(panel()).toHaveAccessibleName('本次保存 · 7 → 8');
    expect(panel()).toHaveTextContent('1 个字段');
    expect(panel()).toHaveTextContent('60 秒');
    expect(panel()).toHaveTextContent('120 秒');
    tab('保存修改');
    click('全选');
    click('保存选中项');
    click('本次差异');
    expect(panel()).toHaveAccessibleName('本次保存 · 8 → 9');
    expect(panel()).toHaveTextContent('3 次');
    expect(panel()).toHaveTextContent('5 次');
    expect(panel()).not.toHaveTextContent('120 秒');
    click('查看草稿累计差异');
    expect(panel()).toHaveTextContent('基线提交 A');
    expect(panel()).toHaveTextContent('工作区修订 9');
    expect(panel()).toHaveTextContent('4 个字段');
    tab('保存回执 · 修订 8');
    click('操作记录');
    expect(screen.getAllByRole('article')).toHaveLength(6);
    const saved = screen.getAllByRole('article', { name: '保存网络设置' });
    expect(saved[0]).toHaveTextContent('工作区修订 9');
    expect(saved[1]).toHaveTextContent('工作区修订 8');
    fireEvent.click(within(saved[1]).getByRole('button', { name: '本次差异' }));
    expect(panel()).toHaveAccessibleName('本次保存 · 7 → 8');
    click('网络设置 · 副本内容 L1');
    expect(panel()).toHaveTextContent('90 秒');
  });

  it('invalidates the previous selection on application, then preserves newer raw input while saving', () => {
    render(<WorkspacePreview />);
    click('打开工具');
    pick('保存修改');
    fireEvent.click(check('超时时间'));
    click('返回编辑');
    input('超时时间', '120');
    click('应用到工作副本');
    click('选择保存');
    expect(panel()).toHaveTextContent('请重新选择');
    expect(check('超时时间')).not.toBeChecked();
    expect(button('保存选中项')).toBeDisabled();
    fireEvent.click(check('超时时间'));
    tab('编辑内容');
    input('超时时间', '130');
    tab('保存修改');
    expect(panel()).toHaveTextContent('未应用的输入');
    expect(check('超时时间')).toBeChecked();
    click('保存选中项');
    expect(guard()).toBe(true);
    click('查看草稿');
    expect(panel()).toHaveTextContent('120 秒');
    expect(panel()).not.toHaveTextContent('130 秒');
    tab('编辑内容');
    expect(screen.getByRole('textbox', { name: '超时时间' })).toHaveValue('130');
    expect(panel()).toHaveTextContent('工作副本 120 · 草稿 120');
    click('应用到工作副本');
    click('选择保存');
    expect(panel()).not.toHaveTextContent('请重新选择');
    expect(check('超时时间')).not.toBeChecked();
  });
});
