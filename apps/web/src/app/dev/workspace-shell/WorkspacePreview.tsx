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
  Users,
} from 'lucide-react';
import { AppHeader } from '@/components/layout/AppHeader';
import header from '@/components/layout/AppHeader.module.css';
import { useAppearance } from '@/components/workspace-shell/appearance';
import { useAppearanceTool } from '@/components/workspace-shell/cards/AppearanceSettings';
import { ShellCopyContext } from '@/components/workspace-shell/copy';
import palette from '@/components/workspace-shell/palette.module.css';
import type { Tool } from '@/components/workspace-shell/shell';
import { useShellNavigation } from '@/components/workspace-shell/useShellNavigation';
import { WorkspaceShell } from '@/components/workspace-shell/WorkspaceShell';
import { examples } from './examples';
import styles from './Preview.module.css';
import { PreviewControls } from './PreviewControls';
import { previewCopy } from './previewCopy';
import { productId, usePreviewProjects } from './previewProjects';
import { SampleForm, SampleList } from './SampleCards';
import { designSample } from './sample';

const navigation = [
  [Database, 'State'],
  [Braces, 'Schema'],
  [Boxes, 'Workspace'],
  [CircleCheck, 'Run'],
  [GitPullRequest, 'Pull requests'],
  [LayoutGrid, 'Community'],
  [Settings, 'Settings'],
] as const;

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
  return (
    <ShellCopyContext.Provider value={previewCopy}>
      <DesignPreview />
    </ShellCopyContext.Provider>
  );
}

function DesignPreview() {
  const appearance = useAppearance('inset');
  const settings = useAppearanceTool(appearance);
  const conversations = usePreviewProjects();
  const { projects, active, send, add } = conversations;
  const { workspace, forProject } = useShellNavigation(conversations);
  const { tools: examplesForProject, session, simulate } = designSample.useTools();
  function simulateUpdate() {
    if (!simulate) return;
    simulate();
    add(productId, 'requirements', designSample.draftUpdate);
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

  const productTools = [...examplesForProject, ...sampleTools];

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
            <span className={header.contextBadge}>{previewCopy.sampleData}</span>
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
                {...forProject(project.id)}
                title={project.name}
                appearance={appearance.shown}
                sizing={appearance.sizing}
                threads={project.threads}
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
