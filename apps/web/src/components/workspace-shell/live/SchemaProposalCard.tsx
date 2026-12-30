import type { WorkspaceChatBlock } from '@t3x-dev/api-client';
import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { ChangeCard } from '@/components/changes/ChangeCard';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { changeHeadline } from '@/domain/changes/changePresentation';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  repositoryBranch,
} from '@/domain/project/repoPath';
import { isUndecided, schemaProposals } from '@/domain/schemas/schemaProposals';
import { schemaLink } from '@/domain/schemas/schemaReading';
import { useProposedSchema } from '@/hooks/schemas/useProposedSchema';
import styles from './RichMessage.module.css';

const preview = 3;

/** Schema changes proposed in chat. The Schema page is the one place where they are decided. */
export function SchemaProposalCard({
  projectId,
  workspaceId,
  block,
}: {
  projectId: string;
  workspaceId: string;
  block: Extract<WorkspaceChatBlock, { kind: 'schema' }>;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const { data, isLoading, error, refetch } = useProposedSchema(projectId, workspaceId);
  const all = schemaProposals(data);
  // The draft keeps one proposal at a time. A later one takes the place of this one.
  const rows = all.some(({ card }) => card.settingsId === block.settingsId) ? all : [];
  const open = rows.filter(isUndecided).length;
  const applied = rows.filter(({ state }) => state === 'applied').length;
  const href = schemaLink(
    getCanonicalRepositoryPath(pathname) ?? getProjectIdRepoPath(projectId),
    repositoryBranch(pathname, params) ?? 'main',
    new URLSearchParams({ schemaMode: 'edit', workspace: workspaceId })
  );
  const hidden = rows.length - preview;
  return (
    <ChangeCard
      label="Schema proposal"
      stage={open ? 'proposed' : applied ? 'draft' : 'earlier'}
      stageLabel={
        rows.length
          ? open
            ? 'Schema · Proposed'
            : applied
              ? `Schema · ${applied} of ${rows.length} applied to draft`
              : 'Schema · Declined'
          : isLoading
            ? 'Schema · Checking'
            : 'Schema · Earlier proposal'
      }
      title={rows.length ? changeHeadline(rows) : 'Schema changes'}
      notice={
        error && (
          <p role="alert">
            Could not read this proposal.{' '}
            <button type="button" className={styles.link} onClick={refetch}>
              Try again
            </button>
          </p>
        )
      }
      proof={open ? 'Nothing is applied yet.' : undefined}
      action={
        <Link prefetch={false} className={open ? styles.primary : styles.link} href={href}>
          {open ? 'Review in Schema' : 'Open Schema'}
          <ArrowUpRight aria-hidden="true" size={14} />
        </Link>
      }
    >
      {!!rows.length && (
        <ChangeRows label="Proposed schema changes" columns={false}>
          {rows.slice(0, preview).map(({ card, path, kind, crumbs, before, after }) => (
            <ChangeRow
              key={card.settingsId}
              title={path}
              kind={kind}
              crumbs={crumbs}
              before={before}
              after={after}
            />
          ))}
        </ChangeRows>
      )}
      {hidden > 0 && (
        <p className={styles.description}>
          and {hidden} more {hidden === 1 ? 'change' : 'changes'}
        </p>
      )}
    </ChangeCard>
  );
}
