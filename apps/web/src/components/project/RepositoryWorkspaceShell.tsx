'use client';

import { useSearchParams } from 'next/navigation';
import LiveWorkspace from '@/components/workspace-shell/live/LiveWorkspace';
import palette from '@/components/workspace-shell/palette.module.css';
import { ShareCardRepository } from '@/components/workspaces/WorkspaceShareCard';
import { parseStateEntry } from '@/domain/project/workspaceEntry';
import styles from './RepositoryWorkspaceShell.module.css';

interface ShellProps {
  projectId: string;
  name: string;
  description?: string;
  canEdit?: boolean;
  branch?: string;
  onBranchChange: (branch: string) => void;
}

export default function RepositoryWorkspaceShell({
  projectId,
  name,
  description,
  canEdit = false,
  branch = 'main',
  onBranchChange,
}: ShellProps) {
  const params = useSearchParams();
  const entry = parseStateEntry(params);
  return (
    <div lang="en" className={`${palette.scope} ${styles.page}`}>
      <div className={styles.live}>
        <ShareCardRepository.Provider value={{ name, description }}>
          <LiveWorkspace
            projectId={projectId}
            entry={entry}
            draftId={params.get('draft') ?? undefined}
            projectName={name}
            branch={branch}
            canEdit={canEdit}
            change={onBranchChange}
          />
        </ShareCardRepository.Provider>
      </div>
    </div>
  );
}
