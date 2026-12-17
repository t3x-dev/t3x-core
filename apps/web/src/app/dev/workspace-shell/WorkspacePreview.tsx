'use client';

import {
  Bot,
  Boxes,
  Braces,
  CircleCheck,
  Database,
  GitPullRequest,
  LayoutGrid,
  ListChecks,
  PanelsTopLeft,
  Settings,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import header from '@/components/layout/AppHeader.module.css';
import { type AppearanceState, useAppearance } from '@/components/workspace-shell/appearance';
import { useConversationSidebar } from '@/components/workspace-shell/ConversationSidebar';
import { AppearanceSettings } from '@/components/workspace-shell/cards/AppearanceSettings';
import palette from '@/components/workspace-shell/palette.module.css';
import type { Tool } from '@/components/workspace-shell/shell';
import {
  WorkspaceShell,
  type WorkspaceShellHandle,
} from '@/components/workspace-shell/WorkspaceShell';
import { activityTools } from './activityExamples';
import { changeTools, draftUpdate } from './changeExamples';
import { contentTools } from './contentExamples';
import { useExampleSession } from './editExamples';
import { examples } from './examples';
import styles from './Preview.module.css';
import { PreviewControls } from './PreviewControls';
import { productId, usePreviewProjects } from './previewProjects';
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

const guideTools = sampleTools
  .filter((tool) => ['download', 'sharing', 'members'].includes(tool.id))
  .map((tool): Tool => ({ ...tool, entries: [{ section: 'common' }] }));

export function WorkspacePreview() {
  const workspace = useRef<WorkspaceShellHandle>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const appearance = useAppearance('inset');
  const settings = appearanceTool(appearance);
  const { projects, active, select, update, send, add } = usePreviewProjects();
  const { session, editor, save, review, simulate } = useExampleSession();
  const previous = useRef(active);
  const sidebar = useConversationSidebar({
    open,
    projects,
    active,
    onSelect: select,
    onChange: update,
    onClose: () => setOpen(false),
    restoreFocus: () => toggle.current?.focus(),
  });

  useLayoutEffect(() => {
    if (previous.current === active) return;
    previous.current = active;
    workspace.current?.showConversation();
  }, [active]);

  function simulateUpdate() {
    if (!simulate) return;
    simulate();
    add(productId, 'requirements', draftUpdate);
  }

  const controls: Tool = {
    id: 'preview-controls',
    label: '样稿控制',
    icon: PanelsTopLeft,
    tone: 'teal',
    entries: [{ section: 'settings', keywords: '模拟 草稿更新 追加 示例回复' }],
    closePrompt: settings.closePrompt,
    render: ({ openTool }) => (
      <PreviewControls
        key={active.thread}
        appearance={appearance}
        openAppearance={() => openTool(settings.id)}
        sampleShown={
          active.project === productId ? session.some((step) => step.kind === 'sample') : undefined
        }
        onUpdate={active.project === productId && simulate ? simulateUpdate : undefined}
        onReply={() => send()}
      />
    ),
  };

  const productTools = [
    ...contentTools(session, editor),
    editor,
    ...changeTools(session, save),
    ...versionTools,
    ...activityTools(session),
    review,
    save,
    ...sampleTools,
  ];

  return (
    <div className={`${palette.scope} ${styles.preview}`} lang="zh-CN">
      <AppHeader
        context={
          <>
            <span className={styles.owner}>
              <Users size={16} /> t3x-dev <span>/</span>
            </span>
            <span className={styles.repo}>
              <Bot size={16} /> {active.project}
            </span>
            <span className={header.contextBadge}>模拟数据</span>
          </>
        }
        end={
          <button
            type="button"
            className={styles.trigger}
            aria-label={controls.label}
            aria-description={appearance.previewing ? '外观试看中' : undefined}
            onClick={() => workspace.current?.openTool(controls.id)}
          >
            <controls.icon size={16} />
            <span>{controls.label}</span>
            {appearance.previewing && <span className={styles.trying}>试看中</span>}
          </button>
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
      <div className={styles.workArea}>
        {projects.map((project) => {
          const visible = project.id === active.project;
          const tools = project.id === productId ? productTools : guideTools;
          return (
            <div key={project.id} hidden={!visible} className={styles.project}>
              <WorkspaceShell
                ref={visible ? workspace : null}
                title={project.name}
                appearance={appearance.shown}
                threads={project.threads}
                current={visible ? active.thread : ''}
                navigation={{
                  open,
                  sidebar: visible ? sidebar : null,
                  trigger: visible ? toggle : null,
                  toggle: () => setOpen(true),
                }}
                tools={[...tools, settings, controls]}
                onMessage={send}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
