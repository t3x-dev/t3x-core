'use client';
import {
  type StudioPreview,
  StudioPublishInputSchema,
  type StudioPublishPreview,
  type StudioPublishResult,
} from '@t3x-dev/api-client';
import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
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
import { exploreContentPath } from '@/domain/project/exploreLocation';
import { schemaSourceReleaseHref } from '@/domain/schemas/schemaProvenance';
import { studioPublicationBlocker } from '@/domain/schemas/studioPublication';
import { usePreviewStudioPublication } from '@/hooks/schemas/usePreviewStudioPublication';
import { usePublishStudioSchema } from '@/hooks/schemas/usePublishStudioSchema';
import { SchemaDefinitionReader } from './SchemaDefinitionReader';
import { SchemaDefinitionTree } from './SchemaDefinitionTree';
import { SchemaEditorSelect } from './SchemaEditorSelect';

export function StudioPublishDialog({
  projectId,
  workspaceId,
  preview,
  candidateIds,
  currentReviewHash,
  onOpenChange,
}: {
  projectId: string;
  workspaceId: string;
  preview: StudioPreview;
  candidateIds: string[];
  currentReviewHash?: string;
  onOpenChange: (open: boolean) => void;
}) {
  const publish = usePublishStudioSchema(projectId, workspaceId);
  const previewPublication = usePreviewStudioPublication(projectId, workspaceId);
  const id = useId();
  const mounted = useRef(true);
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [showValidation, setShowValidation] = useState(false);
  const [result, setResult] = useState<StudioPublishResult>();
  const [name, setName] = useState(`projects/${projectId}/my-schema`);
  const [version, setVersion] = useState('1.0.0');
  const [title, setTitle] = useState('My Schema');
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
    preview.reviewHash !== currentReviewHash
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
  const currentPreview = visitorPreview?.inputKey === inputKey ? visitorPreview.data : undefined;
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
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const data = await previewPublication(parsed.data);
      if (mounted.current) setVisitorPreview({ inputKey, data });
    } catch (cause) {
      if (mounted.current)
        setError(cause instanceof Error ? cause.message : 'Could not preview this publication.');
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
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
    if (!currentPreview) {
      setError('Preview the current public details before publishing.');
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const release = await publish({
        ...parsed.data,
        expectedArtifactHash: currentPreview.artifactHash,
      });
      if (mounted.current) setResult(release);
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : 'Publication failed.');
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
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
      <DialogContent className="max-h-[85vh] min-w-0 overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Publish schema to public catalog</DialogTitle>
          <DialogDescription>
            Publish this definition to the shared catalog alongside Starters. Anyone can read and
            reuse it without access to this repository. The immutable release survives repository
            deletion; Workspace content is not published and remains unchanged.
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <section className="space-y-3" aria-label="Published Schema">
            <output>
              Published {result.source.canonicalName}@{result.source.version} · Public Schema
            </output>
            <p className="break-all font-mono text-xs">Artifact Hash: {result.source.hash}</p>
            <p className="break-all font-mono text-xs">Schema Hash: {result.schemaHash}</p>
            <Button asChild>
              <Link href={releaseHref}>
                View published version <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
            </Button>
          </section>
        ) : (
          <form className="grid min-w-0 gap-3" noValidate onSubmit={(event) => void submit(event)}>
            <p className="text-sm">
              Schema candidate r{preview.freshness.candidateRevision} · Workspace r
              {preview.workspace?.revision}
            </p>
            {preview.schema ? (
              <details className="min-w-0 overflow-x-auto">
                <summary className="text-sm underline">View checked definition</summary>
                <SchemaDefinitionTree schema={preview.schema} />
              </details>
            ) : null}
            <h3 className="text-sm font-semibold">Public details</h3>
            <label htmlFor={`${id}-name`} className="grid gap-1 text-sm">
              Schema identifier
              <Input
                id={`${id}-name`}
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
                Enter a lowercase Schema identifier, such as projects/{projectId}/my-schema.
              </p>
            ) : null}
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
            <label htmlFor={`${id}-title`} className="grid gap-1 text-sm">
              Display name
              <Input
                id={`${id}-title`}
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
            <p className="text-xs text-[var(--text-secondary)]">
              Publishing space is confirmed by the server in the visitor preview.
            </p>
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
            <p className="text-xs text-[var(--text-secondary)]">
              Publish only definitions you are authorized to share under the selected license.
              Existing private releases are not made public by this action.
            </p>
            <p className="break-all text-xs text-[var(--text-secondary)]">
              Reviewed Schema Hash: {preview.schemaHash}
            </p>
            {currentPreview ? (
              <section
                className="grid min-w-0 gap-3 overflow-x-auto rounded border border-[var(--stroke-divider)] p-3"
                aria-label="Visitor preview"
              >
                <h3 className="text-sm font-semibold">Visitor preview</h3>
                <p className="text-lg font-semibold">{currentPreview.title}</p>
                <p className="text-sm text-[var(--text-secondary)]">
                  {currentPreview.canonicalName} · {currentPreview.version} · Published by{' '}
                  {currentPreview.publisher}
                </p>
                {currentPreview.description ? <p>{currentPreview.description}</p> : null}
                <p className="text-xs">License · {currentPreview.license}</p>
                {currentPreview.tags.length > 0 ? (
                  <p className="text-xs">Tags · {currentPreview.tags.join(', ')}</p>
                ) : null}
                {currentPreview.releaseNotes ? <p>{currentPreview.releaseNotes}</p> : null}
                <SchemaDefinitionReader
                  key={currentPreview.artifactHash}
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
            ) : null}
            {blocker ? <p role="alert">{blocker}</p> : null}
            {error ? (
              <p role="alert" className="text-sm text-[var(--status-error)]">
                {error}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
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
                variant="outline"
                disabled={busy || !!blocker}
                onClick={() => void previewAsVisitor()}
              >
                {busy ? 'Checking…' : 'Preview as visitor'}
              </Button>
              <Button type="submit" disabled={busy || !!blocker || !currentPreview}>
                {busy ? 'Publishing…' : 'Publish publicly'}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
