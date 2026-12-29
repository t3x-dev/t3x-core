'use client';

import { ArrowRight, Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  DEFAULT_OWNER_SLUG,
  getProjectRepoPath,
  repositoryBranchHref,
} from '@/domain/project/repoPath';
import { useNamespaceAccounts } from '@/hooks/accounts/useNamespaceAccounts';
import { useRepositoryName } from '@/hooks/projects/useRepositoryName';
import { type TemplateRelease, useTemplateProject } from '@/hooks/projects/useTemplateProject';

const NAMES_TO_TRY = 20;

/** Copies a published Schema, with its finished example or empty, into a new private project. */
export function UseTemplate({
  title,
  template,
  hasExample,
}: {
  title: string;
  template: TemplateRelease;
  hasExample: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const { activeAccount, accounts } = useNamespaceAccounts();
  const owner = activeAccount?.namespace.slug ?? accounts[0]?.namespace.slug ?? DEFAULT_OWNER_SLUG;
  const [typed, setTyped] = useState<string>();
  const [attempt, setAttempt] = useState(1);
  const name = typed ?? (attempt === 1 ? title : `${title} ${attempt}`);
  const check = useRepositoryName(owner, name);
  const [empty, setEmpty] = useState(!hasExample);
  const { create, pending, error } = useTemplateProject(template);
  const taken = check.result?.available === false;
  // Nobody should have to think of a name to try a template.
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
      {hasExample ? (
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
        {pending ? 'Creating…' : 'Use this'}
        {pending ? (
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        ) : (
          <ArrowRight aria-hidden="true" className="size-4" />
        )}
      </Button>
    </form>
  );
}
