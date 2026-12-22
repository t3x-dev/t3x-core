'use client';

import { ArrowLeft, ArrowRight, Braces, GitBranch, Pencil } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useRepositoryViewData } from '@/components/project/RepositoryRouteContext';
import { shortHash } from '@/domain/format/formatters';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  repositoryBranch,
} from '@/domain/project/repoPath';
import { schemaBrowseHref } from '@/domain/schemas/schemaNavigation';
import {
  fieldAtBinding,
  schemaLink,
  schemaName,
  schemaReadingReturn,
  schemaVersion,
} from '@/domain/schemas/schemaReading';
import { resolveStudioWorkspaceId } from '@/domain/workspaces/studioTargets';
import { useCommittedSchema } from '@/hooks/commits/useCommittedSchema';
import { useSchemaDraftStatus } from '@/hooks/schemas/useSchemaDraftStatus';
import { SchemaDefinitionReader } from './SchemaDefinitionReader';
import s from './SchemaReading.module.css';

export function SchemaReading({ projectId }: { projectId: string }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const base = getCanonicalRepositoryPath(pathname) ?? getProjectIdRepoPath(projectId);
  const branch = repositoryBranch(pathname, params) ?? 'main';
  const { branches, workspaces } = useRepositoryViewData(projectId, branch);
  const requested = params.get('workspace');
  const fromDraft = params.has('schemaRevision');
  const pinned = params.get('schemaCommit');
  const field = params.get('schemaField');
  const back = schemaReadingReturn(base, branch, params.get('returnTo'));
  const id = resolveStudioWorkspaceId(workspaces.workspaces, requested ?? '', branch);
  const workspace = workspaces.workspaces.find(
    (w) =>
      w.projectId === projectId &&
      w.id === id &&
      w.targetBranch === branch &&
      w.status !== 'committed'
  );
  const head = branches.branchHeads[branch];
  const digest = fromDraft ? null : (pinned ?? head ?? null);
  const committed = useCommittedSchema(projectId, digest);
  const draft = useSchemaDraftStatus(
    projectId,
    workspace?.id ?? '',
    workspace?.revision,
    Boolean(workspace?.authoringLedger)
  );
  const effective = draft.view?.basis.refName === branch ? draft.view.currentSchema : undefined;
  const waiting = fromDraft
    ? workspaces.loading || draft.loading
    : (!pinned && branches.loading && head === undefined) || committed.loading;
  const stale =
    fromDraft && workspace && String(workspace.revision) !== params.get('schemaRevision');
  const canRetry = fromDraft
    ? workspaces.error || draft.error
    : (pinned === null && branches.error) || committed.error;
  const issue = fromDraft
    ? workspaces.error ||
      (!requested || !workspace || pinned !== null
        ? 'This Workspace could not be verified on this branch.'
        : stale
          ? 'Reopen Schema from the current draft to check its definition.'
          : draft.error ||
            (!effective ||
            effective.status !== 'bound' ||
            effective.schemaHash !== params.get('schemaHash')
              ? 'The original draft binding could not be verified.'
              : undefined))
    : (pinned === null && branches.error) ||
      (pinned !== null && !pinned ? 'Missing commit address.' : undefined) ||
      (!digest && head === undefined ? 'This branch is unavailable.' : committed.error);
  const binding = waiting || issue ? null : fromDraft ? effective : committed.snapshot;
  const bound = binding?.status === 'bound' ? binding : null;
  const row = field && bound ? fieldAtBinding(bound, field) : undefined;
  const edit = new URLSearchParams({ schemaMode: 'edit' });
  if (workspace) edit.set('workspace', workspace.id);
  if (row) edit.set('definitionField', row.semanticPath);
  if (back) edit.set('returnTo', back.href);
  const allowEdit =
    !issue && !waiting && !workspaces.error && !workspaces.loading && (!pinned || pinned === head);
  const empty = !fromDraft && pinned === null && !head;
  return (
    <div className={s.scroll}>
      <div className={s.page}>
        <header className={s.header}>
          <div>
            <h1>
              <Braces size={20} aria-hidden="true" />
              Schema
            </h1>
            <div className={s.context}>
              <span>
                <GitBranch aria-hidden="true" size={14} />
                {branch}
              </span>
              {fromDraft ? (
                <strong>Workspace draft · revision {params.get('schemaRevision')}</strong>
              ) : digest ? (
                <strong title={digest}>
                  Commit <code>{shortHash(digest)}</code>
                </strong>
              ) : null}
              <span>Read-only</span>
            </div>
          </div>
          <div className={s.actions}>
            {back && !(issue && !waiting) && (
              <Link prefetch={false} href={back.href}>
                <ArrowLeft size={14} aria-hidden="true" />
                {back.label}
                {digest && pinned ? ' at ' + shortHash(digest) : ''}
              </Link>
            )}
            <Link prefetch={false} href={schemaBrowseHref(projectId, workspace?.id, branch)}>
              {empty ? 'Import schema' : 'Schema library'}
            </Link>
            {allowEdit && (
              <Link className={s.primary} prefetch={false} href={schemaLink(base, branch, edit)}>
                <Pencil size={14} aria-hidden="true" />
                {empty ? 'Set up Schema' : 'Edit in Studio'}
              </Link>
            )}
          </div>
        </header>
        {waiting ? (
          <output className={s.feedback}>Checking the exact definition…</output>
        ) : issue ? (
          <div className={s.feedback} role="alert">
            <h2>{stale ? 'The draft has changed' : 'Cannot verify the binding'}</h2>
            <p>{issue}</p>
            <div className={s.actions}>
              {back && (
                <Link href={back.href} prefetch={false}>
                  <ArrowLeft size={14} aria-hidden="true" />
                  {back.label}
                </Link>
              )}
              {canRetry && (
                <button
                  type="button"
                  onClick={() => {
                    if (fromDraft) {
                      void workspaces.refresh();
                      void draft.refresh();
                    } else if (pinned === null && !digest) {
                      void branches.refresh();
                    } else committed.retry();
                  }}
                >
                  Retry
                </button>
              )}
            </div>
          </div>
        ) : !bound?.definition ? (
          <div className={s.feedback}>
            <h2>
              {empty
                ? 'No committed State yet'
                : binding?.status === 'unbound'
                  ? 'No Schema bound'
                  : 'Definition unavailable'}
            </h2>
            <p>
              {empty
                ? 'Choose a Schema or start a definition in Studio.'
                : binding?.status === 'unbound'
                  ? 'This version has no Schema binding.'
                  : 'This version has no verifiable definition. Its stored values remain available in State.'}
            </p>
          </div>
        ) : (
          <>
            <section className={s.identity} aria-label="Schema version">
              <h2>{schemaName(bound)}</h2>
              <span>{schemaVersion(bound)}</span>
              {bound.schemaHash && (
                <code title={bound.schemaHash}>Schema ID · {shortHash(bound.schemaHash)}</code>
              )}
              {!fromDraft && workspace && (
                <span className={s.applied}>
                  Workspace ·{' '}
                  {draft.loading
                    ? 'Checking…'
                    : effective?.status === 'bound'
                      ? effective.schemaHash === bound.schemaHash
                        ? 'Same definition'
                        : 'Uses ' + shortHash(effective.schemaHash!)
                      : effective?.status === 'unbound'
                        ? 'Unbound'
                        : 'Binding unavailable'}
                </span>
              )}
            </section>
            {field && (
              <section className={s.focus} aria-label="Field definition">
                <code>{field}</code>
                {row ? (
                  <>
                    <ArrowRight size={14} aria-label="maps to" />
                    <strong>{row.semanticPath}</strong>
                    <span>
                      {typeof row.definition.type === 'string' ? row.definition.type : 'Node'} ·{' '}
                      {row.required ? 'Required' : 'Optional'}
                    </span>
                    {typeof row.definition.description === 'string' && (
                      <p>{row.definition.description}</p>
                    )}
                  </>
                ) : (
                  <p>No matching field in this definition.</p>
                )}
              </section>
            )}
            <SchemaDefinitionReader
              key={JSON.stringify([bound.schemaHash, field])}
              focus={row}
              definition={bound.definition}
              version={schemaVersion(bound)}
            />
          </>
        )}
      </div>
    </div>
  );
}
