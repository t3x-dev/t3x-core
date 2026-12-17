'use client';

import {
  Bot,
  Boxes,
  Braces,
  Check,
  ChevronDown,
  CircleCheck,
  Database,
  FileClock,
  GitPullRequest,
  LayoutGrid,
  ListChecks,
  MessageSquarePlus,
  Settings,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import header from '@/components/layout/AppHeader.module.css';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import palette from '@/components/workspace-shell/palette.module.css';
import type { Appearance, Message, Tool } from '@/components/workspace-shell/shell';
import { WorkspaceShell } from '@/components/workspace-shell/WorkspaceShell';
import { changeTools, draftUpdate } from './changeExamples';
import { examples, initialThreads, replies } from './examples';
import styles from './Preview.module.css';
import { SampleForm, SampleList } from './SampleCards';

const navigation = [
  [Database, 'State'],
  [Braces, 'Schema'],
  [Boxes, 'Workspace'],
  [CircleCheck, 'Run'],
  [GitPullRequest, 'Pull requests'],
  [LayoutGrid, 'Community'],
  [Settings, 'Settings'],
] as const;

const appearances = [
  ['continuous', '通栏'],
  ['cards', '双卡'],
  ['inset', '右侧嵌板'],
] as const;

const sampleTools: Tool[] = [
  {
    id: 'list',
    label: '功能清单',
    group: '示例工具',
    icon: ListChecks,
    tone: 'teal',
    render: () => <SampleList />,
  },
  ...examples.map(
    (example): Tool => ({
      ...example,
      group: '示例工具',
      render: ({ onDirtyChange }) => <SampleForm example={example} onDirtyChange={onDirtyChange} />,
    })
  ),
];

function PreviewControls({
  appearance,
  onChange,
  onReply,
  onUpdate,
}: {
  appearance: Appearance;
  onChange: (appearance: Appearance) => void;
  onReply: () => void;
  onUpdate?: () => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={styles.trigger}>
          <SlidersHorizontal size={15} />
          样稿控制
          <ChevronDown size={14} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className={`${palette.scope} ${styles.options}`}
        aria-label="样稿控制"
      >
        <h2>工作区风格</h2>
        <div className={styles.choices}>
          {appearances.map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={appearance === id}
              onClick={() => onChange(id)}
            >
              <span data-option={id} aria-hidden="true" className={styles.miniature}>
                <i />
                <i />
              </span>
              {name}
              {appearance === id && <Check size={13} aria-hidden="true" />}
            </button>
          ))}
        </div>
        <PopoverClose asChild>
          <button type="button" className={styles.reply} disabled={!onUpdate} onClick={onUpdate}>
            <FileClock size={16} />
            {onUpdate ? '模拟草稿更新' : '已模拟更新至工作区修订 8'}
          </button>
        </PopoverClose>
        <PopoverClose asChild>
          <button type="button" className={styles.reply} onClick={onReply}>
            <MessageSquarePlus size={16} />
            追加示例回复
          </button>
        </PopoverClose>
        <p>仅使用模拟数据，刷新后重置。</p>
      </PopoverContent>
    </Popover>
  );
}

export function WorkspacePreview() {
  const [appearance, setAppearance] = useState<Appearance>('inset');
  const [threads, setThreads] = useState(initialThreads);
  const [current, setCurrent] = useState(initialThreads[0].id);
  const [hasUpdate, setHasUpdate] = useState(false);

  function simulateUpdate() {
    setHasUpdate(true);
    setThreads((previous) =>
      previous.map((thread) =>
        thread.id === 'requirements'
          ? { ...thread, messages: [...thread.messages, draftUpdate] }
          : thread
      )
    );
  }

  function append(author: Message['author'], text?: string) {
    setThreads((previous) =>
      previous.map((thread) => {
        if (thread.id !== current) return thread;
        const index = thread.messages.length;
        const message = {
          id: String(index),
          author,
          text:
            text ??
            replies[
              thread.messages.filter((m) => m.author === 'assistant').length % replies.length
            ],
        };
        return { ...thread, messages: [...thread.messages, message] };
      })
    );
  }

  return (
    <div className={`${palette.scope} ${styles.preview}`} lang="zh-CN">
      <AppHeader
        context={
          <>
            <span className={styles.owner}>
              <Users size={16} /> t3x-dev <span>/</span>
            </span>
            <span className={styles.repo}>
              <Bot size={16} /> project-notes
            </span>
            <span className={header.contextBadge}>模拟数据</span>
          </>
        }
        end={
          <PreviewControls
            appearance={appearance}
            onChange={setAppearance}
            onUpdate={hasUpdate ? undefined : simulateUpdate}
            onReply={() => append('assistant')}
          />
        }
        secondaryNavigation={
          <nav className={header.tabs} aria-label="仓库导航示例">
            {navigation.map(([Icon, name]) => (
              <span
                key={name}
                className={header.tab}
                aria-current={name === 'Workspace' ? 'page' : undefined}
              >
                <Icon />
                {name}
              </span>
            ))}
          </nav>
        }
      />
      <WorkspaceShell
        title="产品需求"
        appearance={appearance}
        threads={threads}
        current={current}
        onSwitch={setCurrent}
        tools={[...changeTools(hasUpdate), ...sampleTools]}
        onMessage={(text) => append('user', text)}
      />
    </div>
  );
}
