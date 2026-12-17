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
import { useRef, useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import header from '@/components/layout/AppHeader.module.css';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  type AppearanceState,
  appearances,
  useAppearance,
} from '@/components/workspace-shell/appearance';
import {
  AppearanceSettings,
  AppearanceThumbnail,
} from '@/components/workspace-shell/cards/AppearanceSettings';
import palette from '@/components/workspace-shell/palette.module.css';
import type { Message, Tool } from '@/components/workspace-shell/shell';
import {
  WorkspaceShell,
  type WorkspaceShellHandle,
} from '@/components/workspace-shell/WorkspaceShell';
import { activityTools } from './activityExamples';
import { changeTools, draftUpdate } from './changeExamples';
import { contentTools } from './contentExamples';
import { useExampleSession } from './editExamples';
import { examples, initialThreads, replies } from './examples';
import styles from './Preview.module.css';
import { SampleForm, SampleList } from './SampleCards';
import { versionTools } from './versionExamples';

const navigation = [
  [Database, 'State'],
  [Braces, 'Schema'],
  [Boxes, 'Workspace'],
  [CircleCheck, 'Run'],
  [GitPullRequest, 'Pull requests'],
  [LayoutGrid, 'Community'],
  [Settings, 'Settings'],
] as const;

function appearanceTool(appearance: AppearanceState): Tool {
  return {
    id: 'appearance',
    entries: [{ section: 'settings', keywords: '风格 通栏 双卡 右侧嵌板' }],
    label: '外观设置',
    icon: SlidersHorizontal,
    tone: 'purple',
    render: () => <AppearanceSettings appearance={appearance} />,
    closePrompt: () =>
      appearance.previewing
        ? {
            description: '正在试看外观。放弃后将恢复上次应用的风格。',
            keepLabel: '继续试看',
            discardLabel: '放弃试看并关闭',
            onDiscard: appearance.cancel,
          }
        : undefined,
  };
}

const sampleTools: Tool[] = [
  {
    id: 'list',
    label: '功能清单',
    entries: [{ section: 'more' }],
    icon: ListChecks,
    tone: 'teal',
    render: () => <SampleList />,
  },
  ...examples.map(
    (example): Tool => ({
      ...example,
      entries: [{ section: 'more', keywords: example.summary }],
      closePrompt: (hasInput) =>
        hasInput
          ? {
              description: '这个标签里还有示例输入，关闭后将清空。',
              keepLabel: '取消',
              discardLabel: '放弃示例输入并关闭',
            }
          : undefined,
      render: ({ onDirtyChange }) => <SampleForm example={example} onDirtyChange={onDirtyChange} />,
    })
  ),
];

function PreviewControls({
  appearance,
  openAppearance,
  onReply,
  onUpdate,
  sampleShown,
}: {
  appearance: AppearanceState;
  openAppearance: () => void;
  onReply: () => void;
  onUpdate?: () => void;
  sampleShown: boolean;
}) {
  const opening = useRef(false);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={styles.trigger}
          aria-label="样稿控制"
          aria-description={appearance.previewing ? '外观试看中' : undefined}
        >
          <SlidersHorizontal size={15} />
          <span>样稿控制</span>
          {appearance.previewing && <span className={styles.trying}>试看中</span>}
          <ChevronDown size={14} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className={`${palette.scope} ${styles.options}`}
        aria-label="样稿控制"
        onCloseAutoFocus={(event) => {
          if (opening.current) event.preventDefault();
          opening.current = false;
        }}
      >
        <h2>工作区风格</h2>
        <div className={styles.choices}>
          {appearances.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              aria-label={name}
              aria-description={appearance.status(id) || undefined}
              aria-pressed={appearance.shown === id}
              onClick={() => appearance.show(id)}
            >
              <AppearanceThumbnail variant={id} />
              {name}
              {appearance.shown === id && <Check size={13} aria-hidden="true" />}
              <span>{appearance.status(id)}</span>
            </button>
          ))}
        </div>
        <div className={styles.settingLinks}>
          <PopoverClose asChild>
            <button
              type="button"
              onClick={() => {
                opening.current = true;
                openAppearance();
              }}
            >
              打开外观设置
            </button>
          </PopoverClose>
          {appearance.previewing && (
            <PopoverClose asChild>
              <button type="button" onClick={appearance.cancel}>
                取消试看
              </button>
            </PopoverClose>
          )}
        </div>
        <PopoverClose asChild>
          <button type="button" className={styles.reply} disabled={!onUpdate} onClick={onUpdate}>
            <FileClock size={16} />
            {onUpdate
              ? '模拟草稿更新'
              : sampleShown
                ? '已模拟更新至工作区修订 8'
                : '已手动编辑，暂停模拟更新'}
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
  const workspace = useRef<WorkspaceShellHandle>(null);
  const appearance = useAppearance('inset');
  const settings = appearanceTool(appearance);
  const [threads, setThreads] = useState(initialThreads);
  const [current, setCurrent] = useState(initialThreads[0].id);
  const { session, editor, save, review, simulate } = useExampleSession();

  function simulateUpdate() {
    if (!simulate) return;
    simulate();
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
            openAppearance={() => workspace.current?.openTool(settings.id)}
            sampleShown={session.some((step) => step.kind === 'sample')}
            onUpdate={simulate ? simulateUpdate : undefined}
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
        ref={workspace}
        title="产品需求"
        appearance={appearance.shown}
        threads={threads}
        current={current}
        onSwitch={setCurrent}
        tools={[
          ...contentTools(session, editor),
          editor,
          ...changeTools(session, save),
          ...versionTools,
          ...activityTools(session),
          review,
          save,
          settings,
          ...sampleTools,
        ]}
        onMessage={(text) => append('user', text)}
      />
    </div>
  );
}
