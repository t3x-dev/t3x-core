'use client';

import { ArrowLeftRight, Download, FileUp, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useRef } from 'react';
import { Button } from '@/components/ui/button';
import {
  type ProjectTransferResult,
  useProjectTransfer,
} from '@/hooks/projects/useProjectTransfer';
import { SettingsSection } from './SettingsSection';

const count = (amount: number, one: string) => `${amount} ${one}${amount === 1 ? '' : 's'}`;

type Added = NonNullable<ProjectTransferResult['added']>;

function summary({ versions, conversations, files }: Added) {
  const parts = [
    ...(versions ? [count(versions, 'version')] : []),
    ...(conversations ? [count(conversations, 'conversation')] : []),
    ...(files ? [count(files, 'source')] : []),
  ];
  const last = parts.pop();
  return last
    ? `Added ${parts.length ? `${parts.join(', ')} and ${last}` : last}.`
    : 'Nothing new. This project already has everything in that file.';
}

/** Take the project to another T3X, and bring newer versions back. */
export function ProjectFileSettings({
  canEdit,
  projectId,
  projectName,
  reviewsHref,
}: {
  canEdit: boolean;
  projectId: string;
  projectName: string;
  reviewsHref: string;
}) {
  const { busy, result, download, add } = useProjectTransfer(projectId, projectName);
  const picker = useRef<HTMLInputElement>(null);
  const note = (action: ProjectTransferResult['action']) =>
    result?.action === action ? <Note result={result} reviewsHref={reviewsHref} /> : null;

  return (
    <SettingsSection
      description="Take this project to another T3X, such as from your computer to the cloud, and back."
      icon={ArrowLeftRight}
      id="export"
      title="Move or copy"
    >
      <div className="divide-y divide-[var(--stroke-divider)]">
        <Row
          title="Download as a file"
          description="All versions with who committed them, branches, schemas, sources and files, and your own conversations. In the other T3X, choose New project, then A T3X file."
          note={note('download')}
        >
          <Button
            aria-label="Download project file"
            disabled={busy !== null}
            onClick={() => void download()}
            size="sm"
            type="button"
            variant="outline"
          >
            {busy === 'download' ? <Spinner /> : <Download className="size-3.5" />}
            {busy === 'download' ? 'Preparing…' : 'Download'}
          </Button>
        </Row>
        {canEdit ? (
          <Row
            title="Bring in newer versions"
            description="Choose a file from a copy of this project. Only what is new comes in, and nothing here is replaced."
            note={note('add')}
          >
            <Button
              disabled={busy !== null}
              onClick={() => picker.current?.click()}
              size="sm"
              type="button"
              variant="outline"
            >
              {busy === 'add' ? <Spinner /> : <FileUp className="size-3.5" />}
              {busy === 'add' ? 'Checking…' : 'Choose file'}
            </Button>
            <input
              ref={picker}
              type="file"
              accept=".t3x"
              aria-label="Choose a file with newer versions"
              hidden
              onChange={(event) => {
                const [file] = event.target.files ?? [];
                event.target.value = '';
                if (file) void add(file);
              }}
            />
          </Row>
        ) : null}
      </div>
    </SettingsSection>
  );
}

function Row({
  title,
  description,
  note,
  children,
}: {
  title: string;
  description: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</p>
        <p className="mt-0.5 text-xs leading-[17px] text-[var(--text-secondary)]">{description}</p>
        {note}
      </div>
      {children}
    </div>
  );
}

function Note({ result, reviewsHref }: { result: ProjectTransferResult; reviewsHref: string }) {
  if (result.error)
    return (
      <p role="alert" className="mt-1 text-xs text-[var(--status-error)]">
        {result.error}
      </p>
    );
  const apart = result.added?.branches.filter(({ outcome }) => outcome === 'apart') ?? [];
  return (
    <output className="mt-1 grid gap-1 text-xs leading-[17px] text-[var(--text-primary)]">
      <span className="text-[var(--status-success)]">
        {result.added ? summary(result.added) : 'Download started.'}
      </span>
      {apart.map(({ name, kept_as }) => (
        <span
          key={name}
        >{`Both copies of ${name} have new versions. The ones from the file are on the branch ${kept_as}.`}</span>
      ))}
      {apart.length ? (
        <Button asChild size="sm" variant="outline" className="mt-1 justify-self-start">
          <Link href={reviewsHref}>Open a pull request</Link>
        </Button>
      ) : null}
    </output>
  );
}

const Spinner = () => (
  <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
);
