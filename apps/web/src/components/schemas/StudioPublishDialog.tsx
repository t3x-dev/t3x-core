'use client';
import {
  type StudioPreview,
  StudioPublishInputSchema,
  type StudioPublishPreview,
  type StudioPublishResult,
} from '@t3x-dev/api-client';
import { ArrowUpRight, CheckCircle2, Globe } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import {
  normalizedTagDraft,
  PublicCatalogTagsInput,
} from '@/components/explore/PublicCatalogTagsInput';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { shortHash } from '@/domain/format/formatters';
import { exploreContentPath } from '@/domain/project/exploreLocation';
import { schemaSourceReleaseHref } from '@/domain/schemas/schemaProvenance';
import { studioPublicationBlocker } from '@/domain/schemas/studioPublication';
import { usePreviewStudioPublication } from '@/hooks/schemas/usePreviewStudioPublication';
import { usePublishStudioSchema } from '@/hooks/schemas/usePublishStudioSchema';
import { SchemaDefinitionReader } from './SchemaDefinitionReader';
import { SchemaEditorSelect } from './SchemaEditorSelect';
import s from './StudioPublishDialog.module.css';

export function StudioPublishDialog({
  projectId,
  workspaceId,
  preview,
  candidateIds,
  currentReviewHash,
  onPublished,
  onOpenChange,
}: {
  projectId: string;
  workspaceId: string;
  preview: StudioPreview;
  candidateIds: string[];
  currentReviewHash?: string;
  onPublished?: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const publish = usePublishStudioSchema(projectId, workspaceId);
  const previewPublication = usePreviewStudioPublication(projectId, workspaceId);
  const id = useId();
  const mounted = useRef(true);
  const submitting = useRef(false);
  const [operation, setOperation] = useState<'checking' | 'publishing'>();
  const busy = !!operation;
  const [error, setError] = useState<string>();
  const [showValidation, setShowValidation] = useState(false);
  const [result, setResult] = useState<StudioPublishResult>();
  const [name, setName] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [tags, setTags] = useState({ tags: [] as string[], input: '' });
  const [visitorPreview, setVisitorPreview] = useState<{
    inputKey: string;
    data: StudioPublishPreview;
  }>();
  const [license, setLicense] =
    useState<NonNullable<import('@t3x-dev/api-client').StudioPublishInput['license']>>(
      'Apache-2.0'
    );
  const blocker =
    preview.reviewHash !== currentReviewHash || preview.workspace?.id !== workspaceId
      ? 'This preview is stale. Check the current candidate again before publishing.'
      : studioPublicationBlocker(preview, candidateIds);
  const parsed = StudioPublishInputSchema.safeParse({
    visibility: 'community',
    candidateIds,
    schemaEditCandidate: {
      candidateId: preview.freshness.candidateId,
      revision: preview.freshness.candidateRevision,
    },
    ifRevision: preview.workspace?.revision,
    reviewHash: preview.reviewHash,
    canonicalName: name,
    version,
    title,
    description,
    releaseNotes: notes,
    license,
    tags: normalizedTagDraft(tags),
  });
  const inputKey = parsed.success ? JSON.stringify(parsed.data) : '';
  const currentPreview =
    !blocker && visitorPreview?.inputKey === inputKey ? visitorPreview.data : undefined;
  const changed = !blocker && !!visitorPreview && !currentPreview;
  const issues = showValidation && !parsed.success ? parsed.error.flatten().fieldErrors : {};
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function previewAsVisitor() {
    if (submitting.current || blocker) return;
    if (!parsed.success) {
      setShowValidation(true);
      setError(
        parsed.error.issues.find(
          (issue) => !['canonicalName', 'version', 'title'].includes(String(issue.path[0]))
        )?.message
      );
      return;
    }
    submitting.current = true;
    setOperation('checking');
    setError(undefined);
    try {
      const data = await previewPublication(parsed.data);
      if (mounted.current) setVisitorPreview({ inputKey, data });
    } catch (cause) {
      if (mounted.current)
        setError(cause instanceof Error ? cause.message : 'Could not preview this publication.');
    } finally {
      submitting.current = false;
      if (mounted.current) setOperation(undefined);
    }
  }
  async function submit() {
    if (submitting.current || blocker || !parsed.success || !currentPreview || result) return;
    submitting.current = true;
    setOperation('publishing');
    setError(undefined);
    try {
      const release = await publish({
        ...parsed.data,
        expectedArtifactHash: currentPreview.artifactHash,
      });
      if (mounted.current) {
        setResult(release);
        onPublished?.();
      }
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : 'Publication failed.');
    } finally {
      submitting.current = false;
      if (mounted.current) setOperation(undefined);
    }
  }
  const releaseHref = result ? schemaSourceReleaseHref(result.source) : '';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!busy) onOpenChange(open);
      }}
    >
      <DialogContent
        showCloseButton={!busy}
        className={
          result
            ? 'sm:max-w-xl'
            : 'h-[min(740px,88vh)] min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-[1040px]'
        }
      >
        <DialogHeader className={result ? undefined : s.header}>
          <DialogTitle className={s.heading}>
            {result ? (
              <CheckCircle2 size={18} aria-hidden="true" />
            ) : (
              <Globe size={18} aria-hidden="true" />
            )}
            {result ? 'Schema published' : 'Publish schema to public catalog'}
          </DialogTitle>
          <DialogDescription>
            {result
              ? 'This public release is available to everyone. The Workspace draft and its binding are unchanged.'
              : 'Anyone can read and reuse the definition and public details. The immutable release survives repository deletion.'}
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <section className={s.receipt} aria-label="Published Schema">
            <output>
              Published {result.source.canonicalName}@{result.source.version} · Public Schema
            </output>
            <details>
              <summary>Release identifiers</summary>
              <p>
                Artifact hash · <code>{result.source.hash}</code>
              </p>
              <p>
                Schema hash · <code>{result.schemaHash}</code>
              </p>
            </details>
            <div className={s.actions}>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Done
              </Button>
              <Button asChild variant="commit">
                <Link href={releaseHref}>
                  View published version <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </section>
        ) : (
          <>
            <div className={s.columns}>
              <section
                className={s.fields}
                aria-label="Public details"
                onChange={() => setError(undefined)}
              >
                <h3>Public details</h3>
                <div className={s.pair}>
                  <div>
                    <label htmlFor={`${id}-name`} className="grid gap-1 text-sm">
                      Schema identifier
                      <Input
                        id={`${id}-name`}
                        placeholder="team/weekly-tasks"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        disabled={busy}
                        aria-invalid={!!issues.canonicalName}
                        aria-describedby={issues.canonicalName ? `${id}-name-error` : undefined}
                        required
                      />
                    </label>
                    {issues.canonicalName ? (
                      <p
                        id={`${id}-name-error`}
                        role="alert"
                        className="text-xs text-[var(--status-error)]"
                      >
                        Use 3–160 lowercase letters, digits, dots, underscores, slashes or hyphens.
                        Start and end with a letter or digit.
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <label htmlFor={`${id}-version`} className="grid gap-1 text-sm">
                      Version
                      <Input
                        id={`${id}-version`}
                        value={version}
                        onChange={(event) => setVersion(event.target.value)}
                        disabled={busy}
                        aria-invalid={!!issues.version}
                        aria-describedby={issues.version ? `${id}-version-error` : undefined}
                        required
                      />
                    </label>
                    {issues.version ? (
                      <p
                        id={`${id}-version-error`}
                        role="alert"
                        className="text-xs text-[var(--status-error)]"
                      >
                        Enter a version such as 1.0.0 or 1.0.0-beta.1.
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className={s.pair}>
                  <div>
                    <label htmlFor={`${id}-title`} className="grid gap-1 text-sm">
                      Display name
                      <Input
                        id={`${id}-title`}
                        placeholder="Weekly tasks"
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        disabled={busy}
                        aria-invalid={!!issues.title}
                        aria-describedby={issues.title ? `${id}-title-error` : undefined}
                        required
                        maxLength={80}
                      />
                    </label>
                    {issues.title ? (
                      <p
                        id={`${id}-title-error`}
                        role="alert"
                        className="text-xs text-[var(--status-error)]"
                      >
                        Enter a display name of up to 80 characters.
                      </p>
                    ) : null}
                  </div>{' '}
                  <label htmlFor={`${id}-license`} className="grid gap-1 text-sm">
                    License
                    <SchemaEditorSelect
                      id={`${id}-license`}
                      value={license}
                      onChange={(event) => setLicense(event.target.value as typeof license)}
                      disabled={busy}
                    >
                      {['Apache-2.0', 'MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'CC0-1.0'].map(
                        (item) => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        )
                      )}
                    </SchemaEditorSelect>
                  </label>
                </div>
                <label htmlFor={`${id}-description`} className="grid gap-1 text-sm">
                  Description
                  <Textarea
                    id={`${id}-description`}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    disabled={busy}
                    maxLength={500}
                  />
                </label>
                <PublicCatalogTagsInput
                  type="schemas"
                  value={tags}
                  onChange={setTags}
                  maxCount={40}
                  maxLength={80}
                  disabled={busy}
                />
                <label htmlFor={`${id}-notes`} className="grid gap-1 text-sm">
                  Release notes
                  <Textarea
                    id={`${id}-notes`}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    disabled={busy}
                    maxLength={1000}
                  />
                </label>

                <p className={s.hint}>
                  Publish only definitions you can share under the selected license. Private
                  releases stay private.
                </p>
              </section>
              <div className={s.preview} key={currentPreview?.artifactHash ?? 'checked'}>
                <div className={s.identity}>
                  <span>
                    Schema candidate r{preview.freshness.candidateRevision} · Workspace r
                    {preview.workspace?.revision}
                  </span>
                  <span>
                    Definition{' '}
                    <code title={preview.schemaHash}>{shortHash(preview.schemaHash)}</code>
                  </span>
                </div>
                {currentPreview ? (
                  <section aria-label="Visitor preview" className={s.visitor}>
                    <h3>Visitor preview</h3>
                    <div>
                      <strong>{currentPreview.title}</strong>
                      <p>
                        {currentPreview.canonicalName} · {currentPreview.version}
                      </p>
                      <p className={s.hint}>
                        Published by {currentPreview.publisher} · {currentPreview.license}
                      </p>
                    </div>
                    {currentPreview.description && (
                      <p className={s.prose}>{currentPreview.description}</p>
                    )}
                    {currentPreview.tags.length > 0 && (
                      <p>Tags · {currentPreview.tags.join(', ')}</p>
                    )}
                    {currentPreview.releaseNotes && (
                      <div>
                        <h4>Release notes</h4>
                        <p className={s.prose}>{currentPreview.releaseNotes}</p>
                      </div>
                    )}
                    <SchemaDefinitionReader
                      compact
                      definition={currentPreview.definition}
                      version={currentPreview.version}
                    />
                    <div>
                      <h4 className="text-sm font-semibold">Public Content cases</h4>
                      {currentPreview.contentCases.length ? (
                        <ul>
                          {currentPreview.contentCases.map((item) => (
                            <li key={item.snapshotId}>
                              <Link href={exploreContentPath(item.snapshotId)}>{item.title}</Link>
                              {item.sourceProject ? (
                                <>
                                  {' '}
                                  ·{' '}
                                  <Link
                                    href={`/project/${encodeURIComponent(item.sourceProject.projectId)}`}
                                  >
                                    {item.sourceProject.name}
                                  </Link>
                                </>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-[var(--text-secondary)]">
                          No public Content cases for this exact release.
                        </p>
                      )}
                    </div>
                  </section>
                ) : (
                  <>
                    <h3>Checked definition</h3>
                    <p className={s.hint}>
                      {changed
                        ? 'Details changed. Preview again to confirm what visitors will see.'
                        : 'Preview as a visitor to check the public definition, release notes and publishing space.'}
                    </p>
                    {preview.schema && (
                      <SchemaDefinitionReader
                        compact
                        definition={preview.schema}
                        version={'candidate r' + preview.freshness.candidateRevision}
                      />
                    )}
                  </>
                )}
              </div>
            </div>
            <footer className={s.footer}>
              <div className={s.hint}>
                {blocker || error ? (
                  <p role="alert" className={s.error}>
                    {blocker ?? error}
                  </p>
                ) : (
                  <>
                    <p>
                      {currentPreview
                        ? 'Public · ' +
                          currentPreview.canonicalName +
                          ' · ' +
                          currentPreview.version
                        : 'Only the definition and public details will be published.'}
                    </p>
                    <p>
                      Workspace content and private source material stay private. No adoption or
                      commit.
                    </p>
                  </>
                )}
              </div>
              <div className={s.actions}>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => onOpenChange(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant={currentPreview ? 'outline' : 'commit'}
                  disabled={busy || !!blocker}
                  onClick={() => void previewAsVisitor()}
                >
                  {operation === 'checking' ? 'Checking…' : 'Preview as visitor'}
                </Button>
                <Button
                  type="button"
                  variant={currentPreview ? 'commit' : 'outline'}
                  disabled={busy || !!blocker || !currentPreview}
                  onClick={() => void submit()}
                >
                  {operation === 'publishing' ? 'Publishing…' : 'Publish publicly'}
                </Button>
              </div>
            </footer>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
