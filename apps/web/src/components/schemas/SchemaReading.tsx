'use client';

import { ArrowLeft, Blocks, Braces, GitBranch, Pencil } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import { useRepositoryViewData } from '@/components/project/RepositoryRouteContext';
import { shortHash } from '@/domain/format/formatters';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  repositoryBranch,
} from '@/domain/project/repoPath';
import { compareCandidate, type SchemaComparisonData } from '@/domain/schemas/schemaComparison';
import { schemaBrowseHref } from '@/domain/schemas/schemaNavigation';
import {
  bindingFields,
  schemaLink,
  schemaName,
  schemaReadingReturn,
  schemaVersion,
} from '@/domain/schemas/schemaReading';
import { type SchemaSection, setSchemaSection } from '@/domain/schemas/schemaSections';
import { authoringSemanticContent } from '@/domain/workspaces/authoringReview';
import { resolveStudioWorkspaceId } from '@/domain/workspaces/studioTargets';
import { useCommittedSchema } from '@/hooks/commits/useCommittedSchema';
import { useRepositoryObjectAddress } from '@/hooks/projects/useRepositoryObjectAddress';
import { useBranchSchema } from '@/hooks/schemas/useBranchSchema';
import { useSchemaContent } from '@/hooks/schemas/useSchemaContent';
import { useSchemaSectionPreference } from '@/hooks/schemas/useSchemaSectionPreference';
import s from './SchemaReading.module.css';
import { SchemaSections } from './SchemaSections';
import { SchemaStart } from './SchemaStart';
import { SchemaStructure } from './SchemaStructure';
import { useSchemaPublication } from './useSchemaPublication';

export function SchemaReading({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const params = useSearchParams();
  const preference = useSchemaSectionPreference(projectId, params);
  const section = preference.requested ?? preference.value;
  const [ruleField, setRuleField] = useState<string | undefined>(
    params.get('ruleField') ?? undefined
  );
  const inspectField = useRef<((path: string) => void) | null>(null);
  function selectSection(nextSection: SchemaSection, path?: string) {
    const next = new URLSearchParams(params);
    setSchemaSection(next, nextSection);
    if (path) next.set('definitionField', path);
    window.history.replaceState(null, '', pathname + (next.size ? '?' + next : ''));
  }
  const rememberStudio = useRef<(() => void) | null>(null);
  const pathname = usePathname();
  const base = getCanonicalRepositoryPath(pathname) ?? getProjectIdRepoPath(projectId);
  const branch = repositoryBranch(pathname, params) ?? 'main';
  const { branches, workspaces } = useRepositoryViewData(projectId, branch);
  const requested = params.get('workspace');
  const fromDraft = params.has('schemaRevision');
  const pinned = params.get('schemaCommit');
  const field = params.get('schemaField');
  const back = schemaReadingReturn(
    base,
    branch,
    params.get('returnTo'),
    fromDraft && pinned === null ? field : null
  );
  const id = resolveStudioWorkspaceId(workspaces.workspaces, requested ?? '', branch);
  const workspace = workspaces.workspaces.find(
    (w) =>
      w.projectId === projectId &&
      w.id === id &&
      w.targetBranch === branch &&
      w.status !== 'committed'
  );
  const head = branches.branchHeads[branch];
  const number = pinned && /^[1-9][0-9]{0,17}$/.test(pinned) ? pinned : undefined;
  const address = useRepositoryObjectAddress(projectId, 'commit', number);
  const wrongAddress = number && (!address.data?.id || address.data.number !== number);
  const digest = fromDraft
    ? null
    : number
      ? wrongAddress
        ? null
        : address.data!.id
      : (pinned ?? head ?? null);
  const committed = useCommittedSchema(projectId, digest);
  const empty = !fromDraft && pinned === null && head === null && !branches.error;
  const stale =
    fromDraft && workspace && String(workspace.revision) !== params.get('schemaRevision');
  const status = useBranchSchema(
    workspace,
    !stale &&
      !workspaces.error &&
      !workspaces.loading &&
      (fromDraft || empty || section === 'Changes' || section === 'Versions')
  );
  const { draft, effective, candidate, resultHash } = status;
  const waiting = fromDraft
    ? workspaces.loading || draft.loading
    : (!pinned && branches.loading && head === undefined) || address.isLoading || committed.loading;
  const canRetry = fromDraft
    ? workspaces.error || draft.error
    : address.error || (pinned === null && branches.error) || committed.error;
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
    : (wrongAddress
        ? 'The selected commit could not be verified in this repository.'
        : undefined) ||
      (pinned === null && branches.error) ||
      (pinned !== null && !pinned ? 'Missing commit address.' : undefined) ||
      (!digest && head === undefined ? 'This branch is unavailable.' : committed.error);
  const binding = waiting || issue || empty ? null : fromDraft ? effective : committed.snapshot;
  const bound = binding?.status === 'bound' ? binding : null;
  const content = useSchemaContent(projectId, bound ? digest : null);
  const fields = useMemo(() => (bound?.definition ? bindingFields(bound) : undefined), [bound]);
  const row = field ? fields?.resolve(field) : undefined;
  const selected =
    params.get('definitionField') ??
    (field
      ? row?.semanticPath
      : (fields?.rows.find((r) => r.kind === 'slot') ?? fields?.rows[0])?.semanticPath);
  const snapshot = fromDraft
    ? authoringSemanticContent(draft.view?.current)
    : content.data?.content;
  const edit = new URLSearchParams({ schemaMode: 'edit' });
  setSchemaSection(edit, section);
  if (workspace) edit.set('workspace', workspace.id);
  if (field) edit.set('schemaField', field);
  if (digest) edit.set('readCommit', content.data?.address_number ?? digest);
  if (fromDraft && bound?.schemaHash && workspace) {
    edit.set('readRevision', String(workspace.revision));
    edit.set('readHash', bound.schemaHash);
  }
  if (section === 'Rules' && ruleField) edit.set('ruleField', ruleField);
  if (selected) edit.set('definitionField', selected);
  if (back) edit.set('returnTo', back.href);
  const modules = new URLSearchParams(edit);
  modules.set('schemaTools', 'modules');
  const allowEdit =
    canEdit &&
    !issue &&
    !waiting &&
    !workspaces.error &&
    !workspaces.loading &&
    (!pinned || digest === head);
  const comparison: SchemaComparisonData = {
    projectId,
    workspace,
    authoring: draft.view,
    preview: candidate?.draftPreview?.saved,
    expectedCandidate: candidate ?? undefined,
    label: candidate ? 'Candidate r' + candidate.revision : undefined,
    error:
      workspaces.error ||
      status.error ||
      (empty && effective?.status === 'unknown'
        ? 'The draft Schema could not be verified.'
        : undefined),
    pending: workspaces.loading || status.loading,
    hasCandidate: status.hasCandidate,
    candidateNotAdopted: status.notAdopted,
  };
  const publication = useSchemaPublication({
    projectId,
    workspaceId: workspace?.id,
    preview: comparison.preview,
    candidateIds: candidate?.draftPreview?.candidateIds ?? [],
    reason:
      !allowEdit || !candidate || comparison.pending
        ? 'Open the latest checked Workspace candidate to publish.'
        : compareCandidate(comparison).issue,
  });
  const resume = new URLSearchParams(edit);
  setSchemaSection(resume, 'Structure');
  const source = new URLSearchParams(params);
  setSchemaSection(source, section);
  const library = schemaBrowseHref(projectId, workspace?.id, branch, source);
  const firstSetup =
    empty && !candidate && !workspace?.schemaBindings?.length && !effective?.schemaHash;
  const showSources =
    !empty ||
    (allowEdit &&
      !comparison.error &&
      !comparison.pending &&
      !(firstSetup && section === 'Structure'));
  const retryDraft = () => {
    void workspaces.refresh();
    void draft.refresh();
    void status.edit.refresh();
  };
  return (
    <div data-page-scroll className={s.scroll}>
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
                  Commit {number && '#' + number + ' '}
                  <code>{shortHash(digest)}</code>
                </strong>
              ) : null}
              <span>{empty ? 'No commits yet' : 'Read-only'}</span>
              {empty && !canEdit && <span>Read-only</span>}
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
            {showSources && (
              <Link prefetch={false} href={library}>
                Schema library
              </Link>
            )}
            {showSources && allowEdit && workspace && (
              <Link
                prefetch={false}
                href={schemaLink(base, branch, modules)}
                onClick={() => rememberStudio.current?.()}
              >
                <Blocks size={14} aria-hidden="true" /> Compose with modules
              </Link>
            )}
            {allowEdit && !empty && (
              <Link
                className={s.primary}
                prefetch={false}
                href={schemaLink(base, branch, edit)}
                onClick={() => rememberStudio.current?.()}
              >
                <Pencil size={14} aria-hidden="true" />
                Edit in Studio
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
                    } else if (wrongAddress) address.refetch();
                    else if (pinned === null && !digest) {
                      void branches.refresh();
                    } else committed.retry();
                  }}
                >
                  Retry
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {bound && (
              <section className={s.identity} aria-label="Schema version">
                <h2>{schemaName(bound)}</h2>
                <span>{schemaVersion(bound)}</span>
                {bound.schemaHash && (
                  <code title={bound.schemaHash}>Schema ID · {shortHash(bound.schemaHash)}</code>
                )}
                {fromDraft && (
                  <span className={s.applied}>
                    In use by Workspace
                    {candidate && resultHash && bound.schemaHash && resultHash !== bound.schemaHash
                      ? ' · Candidate r' + candidate.revision + ' saved, not applied'
                      : ''}
                  </span>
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
            )}
            <SchemaSections
              active={section}
              emptyBranch={empty}
              onRetryDraft={retryDraft}
              onSelect={(value, origin) => {
                if (origin === 'tab') preference.select(value);
                setRuleField(undefined);
                selectSection(value);
              }}
              ruleField={ruleField}
              onRuleField={setRuleField}
              onInspectField={(path) => {
                inspectField.current?.(path);
                setRuleField(undefined);
                selectSection('Structure', path);
              }}
              initialImpact={fromDraft && params.get('schemaCompare') === 'impact'}
              comparison={comparison}
              publication={allowEdit && candidate && workspace ? publication.action : undefined}
              definition={bound?.definition ?? undefined}
              continueHref={
                allowEdit && candidate && workspace ? schemaLink(base, branch, resume) : undefined
              }
              onContinue={allowEdit && candidate ? () => rememberStudio.current?.() : undefined}
              adopted={
                effective?.status === 'bound'
                  ? effective.schemaHash
                  : effective?.status === 'unbound'
                    ? null
                    : undefined
              }
            >
              {empty ? (
                <div className={s.start}>
                  {comparison.pending ? (
                    <output>Checking the Workspace…</output>
                  ) : comparison.error ? (
                    <div role="alert">
                      <strong>Couldn’t load the definition</strong>
                      <span>{comparison.error}</span>
                      <button type="button" onClick={retryDraft}>
                        Retry
                      </button>
                    </div>
                  ) : (
                    <SchemaStart
                      section={section}
                      select={selectSection}
                      base={base}
                      branch={branch}
                      workspace={workspace}
                      status={status}
                      studio={allowEdit ? schemaLink(base, branch, resume) : undefined}
                      library={library}
                      modules={schemaLink(base, branch, modules)}
                    />
                  )}
                </div>
              ) : !bound?.definition || !fields ? (
                <div className={s.feedback}>
                  <h2>
                    {binding?.status === 'unbound' ? 'No Schema bound' : 'Definition unavailable'}
                  </h2>
                  <p>
                    {binding?.status === 'unbound'
                      ? 'This version has no Schema binding.'
                      : 'This version has no verifiable definition. Its stored values remain available in State.'}
                  </p>
                </div>
              ) : (
                <SchemaStructure
                  fields={fields}
                  shown={section === 'Structure'}
                  rememberStudio={rememberStudio}
                  inspectField={inspectField}
                  onShowRules={(path) => {
                    setRuleField(path);
                    selectSection('Rules', path);
                  }}
                  key={JSON.stringify([
                    projectId,
                    digest,
                    fromDraft ? workspace?.id : null,
                    fromDraft ? workspace?.revision : null,
                    bound.schemaHash,
                    field,
                  ])}
                  binding={bound}
                  content={snapshot}
                  pending={!fromDraft && content.isLoading}
                  commit={fromDraft ? null : content.data}
                  retry={content.error ? content.refetch : undefined}
                  branch={branch}
                  base={base}
                  field={field}
                  mapped={row?.semanticPath}
                  selected={selected}
                  draft={fromDraft}
                />
              )}
            </SchemaSections>
          </>
        )}
      </div>
      {publication.dialog}
    </div>
  );
}
