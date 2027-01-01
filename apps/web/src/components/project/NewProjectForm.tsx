'use client';

import { ArrowRight, Globe, Loader2, LockKeyhole } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useId } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { getProjectRepoPath, repositoryBranchHref } from '@/domain/project/repoPath';
import type { NewProject } from '@/hooks/projects/useNewProject';
import type { Project } from '@/types/api';
import { cn } from '@/utils/cn';
import styles from './NewProjectForm.module.css';
import { RepositorySelect } from './RepositorySelect';
import { PUBLIC_ISSUES_NOTE, PUBLIC_REPOSITORY_NOTE } from './repositoryVisibilityText';

/** The one form that makes a project, on its own page and in the "Use this" window. */
export function NewProjectForm({
  form,
  waiting = false,
  onCreated,
  children,
  className,
}: {
  form: NewProject;
  /** What the project starts from is still being read, or could not be read. */
  waiting?: boolean;
  /** Without it, the new project opens. */
  onCreated?: (project: Project, workspaceId?: string) => void;
  /** What to start from, between the name and the button. */
  children?: ReactNode;
  className?: string;
}) {
  const router = useRouter();
  const id = useId();
  const { name, setup, source } = form;
  const locked = setup.pending || setup.started;
  const problem = locked || form.findingOwner ? undefined : name.problem;
  const ready = setup.started ? Boolean(setup.error) : name.ready && !waiting;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || setup.pending) return;
    const result = await form.create();
    if (!result) return;
    if (onCreated) onCreated(result.project, result.workspaceId);
    else
      router.push(
        repositoryBranchHref(
          getProjectRepoPath(result.project, form.owner),
          '',
          'main',
          new URLSearchParams({ view: 'overview' })
        )
      );
  }

  return (
    <form onSubmit={submit} aria-busy={setup.pending} className={cn(styles.form, className)}>
      <div className={styles.field}>
        <label htmlFor={`${id}-name`}>Project name</label>
        <div className={styles.nameRow}>
          {form.owners.length > 1 ? (
            <RepositorySelect
              label="Owner"
              disabled={locked}
              value={form.owner}
              onValueChange={form.setOwner}
              className={styles.owner}
              options={form.owners.map((value) => ({ value, label: value }))}
            />
          ) : (
            <span className={styles.owner}>{form.owner}</span>
          )}
          <span aria-hidden="true">/</span>
          <Input
            id={`${id}-name`}
            autoComplete="off"
            aria-describedby={`${id}-hint`}
            aria-invalid={Boolean(problem)}
            disabled={locked}
            value={name.name}
            onChange={(event) => name.setName(event.target.value)}
          />
        </div>
        <div id={`${id}-hint`} aria-live="polite" className={styles.hint}>
          {problem ? (
            <p role="alert">
              {problem}{' '}
              {name.free ? (
                <button type="button" onClick={() => name.setName(name.free)}>
                  Use {name.free}
                </button>
              ) : name.check.error ? (
                <button type="button" onClick={name.check.retry}>
                  Try again
                </button>
              ) : null}
            </p>
          ) : (
            <p>
              {name.check.result?.changed
                ? `It will be saved as ${name.check.result.name}.`
                : name.numbered
                  ? 'You already have one with this name, so it got a number.'
                  : 'You can change it later.'}
            </p>
          )}
        </div>
      </div>
      {children}
      {source?.content && source.structure ? (
        <label htmlFor={`${id}-empty`} className={styles.check}>
          <Checkbox
            id={`${id}-empty`}
            checked={!form.withContent}
            disabled={locked}
            onCheckedChange={(empty) => form.setWithContent(!empty)}
          />
          Start empty, keep only the structure
        </label>
      ) : null}
      {form.visibility === 'public' ? (
        <p className={styles.note}>
          {PUBLIC_REPOSITORY_NOTE} {PUBLIC_ISSUES_NOTE}
        </p>
      ) : null}
      {setup.error ? (
        <p role="alert" className={styles.error}>
          {setup.error}
        </p>
      ) : null}
      <footer className={styles.footer}>
        <RepositorySelect
          label="Who can see it"
          disabled={locked}
          value={form.visibility}
          onValueChange={(value) => form.setVisibility(value as typeof form.visibility)}
          options={[
            { value: 'private', label: 'Only you', icon: LockKeyhole },
            { value: 'public', label: 'Everyone', icon: Globe },
          ]}
        />
        <Button type="submit" disabled={!ready || setup.pending}>
          {setup.pending
            ? 'Creating…'
            : !setup.started
              ? 'Create project'
              : setup.error
                ? 'Finish setup'
                : 'Opening…'}
          {setup.pending ? (
            <Loader2
              aria-hidden="true"
              className="size-4 animate-spin motion-reduce:animate-none"
            />
          ) : (
            <ArrowRight aria-hidden="true" className="size-4" />
          )}
        </Button>
      </footer>
    </form>
  );
}
