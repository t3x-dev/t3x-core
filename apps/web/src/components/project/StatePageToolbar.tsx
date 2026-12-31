'use client';

import type { RepositoryIcon } from '@t3x-dev/api-client';
import { ArrowLeft, Eye, GitCommit, Pencil, TableProperties } from 'lucide-react';
import Link from 'next/link';
import { PublishContentButton } from '@/components/content/PublishContentButton';
import { AgentAccessLink } from '@/components/project/agent-access/AgentAccessLink';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { commitTitle, shortHash } from '@/domain/format/formatters';
import { checksHref } from '@/domain/project/checks';
import { stateReturnLabel } from '@/domain/project/historyLocation';
import { historyCommitHref } from '@/domain/project/objectLocation';
import type { ApiCommit } from '@/types/api';
import { RepositoryMark } from './RepositoryIdentity';
import { StateBranchControls } from './StateBranchControls';
import inspectionStyles from './StateInspection.module.css';
import overviewStyles from './StateOverviewView.module.css';
import frameStyles from './StatePageFrame.module.css';
import { StateShareButton } from './StateShareButton';
import { StateVersionActions } from './StateVersionActions';

export function StatePageToolbar({
  projectId,
  projectName,
  repositoryNamespace,
  repositoryPath,
  repositoryIcon,
  branch,
  branchOptions,
  headCommit,
  versionHref,
  returnHref,
  onViewLatest,
  shareHref,
  headCommitHash,
  sourceCommitHash,
  historyHref,
  agentAccessHref,
  onBranchChange,
  onCreateBranch,
  workspaceHref,
  historical,
  editing,
  onEdit,
  canProposeChanges,
  canManageAgentAccess,
}: {
  projectId: string;
  projectName: string;
  repositoryNamespace?: string;
  repositoryPath?: string;
  repositoryIcon?: RepositoryIcon | null;
  historical: boolean;
  /** The page is in Edit mode, which ends with its own Save. */
  editing?: boolean;
  /** Opens the values for editing right here. */
  onEdit?: () => void;
  branch: string;
  branchOptions: string[];
  headCommit: ApiCommit | null;
  versionHref?: string;
  returnHref?: string;
  onViewLatest: () => void;
  shareHref?: string;
  headCommitHash: string | null;
  sourceCommitHash?: string;
  historyHref: string;
  agentAccessHref: string;
  onBranchChange: (branch: string) => void;
  onCreateBranch: (name: string, fromBranch: string) => Promise<unknown>;
  workspaceHref: string;
  canProposeChanges: boolean;
  canManageAgentAccess: boolean;
}) {
  const versionStatus = !headCommitHash
    ? 'Pinned version'
    : headCommit?.hash === headCommitHash
      ? 'Pinned at branch tip'
      : 'Historical version';
  const commitHref = headCommit ? historyCommitHref(historyHref, headCommit) : historyHref;
  return (
    <header className={`${inspectionStyles.surface} ${frameStyles.toolbarViewport}`}>
      <div className={frameStyles.bounds}>
        <div className={inspectionStyles.headingRow}>
          <h1 className={inspectionStyles.repositoryTitle}>
            <RepositoryMark icon={repositoryIcon} name={projectName} />
            <span>{projectName}</span>
          </h1>
          <StateBranchControls
            branch={branch}
            branchOptions={branchOptions}
            headCommitHash={headCommitHash}
            sourceCommitHash={sourceCommitHash}
            onBranchChange={onBranchChange}
            onCreateBranch={canProposeChanges ? onCreateBranch : undefined}
            showCreate={false}
          />
          <div className={overviewStyles.actions}>
            {headCommit?.project_id === projectId && repositoryNamespace ? (
              <PublishContentButton
                projectId={projectId}
                namespace={repositoryNamespace}
                commitDigest={headCommit.hash}
              />
            ) : null}
            {canManageAgentAccess && <AgentAccessLink href={agentAccessHref} />}
            {headCommit?.project_id === projectId ? (
              <StateShareButton
                key={headCommit.hash}
                projectId={projectId}
                projectName={projectName}
                commitDigest={headCommit.hash}
                canCreateLink={canProposeChanges}
                repositoryPath={repositoryPath}
                branch={branch}
              />
            ) : null}
            {headCommit?.project_id === projectId && versionHref ? (
              <StateVersionActions
                key={`${headCommit.hash}:${versionHref}`}
                href={versionHref}
                shareHref={shareHref}
                historyHref={historyHref}
                runsHref={checksHref(projectId, {
                  repositoryPath,
                  commit: headCommit.hash,
                  returnTo: versionHref,
                })}
                projectId={projectId}
                commitDigest={headCommit.hash}
              />
            ) : null}
            {editing ? null : canProposeChanges ? (
              headCommit || historical ? (
                <Link
                  href={workspaceHref}
                  title={
                    historical
                      ? 'Open your draft on ' + branch + '. This commit stays unchanged.'
                      : undefined
                  }
                  className={onEdit ? undefined : overviewStyles.primary}
                >
                  {onEdit ? null : <Pencil aria-hidden="true" />}
                  Propose change
                </Link>
              ) : null
            ) : (
              <span className={overviewStyles.sidebarHint}>Read-only access</span>
            )}
            {onEdit && !editing && canProposeChanges ? (
              <button type="button" className={overviewStyles.primary} onClick={onEdit}>
                <Pencil aria-hidden="true" />
                Edit
              </button>
            ) : null}
          </div>
        </div>
        {historical ? (
          <div className={inspectionStyles.versionRow}>
            <div className={inspectionStyles.headerContext}>
              {headCommit ? (
                <span className={inspectionStyles.revisionContext}>
                  <Link
                    href={commitHref}
                    aria-label={`View commit ${headCommit.hash}`}
                    title={headCommit.hash}
                  >
                    <GitCommit aria-hidden="true" />
                    {headCommit.address_number ? <span>#{headCommit.address_number}</span> : null}
                    <code>{shortHash(headCommit.hash)}</code>
                  </Link>
                  <span>{versionStatus}</span>
                  <span>{commitTitle(headCommit.message, headCommit.operation_count)}</span>
                </span>
              ) : null}
              <button type="button" onClick={onViewLatest} className={inspectionStyles.latest}>
                {headCommitHash === sourceCommitHash ? 'Return to branch' : 'View latest'}
              </button>
              {returnHref && (
                <Link href={returnHref} className={inspectionStyles.returnLink} prefetch={false}>
                  <ArrowLeft size={14} aria-hidden="true" /> {stateReturnLabel(returnHref)}
                </Link>
              )}
            </div>
          </div>
        ) : null}
        <div className={inspectionStyles.viewNavigation}>
          <TabsList aria-label="State views" className={overviewStyles.viewTabs}>
            {(
              [
                { id: 'overview', label: 'Overview', icon: Eye },
                { id: 'structure', label: 'Structure', icon: TableProperties },
              ] as const
            ).map((view) => {
              const Icon = view.icon;
              return (
                <TabsTrigger key={view.id} value={view.id}>
                  <Icon aria-hidden="true" />
                  {view.label}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>
      </div>
    </header>
  );
}
