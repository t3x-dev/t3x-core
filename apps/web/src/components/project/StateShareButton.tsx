'use client';

import { Check, Copy, Download, Link2, Share2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { stateYamlLinePaths } from '@/domain/diff/stateYamlReview';
import { shortHash } from '@/domain/format/formatters';
import {
  designRequest,
  pageCheckResult,
  plainNumber,
  sharedLine,
} from '@/domain/project/pageCheck';
import { usePageDesigns } from '@/hooks/commits/usePageDesigns';
import { type StateShareFormat, useStateShare } from '@/hooks/commits/useStateShare';
import { useClipboard } from '@/hooks/shared/useClipboard';
import { useVersionLink } from '@/hooks/shares/useVersionLink';
import { DesignRequest } from './DesignRequest';

const FORMATS: { value: StateShareFormat; label: string }[] = [
  { value: 'html', label: 'Page' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'yaml', label: 'YAML' },
];

type Look = 'proposed' | 'approved' | 'simple';
const LOOKS: Record<Look, string> = {
  proposed: 'New design',
  approved: 'Design',
  simple: 'Simple',
};

export function StateShareButton({
  projectId,
  projectName,
  commitDigest,
  canCreateLink,
  repositoryPath,
  branch,
}: {
  projectId: string;
  projectName: string;
  commitDigest: string;
  canCreateLink: boolean;
  repositoryPath?: string;
  branch?: string;
}) {
  // A proposed design, and the line behind a value, arrive as links that open this dialog.
  const search = useSearchParams();
  const line = sharedLine(search);
  const opened = search?.get('share') === 'page' || line !== null;
  return (
    <Dialog defaultOpen={opened}>
      <DialogTrigger asChild>
        <button type="button">
          <Share2 aria-hidden="true" /> Share
        </button>
      </DialogTrigger>
      <DialogContent className="flex h-[calc(100dvh-2rem)] flex-col gap-4 overflow-y-auto rounded-[var(--radius-lg)] bg-[var(--surface-card)] sm:max-w-6xl lg:overflow-hidden">
        <DialogHeader>
          <DialogTitle>Share</DialogTitle>
          <DialogDescription className="break-words">
            {projectName} · version <code title={commitDigest}>{shortHash(commitDigest)}</code>
          </DialogDescription>
        </DialogHeader>
        <ShareFile
          projectId={projectId}
          projectName={projectName}
          commitDigest={commitDigest}
          canCreateLink={canCreateLink}
          line={line}
          request={designRequest(repositoryPath, projectName, branch)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ShareFile({
  projectId,
  projectName,
  commitDigest,
  canCreateLink,
  line,
  request,
}: {
  projectId: string;
  projectName: string;
  commitDigest: string;
  canCreateLink: boolean;
  line: string | null;
  request: string;
}) {
  const [format, setFormat] = useState<StateShareFormat>(line === null ? 'html' : 'yaml');
  const [copied, setCopied] = useState<{ format: StateShareFormat; ok: boolean } | null>(null);
  const { artifact, error, retry, download } = useStateShare(projectId, commitDigest, format);
  const {
    designs,
    error: designError,
    busy,
    approve,
    remove,
  } = usePageDesigns(projectId, commitDigest);
  const [chosen, setChosen] = useState<Look | null>(null);
  const looks: Look[] = [
    ...(canCreateLink && designs?.proposed ? (['proposed'] as const) : []),
    ...(designs?.approved ? (['approved'] as const) : []),
    'simple',
  ];
  const look = chosen && looks.includes(chosen) ? chosen : looks[0]!;
  const design = format === 'html' && look !== 'simple' ? (designs?.[look] ?? null) : null;
  /** What someone with the public link sees. */
  const published: Look = designs?.approved?.page ? 'approved' : 'simple';
  // The file and the public link carry the page that anyone may read, without names or words.
  const file =
    design?.page && artifact ? { ...artifact, content: design.page } : design ? null : artifact;
  const preview = design?.checked_page ?? file?.content;
  const reading = format === 'html' && !designs;
  const { copy } = useClipboard();
  const copyState = copied?.format === format ? copied : null;

  return (
    <>
      <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
        <SegmentedControl
          ariaLabel="Share as"
          className="h-9 flex-1"
          itemClassName="min-w-0"
          items={FORMATS}
          value={format}
          onValueChange={(next) => {
            setFormat(next);
            setCopied(null);
          }}
        />
        {format === 'html' && looks.length > 1 ? (
          <SegmentedControl
            ariaLabel="Page look"
            className="h-9 flex-1"
            itemClassName="min-w-0"
            items={looks.map((value) => ({ value, label: LOOKS[value] }))}
            value={look}
            onValueChange={setChosen}
          />
        ) : null}
      </div>
      <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1 lg:flex-row">
        <div className="h-[65dvh] shrink-0 overflow-hidden lg:h-auto lg:min-w-0 lg:flex-1 rounded-[var(--radius-md)] border border-[var(--stroke-default)]">
          {error ? (
            <div className="flex flex-col items-start gap-3 p-4">
              <p role="alert" className="text-sm">
                {error}
              </p>
              <Button type="button" size="sm" variant="outline" onClick={retry}>
                Try again
              </Button>
            </div>
          ) : design && !design.page && design.check?.different.length ? (
            <div className="size-full overflow-auto p-4">
              <p role="alert" className="mb-3 text-sm">
                These values differ from the approved version, so this page is not shared. The
                approved value comes first.
              </p>
              <ChangeRows label="Values that differ">
                {design.check.different.map(({ place, shown, approved }, index) => (
                  <ChangeRow
                    // biome-ignore lint/suspicious/noArrayIndexKey: one place can be shown twice
                    key={index}
                    crumbs={place.length ? place : ['Unknown field']}
                    kind={approved === null ? 'added' : shown === null ? 'removed' : 'edited'}
                    before={plainNumber(approved)}
                    after={plainNumber(shown)}
                  />
                ))}
              </ChangeRows>
            </div>
          ) : design && !design.page ? (
            <p className="p-4 text-sm">
              This version no longer fits the design. The simple page is shared instead.
            </p>
          ) : !file || reading ? (
            <output className="block p-4 text-sm text-[var(--text-secondary)]">Loading…</output>
          ) : format === 'html' ? (
            // The sandbox keeps the page away from this app's session, scripts and storage. Only the
            // links T3X writes itself, from a value to its change, may open in a new tab.
            <iframe
              sandbox={design?.checked_page ? 'allow-popups allow-popups-to-escape-sandbox' : ''}
              srcDoc={preview}
              title={`Page for ${projectName}`}
              className="size-full"
            />
          ) : (
            <FileText text={file.content} line={format === 'yaml' ? line : null} />
          )}
        </div>
        <div className="flex shrink-0 flex-col gap-4 lg:w-72 lg:overflow-y-auto lg:p-1">
          {artifact?.scope === 'full-state-value' ? (
            <p className="text-xs text-[var(--text-secondary)]">
              This version has relations or repeated names, so this is the full file.
            </p>
          ) : null}
          {design?.checked_page ? (
            <p className="text-sm">
              Point at a value to see who approved it and why.
              {canCreateLink ? ' Readers outside the project only see the date.' : null}
            </p>
          ) : null}
          {design?.check && design.page ? (
            <div className="grid gap-1">
              <p className="flex items-center gap-2 text-sm font-medium">
                <Check aria-hidden="true" size={16} /> {pageCheckResult(design.check)}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Compared with version {shortHash(commitDigest)}. Other words are the designer’s, so
                read them.
              </p>
            </div>
          ) : null}
          {design ? <DesignFacts missing={design.missing} notShown={design.not_shown} /> : null}
          {design && look !== 'simple' && canCreateLink ? (
            <div className="flex flex-wrap items-center gap-2">
              {look === 'proposed' ? (
                <Button
                  type="button"
                  disabled={busy || !design.page}
                  onClick={() => {
                    setChosen('approved');
                    void approve(design.digest);
                  }}
                >
                  <Check aria-hidden="true" /> Use this design
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setChosen(null);
                  void remove(look, design.digest);
                }}
              >
                {look === 'proposed' ? 'Discard' : 'Stop using this design'}
              </Button>
              <p className="basis-full text-xs text-[var(--text-secondary)]">
                {look === 'proposed'
                  ? 'T3X fills it with the values of each version, also behind public links.'
                  : design.page
                    ? 'In use for every version and public link.'
                    : 'Public links show the simple page for this version.'}
              </p>
            </div>
          ) : null}
          {designError ? (
            <p role="alert" className="text-sm">
              {designError}
            </p>
          ) : null}
          {format === 'html' && canCreateLink && designs && look === published ? (
            <VersionLink projectId={projectId} commitDigest={commitDigest} />
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {copyState && !copyState.ok ? (
              <p role="alert" className="mr-auto text-sm">
                Could not copy. Download the file instead.
              </p>
            ) : null}
            {copyState?.ok ? <output className="sr-only">Copied.</output> : null}
            {format !== 'html' ? (
              <Button
                type="button"
                variant="outline"
                disabled={!artifact}
                onClick={async () => {
                  if (artifact) setCopied({ format, ok: await copy(artifact.content) });
                }}
              >
                {copyState?.ok ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copyState?.ok ? 'Copied' : 'Copy'}
              </Button>
            ) : null}
            <Button
              type="button"
              variant={design && look === 'proposed' && canCreateLink ? 'outline' : 'default'}
              disabled={!file || reading}
              onClick={() => file && download(file)}
            >
              <Download aria-hidden="true" /> Download
            </Button>
          </div>
          {format === 'html' && canCreateLink && designs && look !== 'proposed' ? (
            <DesignRequest projectId={projectId} request={request} />
          ) : null}
        </div>
      </div>
    </>
  );
}

/** The file as it is, with the line of one value marked when a page led here. */
function FileText({ text, line }: { text: string; line: string | null }) {
  const marked = useRef<HTMLElement>(null);
  const rows = useMemo(() => text.split('\n'), [text]);
  const [from, to] = useMemo(() => {
    if (line === null) return [-1, -1];
    const paths = stateYamlLinePaths(text);
    const inside = (path: string | null) => path === line || path?.startsWith(`${line}/`);
    return [paths.findIndex(inside), paths.findLastIndex(inside)];
  }, [text, line]);
  useEffect(() => {
    // Newer browsers answer with a promise, so do not hand the answer to React.
    void marked.current?.scrollIntoView?.({ block: 'center' });
  }, []);
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users need to scroll the file.
    <pre tabIndex={0} className="size-full overflow-auto p-4 text-xs whitespace-pre-wrap">
      <code>
        {from < 0 ? (
          text
        ) : (
          <>
            {rows.slice(0, from).map((row) => `${row}\n`)}
            <mark
              ref={marked}
              className="-mx-4 block bg-[var(--highlight-yellow-bg)] px-4 text-inherit"
            >
              {rows.slice(from, to + 1).join('\n')}
            </mark>
            {rows.slice(to + 1).join('\n')}
          </>
        )}
      </code>
    </pre>
  );
}

/** What the design does not say, so that nobody shares a page that leaves out something important. */
function DesignFacts({ missing, notShown }: { missing: string[]; notShown: string[] }) {
  const names = (paths: string[]) =>
    paths
      .map((path) =>
        path
          .split('/')
          .filter((key) => key !== '*')
          .join(' › ')
      )
      .join(', ');
  if (!missing.length && !notShown.length) return null;
  return (
    <div className="max-h-24 shrink-0 overflow-auto text-xs break-words text-[var(--text-secondary)]">
      {notShown.length ? <p>Not on this page: {names(notShown)}</p> : null}
      {missing.length ? <p>Not in this version: {names(missing)}</p> : null}
    </div>
  );
}

/** A public address for this one version. Nobody outside the project sees anything until it exists. */
function VersionLink({ projectId, commitDigest }: { projectId: string; commitDigest: string }) {
  const { status, link, error, busy, create, revoke, retry } = useVersionLink(
    projectId,
    commitDigest
  );
  const { copy } = useClipboard();
  const [copied, setCopied] = useState<boolean | null>(null);
  const address = link ? `${window.location.origin}/share/${link.token}` : '';

  if (status === 'loading') return null;
  if (status === 'failed') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="alert" className="text-sm">
          Could not check for a link.
        </p>
        <Button type="button" size="sm" variant="outline" onClick={retry}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <section aria-label="Public link" className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {link ? (
          <>
            <input
              type="text"
              readOnly
              aria-label="Public link"
              value={address}
              onFocus={(event) => event.currentTarget.select()}
              className="h-9 min-w-0 flex-1 basis-48 rounded-[var(--radius-md)] border border-[var(--stroke-default)] bg-transparent px-3 text-sm"
            />
            <Button
              type="button"
              variant="outline"
              onClick={async () => setCopied(await copy(address))}
            >
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copied ? 'Link copied' : 'Copy link'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setCopied(null);
                void revoke();
              }}
            >
              Turn off
            </Button>
          </>
        ) : (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void create()}>
            <Link2 aria-hidden="true" /> Create public link
          </Button>
        )}
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        Anyone with the link can read this version, without an account. Later changes stay private.
      </p>
      {error || copied === false ? (
        <p role="alert" className="text-sm">
          {error ?? 'Could not copy. Select the link to copy it.'}
        </p>
      ) : null}
    </section>
  );
}
