'use client';

import { useSearchParams } from 'next/navigation';
import { lazy, Suspense, useState } from 'react';
import LiveWorkspace from '@/components/workspace-shell/live/LiveWorkspace';
import palette from '@/components/workspace-shell/palette.module.css';
import { ShareCardRepository } from '@/components/workspaces/WorkspaceShareCard';
import { parseStateEntry } from '@/domain/project/workspaceEntry';
import styles from './RepositoryWorkspaceShell.module.css';

const SampleWorkspace = lazy(() => import('./RepositoryWorkspaceSample'));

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
  const entry = parseStateEntry(useSearchParams());
  const [sample, setSample] = useState(false);
  return (
    <div lang="en" className={`${palette.scope} ${styles.page}`}>
      <div className={styles.live} hidden={sample}>
        <ShareCardRepository.Provider value={{ name, description }}>
          <LiveWorkspace
            projectId={projectId}
            entry={entry}
            projectName={name}
            branch={branch}
            canEdit={canEdit}
            change={onBranchChange}
            showSample={() => setSample(true)}
          />
        </ShareCardRepository.Provider>
      </div>
      {sample && (
        <Suspense fallback={<output>Opening sample…</output>}>
          <SampleWorkspace projectId={projectId} name={name} exit={() => setSample(false)} />
        </Suspense>
      )}
    </div>
  );
}
