// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sample } from '@/app/dev/workspace-shell/sample';
import { WorkspacePreview } from '@/app/dev/workspace-shell/WorkspacePreview';
import { ContentBrowser } from '@/components/workspace-shell/cards/ContentBrowser';
import { contentId } from '@/domain/workspace-shell/content';
import { renderDesignSample } from './renderDesignSample';

const {
  baseline,
  cleanCopy,
  draft,
  fixedReview,
  local,
  localCopy,
  nextDraft,
  savedDraft,
  updated,
} = sample;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const panel = () => screen.getByRole('tabpanel');
const inCard = (name: string | RegExp) =>
  fireEvent.click(within(panel()).getByRole('button', { name }));
const pick = (name: string | RegExp) =>
  fireEvent.click(
    within(screen.queryByRole('dialog') ?? screen.getByRole('tabpanel')).getByRole('button', {
      name,
    })
  );
const switchTo = (name: string | RegExp) => {
  inCard(/^切换内容版本/);
  pick(name);
};
const yaml = () => load(panel().querySelector('pre')?.textContent ?? '');
const tab = (name: string) => screen.getByRole('tab', { name });
const activate = (name: string) => fireEvent.mouseDown(tab(name), { button: 0 });

describe('Content snapshots in the workspace preview', () => {
  it('distinguishes snapshots by exact subject even when their values match', () => {
    const targets = [
      baseline,
      savedDraft,
      localCopy,
      fixedReview,
      nextDraft,
      cleanCopy,
      { ...fixedReview, version: { ...fixedReview.version, id: 'S2' } },
      { ...fixedReview, version: { ...fixedReview.version, revision: 8 } },
      { ...fixedReview, workspace: 'other' },
      { ...fixedReview, branch: 'other' },
      { ...fixedReview, project: 'other' },
      { ...fixedReview, objectId: 'other' },
    ];
    expect(new Set(targets.map(contentId))).toHaveLength(targets.length);
    expect(savedDraft.data).toEqual(fixedReview.data);
    expect(nextDraft.data).toEqual(cleanCopy.data);
    const renamed = { ...savedDraft, name: '另一个显示名', path: 'another.path' };
    expect(contentId(renamed)).toBe(contentId(savedDraft));
  });

  it('keeps the comparison endpoints consistent with every field in the displayed documents', () => {
    for (const [comparison, from, to, count] of [
      [draft, baseline, savedDraft, 4],
      [local, savedDraft, localCopy, 1],
      [updated, baseline, nextDraft, 12],
    ] as const) {
      expect(comparison.from).toEqual(from.version);
      expect(comparison.to).toEqual(to.version);
      const { result } = comparison;
      if (result.status !== 'ready') throw new Error('Missing fixture');
      expect(result.changes).toHaveLength(count);
      const after = { ...from.data };
      for (const change of result.changes) {
        expect(from.data[change.key]).toEqual(change.before);
        if (change.after === undefined) delete after[change.key];
        else after[change.key] = change.after;
      }
      expect(after).toStrictEqual(to.data);
    }
  });

  it('renders one card independently, preserving raw values and nested structure in YAML', () => {
    const record = { id: contentId(baseline), label: '提交 A' };
    renderDesignSample(
      <ContentBrowser snapshot={baseline} current={record} versions={[record]} onOpen={vi.fn()} />
    );
    expect(screen.getByText('空字符串')).toBeVisible();
    expect(screen.getByText('空值 (null)')).toBeVisible();
    expect(screen.getByText('30 秒')).toBeVisible();
    expect(screen.queryByText('重试间隔')).toBeNull();
    click('结构');
    fireEvent.click(screen.getByText('destinations'));
    fireEvent.click(screen.getByText('devices'));
    expect(screen.getByText('"手机"')).toBeVisible();
    expect(screen.getByText('""')).toBeVisible();
    click('YAML');
    expect(load(screen.getByText(/timeoutSeconds: 30/).textContent ?? '')).toStrictEqual(
      baseline.data
    );
    click('结构');
    expect(screen.getByText('"手机"')).toBeVisible();
  });

  it('uses the same working copy from the menu and Chat and the exact local range for comparison', async () => {
    const request = vi.spyOn(globalThis, 'fetch');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    render(<WorkspacePreview />);
    const input = () => screen.getByRole('textbox', { name: '输入消息' });
    fireEvent.change(input(), { target: { value: '我看到的版本' } });
    click('打开工具');
    pick(/^浏览内容.*副本/);
    expect(panel()).toHaveTextContent('工作副本 L1 · 未保存');
    expect(panel()).toHaveTextContent('90 秒');
    inCard('YAML');
    expect(yaml()).toEqual(localCopy.data);
    inCard('查看本地差异');
    expect(panel()).toHaveTextContent('本地副本 L1');
    expect(panel()).toHaveTextContent('60 秒');
    expect(panel()).toHaveTextContent('90 秒');
    click('网络设置 · 本地差异');
    click('网络设置 · 副本内容 L1');
    expect(yaml()).toEqual(localCopy.data);
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    inCard(/^切换内容版本/);
    expect(screen.getByRole('dialog')).toHaveTextContent('t3x-dev/project-notes');
    expect(screen.getByRole('dialog')).toHaveTextContent('network-settings');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^切换内容版本/ })).toHaveFocus()
    );
    switchTo(/已提交版本 A/);
    await waitFor(() => expect(tab('网络设置 · 提交 A')).toHaveFocus());
    expect(panel()).toHaveTextContent('30 秒');
    expect(input()).toHaveValue('我看到的版本');
    expect(request).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('never relabels saved or reviewed content on update and exposes the newer revision explicitly', () => {
    render(<WorkspacePreview />);
    click('网络设置 · 副本内容 L1');
    switchTo(/已保存草稿/);
    expect(panel()).toHaveTextContent('60 秒');
    switchTo(/固定审阅/);
    expect(panel()).toHaveTextContent('固定审阅 S1 · 工作区修订 7');
    inCard('YAML');
    click('样稿控制');
    pick('模拟草稿更新');
    click('关闭样稿控制');
    expect(yaml()).toEqual(fixedReview.data);
    inCard('查看当时的草稿差异');
    expect(panel()).toHaveTextContent('工作区修订 7');
    expect(panel()).not.toHaveTextContent('90 秒');
    activate('网络设置 · 审阅 S1');
    inCard('查看修订 8');
    expect(panel()).toHaveTextContent('已保存草稿 · 工作区修订 8');
    expect(panel()).toHaveTextContent('90 秒');
    inCard('YAML');
    expect(yaml()).toEqual(nextDraft.data);
    inCard('对比基线提交 A');
    expect(panel()).toHaveTextContent('12 个字段');
    activate('网络设置 · 草稿内容 7');
    expect(panel()).toHaveTextContent('60 秒');
    click('网络设置 · 副本内容 L1');
    expect(panel()).toHaveTextContent('更新前的本地副本 L1');
    inCard('YAML');
    expect(yaml()).toEqual(localCopy.data);
    click('添加工具');
    pick(/^浏览内容/);
    expect(panel()).toHaveTextContent('工作副本 · 与草稿一致，工作区修订 8');
    inCard('YAML');
    expect(yaml()).toEqual(cleanCopy.data);
    click('网络设置 · 草稿内容 8');
    expect(screen.getAllByRole('tab')).toHaveLength(7);
    expect(yaml()).toEqual(nextDraft.data);
  });
});
