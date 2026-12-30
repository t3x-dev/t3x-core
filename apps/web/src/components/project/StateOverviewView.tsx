'use client';

import {
  initialRepositoryReadme,
  type RepositoryProfile,
  type RepositoryProfilePatch,
} from '@t3x-dev/api-client';
import {
  ArrowRight,
  BookOpen,
  GitCommitHorizontal,
  Globe2,
  Info,
  List,
  LockKeyhole,
  Pencil,
  Plus,
} from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { PageNumbers } from '@/components/page/PageLayout';
import { StateAuthorReadme } from '@/components/project/StateAuthorReadme';
import { Button } from '@/components/ui/button';
import {
  commitByline,
  commitTitle,
  perDay,
  relativeTime,
  shortHash,
} from '@/domain/format/formatters';
import { countFields } from '@/domain/format/valueText';
import { commitActorIds } from '@/domain/history/historySearch';
import { historyCommitHref } from '@/domain/project/objectLocation';
import { buildStoredStateRows } from '@/domain/project/stateFieldTable';
import { semanticContentToPlain } from '@/domain/project/stateViewModel';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import { COMMITS_READ, useStateActivity } from '@/hooks/commits/useStateActivity';
import { useStateOverview } from '@/hooks/commits/useStateOverview';
import type { ApiCommit, Project } from '@/types/api';
import type { WorkspaceCandidate } from '@/types/workspaces';
import type { OnFiles } from './AddFiles';
import { RepositoryDescriptionEditor } from './RepositoryDescriptionEditor';
import { RepositoryTag } from './RepositoryIdentity';
import { RepositoryProfileEditor } from './RepositoryProfileEditor';
import { StateFirstChange } from './StateFirstChange';
import styles from './StateOverviewView.module.css';
import { StatePageFooter } from './StatePageFrame';
import { StateReadmeEditor } from './StateReadmeEditor';
import { StateStructureSummary } from './StateStructureSummary';

const EMPTY_PROFILE: RepositoryProfile = { readme: '', tags: [] };
function displayName(key: string) {
  return key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (letter) => letter.toUpperCase());
}

export function StateOverviewView({
  projectId,
  commitDigest,
  commit,
  projectName,
  projectDescription,
  projectOwner = 't3x-dev',
  repositoryNamespace,
  projectVisibility = 'private',
  schemaName,
  schemaHref,
  startedFrom,
  changedBy,
  branchCount,
  onViewStructure,
  runsHref,
  validationLabel,
  validationPassed,
  refName,
  reader,
  navigation,
  headerOnly = false,
  hideHeader = false,
  embedded = false,
  historyHref,
  workspaceHref,
  branchWorkspace,
  onFiles,
  onEditFile,
  introductionSource = 'repository',
  repositoryProfile = EMPTY_PROFILE,
  canEditRepository = false,
  onSaveRepositoryProfile,
  onSaveDescription,
  stateLoading = false,
  stateError,
  onRetryState,
  visitor,
  lead,
}: {
  /** For people without access, who read main from what the owner shares. */
  visitor?: {
    times: string[];
    moreTimes: boolean;
    empty: string;
    works: ReactNode;
    fields: ReactNode;
    contents: ReactNode;
    count?: number;
  };
  /** What concerns the person reading, above everything else. */
  lead?: ReactNode;
  introductionSource?: 'repository' | 'version';
  repositoryProfile?: RepositoryProfile;
  canEditRepository?: boolean;
  onSaveRepositoryProfile?: (patch: RepositoryProfilePatch) => Promise<void>;
  onSaveDescription?: (description: string) => Promise<void>;
  stateLoading?: boolean;
  stateError?: string | null;
  onRetryState?: () => void;
  navigation?: ReactNode;
  headerOnly?: boolean;
  hideHeader?: boolean;
  embedded?: boolean;
  historyHref?: string;
  historyReturnTo?: string;
  workspaceHref?: string;
  branchWorkspace?: WorkspaceCandidate;
  /** Brings a folder into this person's draft on the branch. */
  onFiles?: OnFiles;
  /** Opens one file in Structure, ready to type in. */
  onEditFile?: (path: string) => void;
  commits?: ApiCommit[];
  commit?: ApiCommit | null;
  projectId: string;
  /** `null` renders the repository before its first commit. */
  commitDigest: string | null;
  projectName: string;
  projectDescription?: string;
  projectOwner?: string;
  repositoryNamespace?: string;
  projectVisibility?: string;
  schemaName?: string;
  schemaHref?: string;
  /** What this project was copied from. */
  startedFrom?: Project['started_from'];
  /** The commit that last changed each path. */
  changedBy?: ReadonlyMap<string, ApiCommit>;
  branchCount?: number;
  onViewStructure?: (path?: string) => void;
  refName?: string;
  runsHref?: string;
  validationLabel?: string;
  validationPassed?: boolean;
  onAuthorRevision?: (digest: string) => void;
  reader?: (expanded: boolean, expand: () => void) => ReactNode;
}) {
  const currentCommit =
    commit?.hash === commitDigest && commit.project_id === projectId ? commit : null;
  const committedContent = currentCommit?.content;
  const hasCommittedContent = Boolean(committedContent || reader);
  const { data, error, loading, retry } = useStateOverview(
    projectId,
    introductionSource === 'repository' && (headerOnly || hasCommittedContent) ? null : commitDigest
  );
  const [contentsOpen, setContentsOpen] = useState(false);
  const [readmeHeadings, setReadmeHeadings] = useState<{ title: string; level: number }[]>([]);
  const contentsId = useId();
  const readmeRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const readmeHeaderRef = useRef<HTMLElement>(null);
  const [editing, setEditing] = useState(false);
  const actorName = useActorName(visitor ? [] : commitActorIds(currentCommit), projectId);
  useEffect(() => setEditing(false), [projectId, introductionSource]);
  useEffect(() => {
    setContentsOpen(false);
  }, [projectId, commitDigest]);

  const version = introductionSource === 'version';
  const introductionLoading = stateLoading || loading;
  const introductionError = stateError || error;
  const empty = !commitDigest;
  // Historical introductions belong to this revision; never borrow current repository metadata.
  const author =
    version && !introductionLoading && !introductionError ? data?.author?.document : undefined;
  const shownDescription = version ? author?.description?.trim() : projectDescription?.trim();
  const readme = version ? author?.readme : repositoryProfile.readme;
  useEffect(() => {
    if (contentsOpen)
      setReadmeHeadings(
        Array.from(readmeRef.current?.querySelectorAll('h1,h2,h3,h4,h5,h6') ?? [], (h) => ({
          title: h.textContent?.trim() || 'Untitled section',
          level: Number(h.tagName.slice(1)),
        }))
      );
  }, [contentsOpen, readme]);
  const hasReadme = Boolean(readme?.trim());
  const shownTags = version ? (author?.tags ?? []) : repositoryProfile.tags;
  const canEdit = !version && canEditRepository && onSaveRepositoryProfile;
  const canEditDescription = !version && canEditRepository && onSaveDescription;
  const showTags = shownTags.length > 0 || canEdit;
  const showAbout = shownDescription || canEditDescription || showTags;
  const semantic =
    committedContent ?? (data?.reading?.kind === 'semantic-content' ? data.reading.value : null);
  const structureRows = useMemo(
    () => (semantic && !visitor ? buildStoredStateRows(semantic) : null),
    [semantic, visitor]
  );
  const readActivity = useStateActivity(
    projectId,
    refName,
    Boolean(currentCommit) && !headerOnly && !visitor
  );
  const activity = visitor ? { times: visitor.times, sections: undefined } : readActivity;
  const commitHref =
    historyHref && currentCommit ? historyCommitHref(historyHref, currentCommit) : undefined;

  const commitCount = visitor
    ? `${visitor.times.length}${visitor.moreTimes ? '+' : ''}`
    : !activity.times
      ? '…'
      : activity.times.length < COMMITS_READ
        ? activity.times.length
        : `${COMMITS_READ}+`;

  const projectHeader = (
    <header className={styles.projectHeader} data-design-banner>
      <h1>{projectName}</h1>
      <span>{projectOwner}</span>
      <span className={styles.visibility}>
        {projectVisibility === 'public' ? (
          <Globe2 aria-hidden="true" />
        ) : (
          <LockKeyhole aria-hidden="true" />
        )}
        {displayName(projectVisibility)}
      </span>
    </header>
  );
  if (headerOnly) return <div className={styles.page}>{projectHeader}</div>;

  const failed = stateError || (!hasCommittedContent && (error || (!empty && !loading && !data)));
  const showFacts =
    !empty &&
    !stateLoading &&
    !failed &&
    (schemaName || startedFrom || validationLabel || (runsHref && currentCommit));
  const firstChange = !visitor && empty && !stateLoading && !failed && !version;
  const compactReadme =
    !hasReadme && !(editing && canEdit) && !(version && (introductionLoading || introductionError));
  const showSidebar =
    visitor?.contents || showAbout || showFacts || firstChange || (historyHref && !embedded);
  const retryContent = stateError ? onRetryState : error ? retry : undefined;
  return (
    <div
      ref={rootRef}
      className={`${styles.root} ${embedded ? styles.embedded : ''}`}
      data-testid="state-overview"
      data-public-reader={visitor ? true : undefined}
    >
      <div className={styles.page}>
        {!hideHeader ? projectHeader : null}
        {navigation !== undefined ? (
          navigation
        ) : firstChange ? null : (
          <div className={styles.toolbar}>
            <div className={styles.actions}>
              {workspaceHref && canEditRepository ? (
                <Link href={workspaceHref} className={styles.primary}>
                  Propose change
                </Link>
              ) : null}
            </div>
          </div>
        )}
        {lead}
        {currentCommit && semantic && !stateLoading && !failed ? (
          <div className={styles.numbers} data-public={visitor ? true : undefined}>
            <PageNumbers
              items={[
                {
                  label: 'Fields',
                  value: visitor?.count ?? countFields(semanticContentToPlain(semantic)),
                },
                ...(visitor ? [] : [{ label: 'Branches', value: branchCount ?? 1 }]),
                { label: 'Commits', value: commitCount },
                ...(visitor?.moreTimes
                  ? []
                  : [{ label: 'Commits a day', value: perDay(activity.times ?? []) }]),
              ]}
            />
          </div>
        ) : null}
        <div className={styles.informationLayout}>
          <div className={styles.mainColumn}>
            <section aria-label="Committed State" className={styles.stateContent}>
              {currentCommit && !stateLoading && !failed ? (
                <section
                  aria-label={version ? 'Viewed version' : 'Current version'}
                  className={styles.version}
                >
                  <GitCommitHorizontal aria-hidden="true" />
                  <dl>
                    <div className={styles.commitMessage}>
                      <dt className="sr-only">Message</dt>
                      <dd>
                        {commitHref ? (
                          <Link href={commitHref}>
                            {commitTitle(currentCommit.message, currentCommit.operation_count)}
                          </Link>
                        ) : (
                          commitTitle(currentCommit.message, currentCommit.operation_count)
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="sr-only">Who</dt>
                      <dd title={commitByline(currentCommit)}>
                        {commitByline(currentCommit, actorName)}
                      </dd>
                    </div>
                    <div>
                      <dt className="sr-only">Commit</dt>
                      <dd>
                        <code title={currentCommit.hash}>{shortHash(currentCommit.hash)}</code>
                      </dd>
                    </div>
                    {currentCommit.committed_at &&
                    Number.isFinite(Date.parse(currentCommit.committed_at)) ? (
                      <div>
                        <dt className="sr-only">When</dt>
                        <dd>
                          <time
                            dateTime={currentCommit.committed_at}
                            title={new Date(currentCommit.committed_at).toLocaleString()}
                          >
                            {relativeTime(currentCommit.committed_at)}
                          </time>
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </section>
              ) : null}
              {!visitor && <h2 className="sr-only">Structure</h2>}
              {stateLoading || (!hasCommittedContent && loading) ? (
                <output className={styles.feedback}>Loading committed State…</output>
              ) : failed ? (
                <div role="alert" className={styles.feedback}>
                  <h3>State unavailable</h3>
                  <p>{stateError || error || 'This revision could not be loaded.'}</p>
                  {retryContent ? (
                    <Button size="sm" variant="outline" onClick={retryContent}>
                      Retry State
                    </Button>
                  ) : null}
                </div>
              ) : empty && visitor ? (
                <p className={styles.directoryEmpty}>{visitor.empty}</p>
              ) : empty ? (
                <StateFirstChange
                  canEdit={canEditRepository && !version}
                  workspace={branchWorkspace}
                  schemaHref={schemaHref}
                  workspaceHref={workspaceHref}
                  onFiles={onFiles}
                />
              ) : visitor ? (
                visitor.fields
              ) : (
                <StateStructureSummary
                  rows={structureRows}
                  onInspect={onViewStructure}
                  onEdit={version ? undefined : onEditFile}
                  content={semantic}
                  changedBy={currentCommit ? changedBy : undefined}
                  projectId={projectId}
                  statuses={version ? undefined : activity.sections}
                />
              )}
            </section>
            {!(visitor && compactReadme) && (
              <section
                aria-label={version ? 'Version introduction' : 'Repository information'}
                className={compactReadme ? styles.compactReadme : styles.readmeContent}
                data-design-card
              >
                {compactReadme ? (
                  <header ref={readmeHeaderRef} tabIndex={-1} className={styles.readmeHeader}>
                    <h2>
                      <BookOpen aria-hidden="true" />
                      {version ? 'Version introduction' : 'README'}
                    </h2>
                    {canEdit ? (
                      <Button size="sm" variant="canvas-outline" onClick={() => setEditing(true)}>
                        <Plus aria-hidden="true" /> Add README
                      </Button>
                    ) : (
                      <span>
                        {version
                          ? 'No README published for this revision.'
                          : 'No README added yet.'}
                      </span>
                    )}
                  </header>
                ) : editing && canEdit ? (
                  <StateReadmeEditor
                    key={projectId}
                    initial={
                      hasReadme
                        ? repositoryProfile.readme
                        : initialRepositoryReadme(projectName, projectDescription)
                    }
                    onSave={canEdit}
                    onClose={() => {
                      setEditing(false);
                      requestAnimationFrame(() =>
                        readmeHeaderRef.current?.focus({ preventScroll: true })
                      );
                    }}
                  />
                ) : (
                  <>
                    <header ref={readmeHeaderRef} tabIndex={-1} className={styles.readmeHeader}>
                      <h2>
                        <BookOpen aria-hidden="true" />
                        {version ? 'Version introduction' : 'README'}
                      </h2>
                      <div className={styles.readmeActions}>
                        {onViewStructure && !empty && !stateLoading && !failed ? (
                          <button
                            type="button"
                            className={styles.sidebarLink}
                            onClick={() => onViewStructure()}
                          >
                            View in Structure <ArrowRight aria-hidden="true" />
                          </button>
                        ) : null}
                        {hasReadme ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-expanded={contentsOpen}
                            aria-controls={contentsOpen ? contentsId : undefined}
                            onClick={() => setContentsOpen(!contentsOpen)}
                          >
                            <List aria-hidden="true" /> Contents
                          </Button>
                        ) : null}
                        {canEdit && hasReadme ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setContentsOpen(false);
                              setEditing(true);
                            }}
                          >
                            <Pencil aria-hidden="true" /> Edit README
                          </Button>
                        ) : null}
                      </div>
                    </header>
                    {contentsOpen && hasReadme ? (
                      <nav id={contentsId} aria-label="README contents" className={styles.contents}>
                        {readmeHeadings.map((heading, index) => (
                          <button
                            key={`${index}:${heading.title}`}
                            style={{ paddingInlineStart: 8 + (heading.level - 1) * 12 }}
                            type="button"
                            onClick={() => {
                              const target =
                                readmeRef.current?.querySelectorAll<HTMLElement>(
                                  'h1,h2,h3,h4,h5,h6'
                                )[index];
                              if (target) {
                                target.tabIndex = -1;
                                target.focus({ preventScroll: true });
                                target.scrollIntoView({ block: 'start' });
                              }
                            }}
                          >
                            {heading.title}
                          </button>
                        ))}
                        {!readmeHeadings.length && <span>No README headings</span>}
                      </nav>
                    ) : null}
                    <div ref={readmeRef} className={styles.readmeBody}>
                      {version && (introductionLoading || introductionError) ? (
                        <>
                          <p>
                            {introductionLoading
                              ? 'Loading version introduction…'
                              : 'Version introduction unavailable.'}
                          </p>
                          {error && hasCommittedContent ? (
                            <Button size="sm" variant="outline" onClick={retry}>
                              Retry introduction
                            </Button>
                          ) : null}
                        </>
                      ) : version ? (
                        <StateAuthorReadme
                          author={author}
                          embedded
                          markdownClassName={styles.markdown}
                        />
                      ) : (
                        <StateAuthorReadme
                          author={{ readme: repositoryProfile.readme, resources: [] }}
                          label="Repository README"
                          emptyMessage="No README added yet."
                          showUnavailableImages
                          embedded
                          markdownClassName={styles.markdown}
                        />
                      )}
                    </div>
                  </>
                )}
              </section>
            )}
            {visitor?.works}
          </div>
          {showSidebar ? (
            <aside
              className={styles.sidebar}
              data-contents={visitor?.contents ? true : undefined}
              aria-label="State information"
            >
              {visitor?.contents}
              {showAbout || firstChange ? (
                <section
                  className={styles.about}
                  aria-label={version ? 'About this version' : 'About this project'}
                >
                  <h2 className={firstChange ? styles.firstHeading : undefined}>
                    {firstChange && <Info size={16} aria-hidden="true" />}
                    {version ? 'About this version' : 'About'}
                  </h2>
                  {canEditDescription ? (
                    <RepositoryDescriptionEditor
                      key={projectId}
                      description={shownDescription ?? ''}
                      onSave={canEditDescription}
                    />
                  ) : shownDescription ? (
                    <p className={styles.description}>{shownDescription}</p>
                  ) : firstChange ? (
                    <p className={styles.sidebarHint}>No description</p>
                  ) : null}
                  {showTags ? (
                    <fieldset
                      className={styles.tags}
                      aria-label={version ? 'Version tags' : 'Repository tags'}
                    >
                      {shownTags.map((tag) => (
                        <RepositoryTag key={tag} name={tag} />
                      ))}
                      {canEdit ? (
                        <RepositoryProfileEditor
                          key={projectId}
                          suggestionsNamespace={repositoryNamespace}
                          profile={repositoryProfile}
                          onSave={canEdit}
                        />
                      ) : null}
                    </fieldset>
                  ) : null}
                </section>
              ) : null}
              {showFacts ? (
                <dl className={styles.metadata}>
                  {schemaName ? (
                    <div>
                      <dt>Schema</dt>
                      <dd>
                        {schemaHref ? <Link href={schemaHref}>{schemaName}</Link> : schemaName}
                      </dd>
                    </div>
                  ) : null}
                  {startedFrom && !version ? (
                    <div>
                      <dt>Started from</dt>
                      <dd>
                        <Link prefetch={false} href={`/${startedFrom.name}`}>
                          {startedFrom.title}{' '}
                          {startedFrom.kind === 'project' ? (
                            <code>{shortHash(startedFrom.version)}</code>
                          ) : (
                            startedFrom.version
                          )}
                        </Link>
                      </dd>
                    </div>
                  ) : null}
                  {validationLabel ? (
                    <div>
                      <dt>Validation</dt>
                      <dd className={validationPassed ? styles.validated : undefined}>
                        {validationLabel}
                      </dd>
                    </div>
                  ) : null}
                  {runsHref && currentCommit ? (
                    <div>
                      <dt>Run</dt>
                      <dd>
                        <Link prefetch={false} href={runsHref}>
                          Runs for <code>{shortHash(currentCommit.hash)}</code>
                        </Link>
                      </dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
              {historyHref && !embedded ? (
                <nav aria-label="History navigation" className={styles.historyLinks}>
                  <Link href={historyHref} draggable={false} className={styles.sidebarLink}>
                    History
                  </Link>
                </nav>
              ) : null}
            </aside>
          ) : null}
        </div>
        {!embedded ? (
          <StatePageFooter
            projectName={projectName}
            branch={refName}
            onBackToTop={() => {
              rootRef.current?.scrollTo({ top: 0, behavior: 'auto' });
              readmeHeaderRef.current?.focus({ preventScroll: true });
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
