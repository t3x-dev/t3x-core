// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { designSample, sample } from '@/app/dev/workspace-shell/sample';
import { WorkspacePreview } from '@/app/dev/workspace-shell/WorkspacePreview';
import { reviewAt, reviewTransition } from '@/components/workspace-shell/examples/review';
import {
  applyInput,
  type Session,
  saveSelected,
} from '@/components/workspace-shell/examples/session';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { contentId } from '@/domain/workspace-shell/content';

const { exampleUpdate, initialSession } = designSample;
const { baseline, fixedReview, local, savedDraft } = sample;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const card = () => screen.getByRole('tabpanel');
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const pick = (name: string | RegExp) =>
  fireEvent.click(
    within(screen.queryByRole('dialog') ?? screen.getByRole('tabpanel')).getByRole('button', {
      name,
    })
  );
const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const absent = (name: string | RegExp) =>
  expect(within(card()).queryByRole('button', { name })).toBeNull();
const input = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
const read = () => load(card().querySelector('pre')?.textContent ?? '');
function save(name: string) {
  fireEvent.click(screen.getByRole('checkbox', { name }));
  click('保存选中项');
}
function editAndSaveTimeout() {
  render(<WorkspacePreview />);
  click('打开工具');
  pick('编辑内容');
  input('超时时间', '120');
  input('最大重试次数', '5');
  click('应用到工作副本');
  click('选择保存');
  save('超时时间');
}

describe('A decision belongs to one fixed sample in the review card', () => {
  it('rejects a stale basis, ineligible copy, duplicate operation and mismatched decision', () => {
    const discard = { type: 'discard', comparisonId: comparisonId(local) } as const;
    const prepare = {
      type: 'prepare',
      comparisonId: comparisonId(initialSession[0].cumulative),
    } as const;
    expect(reviewTransition(initialSession, prepare, false)).toBe(initialSession);
    expect(reviewTransition(initialSession, discard, true)).toBe(initialSession);
    const edited = applyInput(initialSession, { maxRetries: '6' });
    expect(reviewTransition(edited, discard, false)).toBe(edited);
    const clean = reviewTransition(initialSession, discard, false);
    expect(clean[0].work.data).toEqual(savedDraft.data);
    expect(reviewTransition(clean, discard, false)).toBe(clean);
    expect(reviewTransition(clean, prepare, true)).toBe(clean);
    expect(reviewTransition(exampleUpdate, prepare, false)).toBe(exampleUpdate);
    const prepared = reviewTransition(clean, prepare, false);
    const pinned = reviewAt(prepared, contentId(savedDraft));
    expect(pinned?.kind).toBe('prepared');
    expect(pinned?.snapshot.version).toEqual({ kind: 'review', revision: 7, id: 'S2' });
    if (!pinned) throw new Error('Expected prepared review');
    expect(reviewTransition(prepared, prepare, false)).toBe(prepared);
    const confirm = { type: 'confirm', snapshotId: contentId(pinned.snapshot) } as const;
    expect(reviewTransition(clean, confirm, false)).toBe(clean);
    expect(
      reviewTransition(prepared, { ...confirm, snapshotId: contentId(fixedReview) }, false)
    ).toBe(prepared);
    expect(reviewTransition(prepared, confirm, true)).toBe(prepared);
    const changed = applyInput(prepared, { timeoutSeconds: '90' });
    expect(reviewTransition(changed, confirm, false)).toBe(changed);
    if (!changed[0].pending) throw new Error('Expected new local range');
    expect(changed[0].work.version.id).toBe('L3');
    const saved = saveSelected(changed, comparisonId(changed[0].pending), ['timeoutSeconds']);
    expect(saved[0].saved.version.revision).toBe(8);
    expect(reviewTransition(saved, confirm, false)).toBe(saved);
    const other: Session = [
      { ...clean[0], cumulative: { ...pinned.cumulative, from: { kind: 'commit', id: 'P' } } },
      ...prepared,
    ];
    expect(reviewTransition(other, confirm, false)).toBe(other);
    const rebased: Session = [other[0], ...clean];
    expect(reviewTransition(rebased, prepare, false)).toBe(rebased);
    const switched: Session = [
      { ...clean[0], work: { ...clean[0].work, objectId: 'different' } },
      ...clean,
    ];
    expect(reviewTransition(switched, prepare, false)).toBe(switched);
    const confirmed = reviewTransition(prepared, confirm, false);
    expect(confirmed[0].kind).toBe('confirmed');
    expect(reviewTransition(confirmed, confirm, false)).toBe(confirmed);
    expect(reviewTransition(confirmed, prepare, false)).toBe(confirmed);
    expect(baseline.data.timeoutSeconds).toBe(30);
    expect(fixedReview.data.timeoutSeconds).toBe(60);
  });
  it('keeps the same snapshot through a local edit and discard, regardless of save order', () => {
    const values = { timeoutSeconds: '120', maxRetries: '5', retryDelayMs: '0' };
    const keys = Object.keys(values);
    for (const first of keys) {
      for (const second of keys.filter((key) => key !== first)) {
        const order = [first, second, ...keys.filter((key) => key !== first && key !== second)];
        let session = applyInput(initialSession, values);
        for (const key of order) {
          const { pending, cumulative } = session[0];
          if (!pending) throw new Error('Missing remaining choice');
          const action = { type: 'prepare', comparisonId: comparisonId(cumulative) } as const;
          expect(reviewTransition(session, action, false)).toBe(session);
          session = saveSelected(session, comparisonId(pending), [key]);
        }
        const { saved, cumulative } = session[0];
        const prepared = reviewTransition(
          session,
          { type: 'prepare', comparisonId: comparisonId(cumulative) },
          false
        );
        const record = reviewAt(prepared, contentId(saved));
        if (!record) throw new Error('Missing review');
        expect(record.snapshot.version.revision).toBe(10);
        expect(record.snapshot.data).toEqual({
          ...savedDraft.data,
          timeoutSeconds: 120,
          maxRetries: 5,
          retryDelayMs: 0,
        });
        const edited = applyInput(prepared, { timeoutSeconds: '200' });
        const { pending } = edited[0];
        if (!pending) throw new Error('Missing local edits');
        const restored = reviewTransition(
          edited,
          { type: 'discard', comparisonId: comparisonId(pending) },
          false
        );
        const result = reviewTransition(
          restored,
          { type: 'confirm', snapshotId: contentId(record.snapshot) },
          false
        );
        expect(result[0].kind).toBe('confirmed');
        expect(reviewAt(result, contentId(saved))?.snapshot).toBe(record.snapshot);
        expect(result[0].work.data).toEqual(record.snapshot.data);
      }
    }
  });

  it('keeps partial saves separate, pins the full draft and records only a local result in one tab', async () => {
    const request = vi.spyOn(globalThis, 'fetch');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    editAndSaveTimeout();
    click('审阅与提交');
    expect(card()).toHaveTextContent('工作区修订 8');
    expect(card()).toHaveTextContent('最大重试次数 5 次');
    absent('准备审阅');
    click('处理本地修改');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(card()).getByRole('group', { name: /副本 L3/ })).toHaveTextContent(
      '最大重试次数 5 次'
    );
    expect(card()).toHaveTextContent('120 秒');
    expect(button('取消')).toHaveFocus();
    expect(fireEvent.keyDown(button('取消'), { key: 'Enter', repeat: true })).toBe(false);
    fireEvent.click(button('放弃本地修改'), { detail: 2 });
    expect(button('选择保存')).toBeVisible();
    pick('取消');
    await waitFor(() => expect(button('处理本地修改')).toHaveFocus());
    click('处理本地修改');
    pick('选择保存');
    await waitFor(() => expect(card()).toHaveAccessibleName('保存修改'));
    save('最大重试次数');
    click('审阅与提交');
    expect(card()).toHaveTextContent('工作区修订 8');
    expect(card()).toHaveTextContent('3 次');
    absent('准备审阅');
    click('载入修订 9');
    expect(card()).toHaveTextContent('工作区修订 9');
    expect(card()).toHaveTextContent('4 个字段');
    expect(card()).toHaveTextContent('120 秒');
    expect(card()).toHaveTextContent('5 次');
    absent(/^确认模拟提交/);
    click('准备审阅');
    expect(within(card()).getByRole('status')).toHaveFocus();
    expect(card()).toHaveTextContent('固定审阅 S2');
    fireEvent.click(button('确认模拟提交 S2'), { detail: 2 });
    expect(button('确认模拟提交 S2')).toBeVisible();
    click('收起工具');
    click('打开工具');
    click('关闭审阅与提交');
    click('添加工具');
    pick('审阅与提交');
    expect(screen.getAllByRole('tab', { name: '审阅与提交' })).toHaveLength(1);
    expect(card()).toHaveTextContent('固定审阅 S2');
    click('确认模拟提交 S2');
    expect(card()).toHaveTextContent('已确认 S2');
    expect(within(card()).getByRole('status')).toHaveFocus();
    absent(/^确认模拟提交/);
    click('操作记录');
    const item = screen.getByText('确认模拟提交').closest('article');
    expect(item).toHaveTextContent('快照 S2 · 工作区修订 9');
    if (!item) throw new Error('Missing review record');
    fireEvent.click(within(item).getByRole('button', { name: '当时的差异' }));
    expect(card()).toHaveTextContent('工作区修订 9');
    expect(card()).toHaveTextContent('基线提交 A');
    expect(card()).toHaveTextContent('4 个字段');
    tab('审阅与提交');
    click('查看快照');
    expect(card()).toHaveTextContent('固定审阅 S2');
    click('YAML');
    expect(read()).toEqual({ ...savedDraft.data, timeoutSeconds: 120, maxRetries: 5 });
    click(/^切换内容版本/);
    pick(/固定审阅 S1/);
    expect(card()).toHaveTextContent('60 秒');
    expect(card()).toHaveTextContent('3 次');
    click('查看当时的草稿差异');
    expect(card()).toHaveTextContent('工作区修订 7');
    tab('保存修改');
    expect(card()).toHaveTextContent('已保存 · 最大重试次数 5 次');
    click('添加工具');
    pick('版本历史');
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(card()).toHaveTextContent('提交 A');
    expect(card()).toHaveTextContent('提交 P');
    expect(card()).not.toHaveTextContent('S2');
    expect(request).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('keeps the historical snapshot readable and requires a new explicit preparation after saving', () => {
    editAndSaveTimeout();
    save('最大重试次数');
    click('审阅与提交');
    click('准备审阅');
    tab('编辑内容');
    input('超时时间', '180');
    tab('审阅与提交');
    absent(/^确认模拟提交/);
    click('返回编辑');
    expect(screen.getByRole('textbox', { name: '超时时间' })).toHaveValue('180');
    click('应用到工作副本');
    tab('审阅与提交');
    expect(card()).toHaveTextContent('180 秒');
    absent(/^确认模拟提交/);
    tab('保存修改');
    save('超时时间');
    click('审阅与提交');
    expect(card()).toHaveTextContent('固定审阅 S2');
    expect(card()).toHaveTextContent('120 秒');
    expect(card()).not.toHaveTextContent('180 秒');
    absent(/^确认模拟提交/);
    click('载入修订 10');
    expect(card()).toHaveTextContent('180 秒');
    absent(/^确认模拟提交/);
    click('准备审阅');
    expect(card()).toHaveTextContent('固定审阅 S3');
    click('查看快照');
    expect(card()).toHaveTextContent('180 秒');
    click(/^切换内容版本/);
    pick(/固定审阅 S2/);
    expect(card()).toHaveTextContent('120 秒');
    click('查看当时的草稿差异');
    expect(card()).toHaveTextContent('工作区修订 9');
    expect(card()).toHaveTextContent('120 秒');
    expect(card()).not.toHaveTextContent('180 秒');
  });

  it('returns to the saved range without a receipt and reopens the exact pinned snapshot', () => {
    editAndSaveTimeout();
    save('最大重试次数');
    click('审阅与提交');
    click('准备审阅');
    expect(button('确认模拟提交 S2')).not.toHaveFocus();
    expect(fireEvent.keyDown(button('确认模拟提交 S2'), { key: 'Enter', repeat: true })).toBe(
      false
    );
    click('返回核对');
    expect(card()).toHaveTextContent('已保存草稿');
    expect(card()).toHaveTextContent('已保留固定审阅 S2');
    absent(/^确认模拟提交/);
    click('操作记录');
    expect(within(card()).queryByText('确认模拟提交')).toBeNull();
    tab('审阅与提交');
    click('查看固定版 S2');
    expect(card()).toHaveTextContent('固定审阅 S2');
    expect(card()).toHaveTextContent('工作区修订 9');
    expect(button('确认模拟提交 S2')).toBeVisible();
    fireEvent.keyDown(button('返回核对'), { key: 'Escape' });
    expect(button('查看固定版 S2')).toBeVisible();
  });

  it('cannot resume an old decision after returning and saving a new revision', () => {
    editAndSaveTimeout();
    save('最大重试次数');
    click('审阅与提交');
    click('准备审阅');
    click('返回核对');
    tab('编辑内容');
    input('超时时间', '180');
    click('应用到工作副本');
    tab('保存修改');
    save('超时时间');
    click('审阅与提交');
    expect(card()).toHaveTextContent('120 秒');
    absent('查看固定版 S2');
    absent(/^确认模拟提交/);
    click('载入修订 10');
    expect(card()).toHaveTextContent('180 秒');
    expect(card()).not.toHaveTextContent('已保留固定审阅 S2');
    absent(/^确认模拟提交/);
    click('准备审阅');
    expect(button('确认模拟提交 S3')).toBeVisible();
    absent('确认模拟提交 S2');
  });

  it('discards just the named local remainder on request and preserves the old comparison and saved values', async () => {
    editAndSaveTimeout();
    click('审阅与提交');
    click('处理本地修改');
    const decision = within(card()).getByRole('group', { name: /副本 L3/ });
    expect(decision).toHaveTextContent('最大重试次数 5 次');
    expect(decision).not.toHaveTextContent('超时时间');
    pick('放弃本地修改');
    await waitFor(() => expect(button('准备审阅')).toBeVisible());
    expect(within(card()).getByRole('status')).toHaveFocus();
    expect(card()).toHaveTextContent('120 秒');
    expect(card()).toHaveTextContent('3 次');
    expect(card()).not.toHaveTextContent('5 次');
    absent(/^确认模拟提交/);
    tab('编辑内容');
    expect(screen.getByRole('textbox', { name: '最大重试次数' })).toHaveValue('3');
    tab('审阅与提交');
    click('操作记录');
    click('放弃前的差异');
    expect(card()).toHaveTextContent('打开时的本地副本 L3');
    expect(card()).toHaveTextContent('5 次');
    absent('保存修改');
  });

  it('keeps an inspected draft pinned when the alternate 12-field sample loads', () => {
    render(<WorkspacePreview />);
    click('打开工具');
    pick('审阅与提交');
    expect(card()).toHaveTextContent('工作区修订 7');
    click('样稿控制');
    pick('模拟草稿更新');
    click('关闭样稿控制');
    expect(card()).toHaveTextContent('60 秒');
    expect(card()).not.toHaveTextContent('90 秒');
    absent('准备审阅');
    click('载入修订 8');
    expect(card()).toHaveTextContent('90 秒');
    expect(card()).toHaveTextContent('12 个字段');
    click('准备审阅');
    expect(card()).toHaveTextContent('固定审阅 S2');
    expect(card()).toHaveTextContent('工作区修订 8');
    expect(card()).toHaveTextContent('12 个字段');
  });
});
