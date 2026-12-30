'use client';

import type { RepositoryIcon } from '@t3x-dev/api-client';
import { ArrowLeft, Eye, GitCommit, History, Pencil, TableProperties } from 'lucide-react';
import Link from 'next/link';
import { PublishContentButton } from '@/components/content/PublishContentButton';
import { AgentAccessLink } from '@/components/project/agent-access/AgentAccessLink';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { shortHash } from '@/domain/format/formatters';
import { stateReturnLabel } from '@/domain/project/historyLocation';
import { historyCommitHref } from '@/domain/project/objectLocation';
import type { ApiCommit } from '@/types/api';
import { NewFilesMenu, type OnFiles } from './AddFiles';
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
  onFiles,
  historical,
  editing,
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
  onCreateBranch: (name: string, fromBranch: string) => Promise<void>;
  workspaceHref: string;
  /** Takes files into this person's draft on the branch. */
  onFiles?: OnFiles;
  canProposeChanges: boolean;
  canManageAgentAccess: boolean;
}) {
  const versionStatus = !historical
    ? 'Committed'
    : !headCommitHash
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
          <div className={overviewStyles.actions}>
            <Link href={historyHref}>
              <History aria-hidden="true" /> History
            </Link>
            {canManageAgentAccess && <AgentAccessLink href={agentAccessHref} />}
            {headCommit && !historical && onFiles && <NewFilesMenu onFiles={onFiles} />}
            {editing ? null : canProposeChanges ? (
              headCommit || historical ? (
                <Link
                  href={workspaceHref}
                  title={
                    historical
                      ? 'Open your draft on ' + branch + '. This commit stays unchanged.'
                      : undefined
                  }
                  className={overviewStyles.primary}
                >
                  <Pencil aria-hidden="true" />
                  Propose change
                </Link>
              ) : null
            ) : (
              <span className={overviewStyles.sidebarHint}>Read-only access</span>
            )}
          </div>
        </div>
        <div className={inspectionStyles.versionRow}>
          <div className={inspectionStyles.headerContext}>
            <StateBranchControls
              branch={branch}
              branchOptions={branchOptions}
              headCommitHash={headCommitHash}
              sourceCommitHash={sourceCommitHash}
              onBranchChange={onBranchChange}
              onCreateBranch={canProposeChanges ? onCreateBranch : undefined}
              showCreate={false}
            />
            {headCommit ? (
              <span className={inspectionStyles.revisionContext}>
                <Link
                  href={commitHref}
                  aria-label={`View commit ${headCommit.hash}`}
                  title={headCommit.hash}
                >
                  <GitCommit aria-hidden="true" />
                  {historical && headCommit.address_number ? (
                    <span>#{headCommit.address_number}</span>
                  ) : null}
                  <code>{shortHash(headCommit.hash)}</code>
                </Link>
                <span>{editing ? 'Editing' : `${versionStatus} · Read-only`}</span>
              </span>
            ) : null}
            {historical && (
              <button type="button" onClick={onViewLatest} className={inspectionStyles.latest}>
                {headCommitHash === sourceCommitHash ? 'Return to branch' : 'View latest'}
              </button>
            )}
            {historical && returnHref && (
              <Link href={returnHref} className={inspectionStyles.returnLink} prefetch={false}>
                <ArrowLeft size={14} aria-hidden="true" /> {stateReturnLabel(returnHref)}
              </Link>
            )}
          </div>
          <div className={`${overviewStyles.actions} ${inspectionStyles.versionActions}`}>
            {headCommit?.project_id === projectId && repositoryNamespace ? (
              <PublishContentButton
                projectId={projectId}
                namespace={repositoryNamespace}
                commitDigest={headCommit.hash}
              />
            ) : null}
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
                projectId={projectId}
                commitDigest={headCommit.hash}
              />
            ) : null}
          </div>
        </div>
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
