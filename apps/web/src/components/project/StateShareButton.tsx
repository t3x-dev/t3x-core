'use client';

import { PAGE_DESIGN_PROMPT, type PageDesignView } from '@t3x-dev/api-client';
import {
  Check,
  CircleAlert,
  CircleCheck,
  Copy,
  Download,
  LayoutTemplate,
  Link2,
  Share2,
} from 'lucide-react';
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
import { Textarea } from '@/components/ui/textarea';
import { stateYamlLinePaths } from '@/domain/diff/stateYamlReview';
import { shortHash } from '@/domain/format/formatters';
import { framedPage, PAGE_SANDBOX } from '@/domain/project/framedPage';
import {
  designRequest,
  linkCheckResult,
  pageCheckResult,
  plainNumber,
  sharedLine,
} from '@/domain/project/pageCheck';
import { useDesignPage } from '@/hooks/commits/useDesignPage';
import { usePageDesigns } from '@/hooks/commits/usePageDesigns';
import { type StateShareFormat, useStateShare } from '@/hooks/commits/useStateShare';
import { useVersionLink } from '@/hooks/shares/useVersionLink';
import { DesignByT3X } from './DesignByT3X';
import { DesignRequest } from './DesignRequest';
import { CopyAction, RowAction, ShareCard, ShareRow } from './ShareRow';

const FORMATS: { value: StateShareFormat; label: string }[] = [
  { value: 'html', label: 'Page' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'yaml', label: 'YAML' },
];

const FILES: Record<StateShareFormat, string> = {
  html: 'One HTML file',
  markdown: 'Markdown file',
  yaml: 'YAML file',
};

type Look = 'proposed' | 'approved' | 'simple';
const LOOKS: Record<Look, string> = {
  proposed: 'New design',
  approved: 'Design',
  simple: 'Default',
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
        <button type="button" aria-label="Share" title="Share">
          <Share2 aria-hidden="true" /> <span data-wide-only>Share</span>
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
  const [copyFailed, setCopyFailed] = useState(false);
  /** One prompt for T3X's own AI and for the request to a person's own AI. */
  const [prompt, setPrompt] = useState(PAGE_DESIGN_PROMPT);
  const { artifact, error, retry, download } = useStateShare(projectId, commitDigest, format);
  const {
    designs,
    error: designError,
    busy,
    approve,
    remove,
    reload,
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
  // A design that waits opens by itself, because it needs a decision. One row is open at a time.
  const [row, setRow] = useState<string | null>();
  const openRow = row === undefined ? (look === 'proposed' ? 'design' : null) : row;
  const toggle = (next: string) => setRow(openRow === next ? null : next);
  const byT3X = useDesignPage(projectId, commitDigest, () => {
    setChosen(null);
    setRow(undefined);
    void reload();
  });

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
            setCopyFailed(false);
          }}
        />
        {format === 'html' && looks.length > 1 ? (
          <SegmentedControl
            ariaLabel="Page look"
            className="h-9 flex-1"
            itemClassName="min-w-0"
            items={looks.map((value) => ({ value, label: LOOKS[value] }))}
            value={look}
            onValueChange={(next) => {
              setChosen(next);
              setRow(undefined);
            }}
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
                These values differ from the committed version, so this page is not shared. The
                committed value comes first.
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
              This version no longer fits the design. The default page is shared instead.
            </p>
          ) : !file || reading ? (
            <output className="block p-4 text-sm text-[var(--text-secondary)]">Loading…</output>
          ) : format === 'html' ? (
            // The sandbox keeps the page away from this app's session, scripts and storage. Links open
            // in a new tab. A design cannot hold any, so they are web addresses in the values, or
            // T3X's own links from a value to its change.
            <iframe
              sandbox={PAGE_SANDBOX}
              srcDoc={preview && framedPage(preview)}
              title={`Page for ${projectName}`}
              className="size-full"
            />
          ) : (
            <FileText text={file.content} line={format === 'yaml' ? line : null} />
          )}
        </div>
        <div className="flex shrink-0 flex-col gap-4 lg:w-88 lg:overflow-y-auto">
          <ShareCard title={format === 'html' ? 'This page' : 'This file'}>
            {design && look !== 'simple' ? (
              <ShareRow
                icon={LayoutTemplate}
                name="Design"
                brief={designBrief(look, design)}
                action={
                  look === 'proposed' ? (
                    <RowAction
                      variant="default"
                      disabled={busy || !design.page}
                      onClick={() => {
                        setChosen('approved');
                        void approve(design.digest);
                      }}
                    >
                      <Check aria-hidden="true" /> Use this design
                    </RowAction>
                  ) : null
                }
                open={openRow === 'design'}
                onToggle={() => toggle('design')}
              >
                <DesignFacts missing={design.missing} notShown={design.not_shown} />
                {canCreateLink ? (
                  <>
                    <p>
                      {look === 'proposed'
                        ? 'T3X fills it with the values of each version, also behind public links.'
                        : design.page
                          ? 'In use for every version and public link.'
                          : 'Public links show the default page for this version.'}
                    </p>
                    <RowAction
                      disabled={busy}
                      onClick={() => {
                        setChosen(null);
                        void remove(look, design.digest);
                      }}
                    >
                      {look === 'proposed' ? 'Discard' : 'Stop using this design'}
                    </RowAction>
                  </>
                ) : null}
              </ShareRow>
            ) : format === 'html' && designs && !designs.approved && !designs.proposed ? (
              <ShareRow icon={LayoutTemplate} name="Design" brief="T3X default" />
            ) : null}
            {design?.check ? (
              <ShareRow
                icon={design.page ? CircleCheck : CircleAlert}
                name="Check"
                brief={pageCheckResult(design.check)}
                open={openRow === 'check'}
                onToggle={() => toggle('check')}
              >
                <p>
                  Compared with the YAML file of version {shortHash(commitDigest)}, without AI.
                  Other words are the designer’s, so read them.
                </p>
                {design.check.links?.total ? <p>{linkCheckResult(design.check.links)}</p> : null}
                {design.checked_page ? (
                  <p>
                    Point at a value to see who committed it and why.
                    {canCreateLink ? ' Readers outside the project only see the date.' : null}
                  </p>
                ) : null}
              </ShareRow>
            ) : null}
            {format === 'html' && canCreateLink && designs && look === published ? (
              <VersionLink
                projectId={projectId}
                commitDigest={commitDigest}
                open={openRow === 'link'}
                onToggle={() => toggle('link')}
              />
            ) : null}
            {format !== 'html' ? (
              <ShareRow
                key={format}
                icon={Copy}
                name="Copy"
                brief={
                  copyFailed ? (
                    <span role="alert">Could not copy. Download the file instead.</span>
                  ) : (
                    'Paste it anywhere'
                  )
                }
                action={
                  <CopyAction
                    name="Copy"
                    value={artifact?.content}
                    onFail={() => setCopyFailed(true)}
                  />
                }
              />
            ) : null}
            <ShareRow
              icon={Download}
              name="File"
              brief={
                artifact?.scope === 'full-state-value'
                  ? 'This version has relations or repeated names, so this is the full file.'
                  : FILES[format]
              }
              action={
                <RowAction disabled={!file || reading} onClick={() => file && download(file)}>
                  Download
                </RowAction>
              }
            />
          </ShareCard>
          {designError ? (
            <p role="alert" className="text-sm">
              {designError}
            </p>
          ) : null}
          {format === 'html' && canCreateLink && designs && look !== 'proposed' ? (
            <>
              <ShareCard title="Design prompt">
                <li className="p-3">
                  <Textarea
                    aria-label="Design prompt"
                    className="max-h-48"
                    maxLength={1000}
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                    placeholder={PAGE_DESIGN_PROMPT}
                  />
                </li>
              </ShareCard>
              <DesignRequest
                projectId={projectId}
                request={`${request} ${prompt.trim()}`.trim()}
                open={openRow}
                onToggle={toggle}
              />
              <DesignByT3X
                design={byT3X}
                prompt={prompt}
                open={openRow === 't3x'}
                onToggle={() => toggle('t3x')}
              />
            </>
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

/** How the design stands. It counts what is left out, so nobody misses that. */
function designBrief(look: Look, { page, not_shown }: PageDesignView) {
  const left = not_shown.length;
  const state =
    look === 'proposed' ? 'Waits for you' : page ? 'In use' : 'Does not fit this version';
  return left ? `${state} · ${left} ${left === 1 ? 'field' : 'fields'} not shown` : state;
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
    <div className="break-words">
      {notShown.length ? <p>Not on this page: {names(notShown)}</p> : null}
      {missing.length ? <p>Not in this version: {names(missing)}</p> : null}
    </div>
  );
}

/** A public address for this one version. Nobody outside the project sees anything until it exists. */
function VersionLink({
  projectId,
  commitDigest,
  open,
  onToggle,
}: {
  projectId: string;
  commitDigest: string;
  open: boolean;
  onToggle: () => void;
}) {
  const { status, link, error, busy, create, revoke, retry } = useVersionLink(
    projectId,
    commitDigest
  );
  const [copyFailed, setCopyFailed] = useState(false);
  const address = link ? `${window.location.origin}/share/${link.token}` : '';
  const problem =
    status === 'failed'
      ? 'Could not check for a link.'
      : (error ?? (copyFailed ? 'Could not copy. Select the link to copy it.' : null));

  return (
    <ShareRow
      icon={Link2}
      name="Public link"
      brief={
        problem ? (
          <span role="alert">{problem}</span>
        ) : status === 'loading' ? (
          'Checking…'
        ) : link ? (
          'On, for anyone with the link'
        ) : (
          'Off'
        )
      }
      action={
        status === 'loading' ? null : status === 'failed' ? (
          <RowAction onClick={retry}>Try again</RowAction>
        ) : link ? (
          <CopyAction
            name="Copy link"
            value={address}
            onFail={() => {
              setCopyFailed(true);
              if (!open) onToggle();
            }}
          />
        ) : (
          <RowAction aria-label="Create public link" disabled={busy} onClick={() => void create()}>
            Create
          </RowAction>
        )
      }
      open={open}
      onToggle={onToggle}
    >
      {link ? (
        <input
          type="text"
          readOnly
          aria-label="Public link"
          value={address}
          onFocus={(event) => event.currentTarget.select()}
          className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--stroke-default)] bg-transparent px-3 text-sm"
        />
      ) : null}
      <p>
        Anyone with the link can read this version, without an account. Later changes stay private.
      </p>
      {link ? (
        <RowAction
          disabled={busy}
          onClick={() => {
            setCopyFailed(false);
            void revoke();
          }}
        >
          Turn off
        </RowAction>
      ) : null}
    </ShareRow>
  );
}
