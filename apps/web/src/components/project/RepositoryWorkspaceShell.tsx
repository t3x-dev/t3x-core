'use client';

import { lazy, Suspense, useState } from 'react';
import { useAppearance } from '@/components/workspace-shell/appearance';
import { useAppearanceTool } from '@/components/workspace-shell/cards/AppearanceSettings';
import { useShellCopy } from '@/components/workspace-shell/copy';
import { preview, threads } from '@/components/workspace-shell/examples/repository';
import palette from '@/components/workspace-shell/palette.module.css';
import { useLocalConversations } from '@/components/workspace-shell/useLocalConversations';
import { useShellNavigation } from '@/components/workspace-shell/useShellNavigation';
import { WorkspaceShell } from '@/components/workspace-shell/WorkspaceShell';
import { getProjectTabLabel } from './projectTabModel';
import styles from './RepositoryWorkspaceShell.module.css';

const LiveWorkspace = lazy(() => import('@/components/workspace-shell/live/LiveWorkspace'));

// Opening the repository tab is local. Mount the private workspace selector
// only after an explicit switch, keeping the examples isolated and intact.
export default function RepositoryWorkspaceShell({
  projectId,
  name,
  canEdit = false,
}: {
  projectId: string;
  name: string;
  canEdit?: boolean;
}) {
  const [live, setLive] = useState(false);
  const copy = useShellCopy();
  const conversations = useLocalConversations([{ id: projectId, name, threads }]);
  const { workspace, forProject } = useShellNavigation(conversations);
  const appearance = useAppearance('inset');
  const settings = useAppearanceTool(appearance);
  const { tools } = preview.useTools();
  return (
    <div lang="en" className={`${palette.scope} ${styles.page}`}>
      {live && (
        <Suspense fallback={<output>Opening live chat…</output>}>
          <LiveWorkspace projectId={projectId} canEdit={canEdit} exit={() => setLive(false)} />
        </Suspense>
      )}
      <div className={styles.examples} hidden={live}>
        <WorkspaceShell
          {...forProject(projectId)}
          title={getProjectTabLabel('workspace-shell')}
          status={
            <>
              <span className={styles.sample}>{copy.sampleData}</span>
              <button type="button" className={styles.connect} onClick={() => setLive(true)}>
                Connect workspace
              </button>
              <button
                type="button"
                className={styles.layout}
                aria-label={settings.label}
                aria-description={appearance.previewing ? copy.previewing : undefined}
                onClick={() => workspace.current?.openTool(settings.id)}
              >
                <settings.icon size={16} />
                {settings.label}
                {appearance.previewing && <span>{copy.previewing}</span>}
              </button>
            </>
          }
          appearance={appearance.shown}
          threads={conversations.projects[0].threads}
          tools={[...tools, settings]}
          onMessage={conversations.send}
        />
      </div>
    </div>
  );
}
