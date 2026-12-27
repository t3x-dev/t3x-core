import { Archive, History, PanelTop } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { type RefObject, useLayoutEffect, useRef } from 'react';
import { PinnedShareCard } from '@/components/workspaces/WorkspaceShareCard';
import { shortHash } from '@/domain/format/formatters';
import { stateVersionHref } from '@/domain/project/objectLocation';
import {
  getCanonicalRepositoryPath,
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  workspaceLocation,
} from '@/domain/project/repoPath';
import { type StateEntry, stateWorkspaceHref } from '@/domain/project/workspaceEntry';
import { schemaDraftReturn } from '@/domain/schemas/schemaReading';
import type { Tool } from '../shell';
import type { WorkspaceShellHandle } from '../WorkspaceShell';
import type { BranchControls } from './BranchCard';
import type { LiveTools } from './liveTools';
import styles from './RichMessage.module.css';

export type EntryControls = BranchControls & { entry?: StateEntry | 'invalid' };

export function shareTool(projectId: string, branch: string, hash: string): Tool {
  return {
    id: 'share:' + encodeURIComponent(JSON.stringify([projectId, branch, hash])),
    label: 'Share card',
    tabLabel: 'Share card · ' + shortHash(hash),
    tone: 'blue',
    icon: PanelTop,
    pinnedRead: true,
    entries: [{ section: 'more', keywords: 'download html png export ' + hash }],
    render: () => (
      <PinnedShareCard
        projectId={projectId}
        branch={branch}
        digest={hash}
        source="Committed"
        cardLabels
        hidden={false}
      />
    ),
  };
}

export function restoreShare(projectId: string, branch: string, address: string) {
  if (!address.startsWith('share:')) return;
  try {
    const parts: unknown = JSON.parse(decodeURIComponent(address.slice(6)));
    if (!Array.isArray(parts) || typeof parts[2] !== 'string' || !parts[2]) return;
    const target = shareTool(projectId, branch, parts[2]);
    if (target.id === address) return target;
  } catch {
    // A stale address cannot be redirected to the current branch head.
  }
}

export function useRepositoryTools(
  ref: RefObject<WorkspaceShellHandle | null>,
  { entry, projectId, branch }: EntryControls,
  draft?: {
    catalog: LiveTools;
    base?: string | null;
    workspaceId: string;
    revision: number;
    schemaHash?: string | null;
  },
  openingChanges?: Tool
) {
  const repository = getCanonicalRepositoryPath(usePathname());
  const base = repository ?? getProjectIdRepoPath(projectId);
  const params = useSearchParams();
  const review = params.get('tool') === 'review' && params.getAll('tool').length === 1;
  const inspect = params.get('tool') === 'schema-field';
  const schema = inspect
    ? schemaDraftReturn(base, branch, params.get('returnTo'), draft)
    : undefined;
  const inspection =
    inspect && schema?.matches
      ? draft?.catalog.fromState(params.get('field') ?? '')?.tool
      : undefined;
  const source = entry && entry !== 'invalid' ? entry : undefined;
  const digest = source?.intent === 'share' ? source.commit : draft?.base;
  const share = digest ? shareTool(projectId, branch, digest) : undefined;
  const field =
    source?.intent === 'propose' && source.field
      ? draft?.catalog.fromState(source.field)
      : undefined;
  const via = params.get('resume');
  const resume = params.getAll('resume').length === 1 && (via === 'history' || via === 'schema');
  const target =
    source?.intent === 'share'
      ? share
      : source?.intent === 'propose'
        ? (field?.tool ?? draft?.catalog.browse)
        : review
          ? (draft?.catalog.changes ?? openingChanges)
          : inspection;
  const address = JSON.stringify([
    projectId,
    branch,
    entry,
    resume,
    review,
    schema?.href,
    inspect ? params.get('field') : null,
  ]);
  const opened = useRef<string>(undefined);
  // Consume a navigation once. A later revision must not take focus back or
  // substitute a new field for the version already being read.
  useLayoutEffect(() => {
    if (!source && !inspect && !review) {
      opened.current = undefined;
      return;
    }
    if (!target || !ref.current || opened.current === address) return;
    opened.current = address;
    ref.current.openEntry(target, resume ? field?.editor : undefined);
  }, [ref, source, target, address, inspect, review, resume, field?.editor]);
  const classic = new URLSearchParams();
  if (draft) classic.set('workspace', draft.workspaceId);
  const links = [
    {
      label: 'Version history',
      icon: History,
      keywords: 'commit history compare',
      href: getProjectIdHistoryPath(projectId, {
        repositoryPath: repository,
        branch,
        field: field ? source?.field : undefined,
        returnTo: stateWorkspaceHref(base, branch, source, 'history'),
      }),
    },
    {
      label: 'Classic workspace',
      icon: Archive,
      keywords: 'schema delivery sources yaml',
      href: workspaceLocation(base, branch, classic),
    },
  ];
  const status = inspect ? (
    <div className={styles.origin}>
      {schema && (
        <Link prefetch={false} href={schema.href}>
          Back to Schema
        </Link>
      )}
      {!inspection && (
        <span role="alert">
          {schema?.matches
            ? 'Field missing or ambiguous in this draft.'
            : 'Could not verify the original draft version.'}
        </span>
      )}
    </div>
  ) : entry === 'invalid' ? (
    <span role="alert">Invalid State link.</span>
  ) : source ? (
    <div className={styles.origin}>
      <Link
        prefetch={false}
        title={source.commit}
        href={stateVersionHref(
          repository,
          { project_id: projectId, branch, hash: source.commit },
          source.view,
          source.field
        )}
      >
        Back to State · {shortHash(source.commit)}
      </Link>
      {source.intent === 'propose' && draft && (
        <span>
          Private draft on {branch} ·{' '}
          {draft.base
            ? 'Base ' + shortHash(draft.base)
            : draft.base === null
              ? 'Empty base'
              : 'Base unavailable'}
          {draft.base && draft.base !== source.commit && ' · Different from linked State'}
        </span>
      )}
      {draft && source.intent === 'propose' && source.field && !field && (
        <span role="alert">Field missing or ambiguous in this draft.</span>
      )}
    </div>
  ) : null;
  return { status, links, share };
}
