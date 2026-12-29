'use client';

import { Check, Copy, Download, Share2 } from 'lucide-react';
import { useState } from 'react';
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
import { shortHash } from '@/domain/format/formatters';
import { type StateShareFormat, useStateShare } from '@/hooks/commits/useStateShare';
import { useClipboard } from '@/hooks/shared/useClipboard';

const FORMATS: { value: StateShareFormat; label: string }[] = [
  { value: 'html', label: 'Page' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'yaml', label: 'YAML' },
];

export function StateShareButton({
  projectId,
  projectName,
  commitDigest,
}: {
  projectId: string;
  projectName: string;
  commitDigest: string;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button">
          <Share2 aria-hidden="true" /> Share
        </button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 rounded-[var(--radius-lg)] bg-[var(--surface-card)] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Share</DialogTitle>
          <DialogDescription className="break-words">
            {projectName} · version <code title={commitDigest}>{shortHash(commitDigest)}</code>
          </DialogDescription>
        </DialogHeader>
        <ShareFile projectId={projectId} projectName={projectName} commitDigest={commitDigest} />
      </DialogContent>
    </Dialog>
  );
}

function ShareFile({
  projectId,
  projectName,
  commitDigest,
}: {
  projectId: string;
  projectName: string;
  commitDigest: string;
}) {
  const [format, setFormat] = useState<StateShareFormat>('html');
  const [copied, setCopied] = useState<{ format: StateShareFormat; ok: boolean } | null>(null);
  const { artifact, error, retry, download } = useStateShare(projectId, commitDigest, format);
  const { copy } = useClipboard();
  const copyState = copied?.format === format ? copied : null;

  return (
    <>
      <SegmentedControl
        ariaLabel="Share as"
        className="h-9 shrink-0"
        itemClassName="min-w-0"
        items={FORMATS}
        value={format}
        onValueChange={(next) => {
          setFormat(next);
          setCopied(null);
        }}
      />
      <div className="h-[min(26rem,55dvh)] shrink overflow-hidden rounded-[var(--radius-md)] border border-[var(--stroke-default)]">
        {error ? (
          <div className="flex flex-col items-start gap-3 p-4">
            <p role="alert" className="text-sm">
              {error}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : !artifact ? (
          <output className="block p-4 text-sm text-[var(--text-secondary)]">Loading…</output>
        ) : format === 'html' ? (
          // An empty sandbox keeps the page away from this app's session, scripts and storage.
          <iframe
            sandbox=""
            srcDoc={artifact.content}
            title={`Page for ${projectName}`}
            className="size-full"
          />
        ) : (
          // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users need to scroll the file.
          <pre tabIndex={0} className="size-full overflow-auto p-4 text-xs whitespace-pre-wrap">
            <code>{artifact.content}</code>
          </pre>
        )}
      </div>
      {artifact?.scope === 'full-state-value' ? (
        <p className="text-xs text-[var(--text-secondary)]">
          This version has relations or repeated names, so this is the full file.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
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
        <Button type="button" disabled={!artifact} onClick={() => artifact && download(artifact)}>
          <Download aria-hidden="true" /> Download
        </Button>
      </div>
    </>
  );
}
