'use client';

import { FolderUp, GitCommitHorizontal, LockKeyhole, MessageSquareText } from 'lucide-react';
import { SchemaMark } from '@/components/icons/SchemaMark';
import { hasAuthoring } from '@/domain/workspaces/selectors';
import { useBranchSchema } from '@/hooks/schemas/useBranchSchema';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { NewFilesMenu, type OnFiles } from './AddFiles';
import { StartChoice, StartRow } from './RepositoryStart';
import styles from './StateOverviewView.module.css';

export function StateFirstChange({
  canEdit,
  workspace,
  workspaceHref,
  schemaHref,
  onFiles,
}: {
  canEdit: boolean;
  workspace?: WorkspaceCandidate;
  workspaceHref?: string;
  schemaHref?: string;
  onFiles?: OnFiles;
}) {
  const { effective, candidateDetail, loading, error } = useBranchSchema(
    canEdit ? workspace : undefined,
    true
  );
  const inUse = effective?.status === 'bound';
  const prepared = hasAuthoring(workspace);
  const unavailable = error || effective?.status === 'unknown';
  const definition =
    loading || unavailable
      ? {
          title: 'Fields and rules',
          detail: loading ? 'Checking…' : 'Status unavailable',
          help: 'Open Schema to check the definition on this branch.',
        }
      : candidateDetail
        ? {
            title: 'Continue editing',
            detail: candidateDetail,
            help: 'Your schema changes are saved. Open them to continue.',
          }
        : inUse
          ? {
              title: 'View draft Schema',
              detail: 'In use',
              help: 'Inspect the definition in your private draft.',
            }
          : {
              title: 'Define fields and rules',
              detail: undefined,
              help: 'Create a Schema or choose a published version.',
            };
  return (
    <>
      <h2 className={styles.firstHeading}>
        <GitCommitHorizontal size={16} aria-hidden="true" /> No commits yet
      </h2>
      {!canEdit ? (
        <StartRow
          icon={LockKeyhole}
          title="Edit access required"
          detail="Contact a repository admin."
        />
      ) : (
        <>
          {workspaceHref && (
            <StartChoice
              icon={MessageSquareText}
              title={prepared ? 'Continue your draft' : 'Add content'}
              href={workspaceHref}
              action="Open Workspace"
              primary
            >
              {prepared
                ? 'Your edits stay private until you review and commit them.'
                : 'Describe your data or attach a file in chat. You can add a Schema later.'}
            </StartChoice>
          )}
          {onFiles && (
            <StartChoice
              icon={FolderUp}
              title="Bring your files"
              control={<NewFilesMenu onFiles={onFiles} />}
            >
              Drop YAML or JSON files, or a whole folder, anywhere on this page. Folders and names
              stay as they are, and a README.md at the top becomes the README of the project.
            </StartChoice>
          )}
          {schemaHref && (
            <StartChoice
              icon={SchemaMark}
              title={definition.title}
              detail={definition.detail}
              href={schemaHref}
              action="Open Schema"
            >
              {definition.help}
            </StartChoice>
          )}
        </>
      )}
    </>
  );
}
