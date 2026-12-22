import { Info } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useDeploymentCapabilities } from '@/components/deployment/DeploymentCapabilitiesProvider';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { getCanonicalRepositoryPath } from '@/domain/project/repoPath';
import { useAuthMe } from '@/hooks/shared/useAuthMe';
import { useSessionUserId } from '@/hooks/shared/useSession';
import type { WorkspaceCandidate } from '@/types/workspaces';
import styles from './WorkspaceComposeSurface.module.css';

interface DraftDetailsProps {
  candidate: Pick<WorkspaceCandidate, 'id' | 'projectId' | 'targetBranch'>;
  pathname: string;
}

function DraftDetails({ candidate, pathname }: DraftDetailsProps) {
  const { capabilities, status } = useDeploymentCapabilities();
  const { loadAuthMe } = useAuthMe();
  const userId = useSessionUserId();
  const authDisabled = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  const [account, setAccount] = useState<string | null>();
  useEffect(() => {
    if (authDisabled) return;
    let active = true;
    setAccount(undefined);
    void loadAuthMe()
      .then((user) => {
        if (!active) return;
        setAccount(userId && user.id !== userId ? null : user.username || user.name || user.id);
      })
      .catch(() => {
        if (active) setAccount(null);
      });
    return () => {
      active = false;
    };
  }, [authDisabled, loadAuthMe, userId]);

  const repository = getCanonicalRepositoryPath(pathname)?.slice(1) || candidate.projectId;
  // The browser connects to the same-origin proxy. Its host does not identify the deployment.
  const { origin, hostname } = window.location;
  const localAddress = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  const mode = capabilities.deployment_mode;
  const deployment =
    status === 'loading'
      ? 'Checking deployment…'
      : mode === 'managed'
        ? 'Managed cloud'
        : mode === 'self_hosted'
          ? 'Self-hosted'
          : 'Deployment unavailable';

  return (
    <>
      <h3 className="text-sm font-semibold">Draft details</h3>
      <dl className={styles.draftFacts}>
        <div>
          <dt>Account</dt>
          <dd aria-live="polite">
            {authDisabled
              ? 'Local user · sign-in disabled'
              : account === undefined
                ? 'Checking account…'
                : (account ?? 'Account unavailable')}
          </dd>
        </div>
        <div>
          <dt>Repository</dt>
          <dd>{repository}</dd>
        </div>
        <div>
          <dt>Branch</dt>
          <dd>{candidate.targetBranch || 'Unavailable'}</dd>
        </div>
        <div>
          <dt>Workspace</dt>
          <dd>{candidate.id}</dd>
        </div>
        <div>
          <dt>Draft server</dt>
          <dd>
            {deployment}
            {localAddress && ' · local address'}
            <br />
            {origin}
          </dd>
        </div>
        <div>
          <dt>Visibility</dt>
          <dd>
            {authDisabled
              ? 'No account isolation'
              : account
                ? 'Only you and your authorized clients'
                : 'Not verified'}
          </dd>
        </div>
      </dl>
      <p className="text-xs text-[var(--text-secondary)]">
        Saving a draft does not update the branch. A commit shares the changes with your team.
      </p>
    </>
  );
}

export function WorkspaceDraftDetails(props: DraftDetailsProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={styles.draftInfo}
          aria-label="Draft details"
          title="Draft details"
        >
          <Info aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Draft details"
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className="w-[min(23rem,calc(100vw-24px))] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto"
      >
        <DraftDetails {...props} />
      </PopoverContent>
    </Popover>
  );
}
