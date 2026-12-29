'use client';

import { ArrowRight, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { AddToStudio } from '@/components/schemas/AddToStudio';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  DEFAULT_OWNER_SLUG,
  getProjectRepoPath,
  repositoryBranchHref,
} from '@/domain/project/repoPath';
import { useNamespaceAccounts } from '@/hooks/accounts/useNamespaceAccounts';
import { type ProjectSource, useProjectCopy } from '@/hooks/projects/useProjectCopy';
import { useRepositoryName } from '@/hooks/projects/useRepositoryName';

const NAMES_TO_TRY = 20;

/** One button on every public project: make it yours. */
export function UseThis({
  source,
  title,
  signInHref,
}: {
  source: ProjectSource;
  title: string;
  /** Someone without an account signs in first and returns to the same page. */
  signInHref?: string;
}) {
  const [open, setOpen] = useState(false);
  const [existing, setExisting] = useState(false);
  if (signInHref)
    return (
      <Button asChild size="sm">
        <Link href={signInHref}>Use this</Link>
      </Button>
    );
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setExisting(false);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">Use this</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Use {title}</DialogTitle>
          <DialogDescription>
            {existing
              ? 'Add its structure to a project you have. Nothing changes until you review it.'
              : 'You get your own private copy with its own history.'}
          </DialogDescription>
        </DialogHeader>
        {existing && source.kind === 'template' ? (
          <AddToStudio
            layout="inline"
            title={title}
            defaultProjectId=""
            requireSelection
            onAdded={() => setOpen(false)}
            source={{
              canonicalName: source.name,
              version: source.version,
              expectedHash: source.hash,
            }}
          />
        ) : (
          <CopyForm source={source} title={title} />
        )}
        {source.kind === 'template' && source.structure ? (
          <Button variant="link" size="sm" onClick={() => setExisting(!existing)}>
            {existing ? 'Make a new project instead' : 'Add to a project you have'}
          </Button>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CopyForm({ source, title }: { source: ProjectSource; title: string }) {
  const router = useRouter();
  const id = useId();
  const { activeAccount, accounts } = useNamespaceAccounts();
  const owner = activeAccount?.namespace.slug ?? accounts[0]?.namespace.slug ?? DEFAULT_OWNER_SLUG;
  const [typed, setTyped] = useState<string>();
  const [attempt, setAttempt] = useState(1);
  const name = typed ?? (attempt === 1 ? title : `${title} ${attempt}`);
  const check = useRepositoryName(owner, name);
  const [empty, setEmpty] = useState(!source.content);
  const { create, pending, error } = useProjectCopy(source);
  const taken = check.result?.available === false;
  // Nobody should have to think of a name to try something.
  const trying = taken && typed === undefined && attempt < NAMES_TO_TRY;
  useEffect(() => {
    if (trying) setAttempt(attempt + 1);
  }, [trying, attempt]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || !check.canSubmit) return;
    const project = await create(owner, check.result?.name ?? name, !empty);
    if (project)
      router.push(
        repositoryBranchHref(
          getProjectRepoPath(project, owner),
          '',
          'main',
          new URLSearchParams({ view: 'overview' })
        )
      );
  }

  return (
    <form onSubmit={submit} aria-busy={pending} className="flex flex-col gap-3">
      <label
        htmlFor={`${id}-name`}
        className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-secondary)]"
      >
        Project name
        <Input
          id={`${id}-name`}
          value={name}
          autoComplete="off"
          disabled={pending}
          aria-invalid={taken && !trying}
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      {source.content && source.structure ? (
        <label
          htmlFor={`${id}-empty`}
          className="flex items-center gap-2 text-xs text-[var(--text-secondary)]"
        >
          <Checkbox
            id={`${id}-empty`}
            checked={empty}
            disabled={pending}
            onCheckedChange={setEmpty}
          />
          Start empty, keep only the structure
        </label>
      ) : null}
      {error || check.error || (taken && !trying) ? (
        <span role="alert" className="text-xs text-[var(--status-error)]">
          {error ?? check.error ?? check.result?.message}
        </span>
      ) : null}
      <Button type="submit" disabled={pending || !check.canSubmit}>
        {pending ? 'Creating…' : 'Create project'}
        {pending ? (
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        ) : (
          <ArrowRight aria-hidden="true" className="size-4" />
        )}
      </Button>
    </form>
  );
}
