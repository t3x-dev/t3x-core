// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { sample } from '@/app/dev/workspace-shell/sample';
import { WorkspacePreview } from '@/app/dev/workspace-shell/WorkspacePreview';
import { ChangeDetails } from '@/components/workspace-shell/cards/ChangeDetails';
import { renderDesignSample } from './renderDesignSample';

const { baseline, committedChanges, previousCommit } = sample;

afterEach(cleanup);
const card = () => screen.getByRole('tabpanel');
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const pick = (name: string | RegExp) =>
  fireEvent.click(
    within(screen.queryByRole('dialog') ?? screen.getByRole('tabpanel')).getByRole('button', {
      name,
    })
  );
const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const documentData = () => load(card().querySelector('pre')?.textContent ?? '');

describe('Version history in the workspace shell', () => {
  it('lists only committed content and keeps both exact versions through a draft update', () => {
    render(<WorkspacePreview />);
    click('打开工具');
    pick('版本历史');
    expect(card()).toHaveTextContent('t3x-dev/project-notes / main');
    expect(screen.getAllByRole('article')).toHaveLength(2);
    const original = card().textContent;
    click('查看提交 P');
    expect(card()).toHaveTextContent('15 秒');
    click('YAML');
    expect(documentData()).toEqual(previousCommit.data);
    click('对比提交 A');
    expect(card()).not.toHaveTextContent('基线提交 P');
    expect(card()).toHaveTextContent('提交 P');
    expect(card()).toHaveTextContent('提交 A');
    expect(card()).toHaveTextContent('1 个字段');
    expect(card()).toHaveTextContent('15 秒');
    expect(card()).toHaveTextContent('30 秒');
    click('查看提交 A');
    click('YAML');
    expect(documentData()).toEqual(baseline.data);
    click('样稿控制');
    pick('模拟草稿更新');
    click('关闭样稿控制');
    expect(documentData()).toEqual(baseline.data);
    tab('版本历史');
    expect(card().textContent).toEqual(original);
    click('查看变更');
    expect(card()).toHaveAccessibleName('提交差异 · P → A');
    click('查看提交 A');
    expect(documentData()).toEqual(baseline.data);
    click('与上一版比较');
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    tab('网络设置 · 提交 P');
    expect(documentData()).toEqual(previousCommit.data);
  });

  it('finds a specific historical version from search and reuses the tab from the version picker', () => {
    render(<WorkspacePreview />);
    click('打开工具');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '已提交版本 Ａ' } });
    expect(screen.getByText('1 个结果')).toBeVisible();
    expect(screen.queryByRole('button', { name: /已提交版本 P/ })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '已提交版本 P' } });
    expect(screen.getByText('1 个结果')).toBeVisible();
    expect(screen.queryByRole('button', { name: /已提交版本 A/ })).toBeNull();
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
    expect(card()).toHaveTextContent('15 秒');
    click('网络设置 · 副本内容 L1');
    click(/^切换内容版本/);
    pick('已提交版本 P');
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(card()).toHaveAccessibleName('网络设置 · 提交 P');
  });

  it('names the actual missing commit when a comparison cannot be read', () => {
    renderDesignSample(
      <ChangeDetails
        comparison={{ ...committedChanges, result: { status: 'unavailable', missing: 'to' } }}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent('无法读取提交 A');
    expect(screen.queryByText('0 个字段')).toBeNull();
  });
});
