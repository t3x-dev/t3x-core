'use client';

import { ArrowLeft, Ellipsis, FileUp, Plus } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { NamespaceHeader } from '@/components/project/NamespaceHeader';
import { Button } from '@/components/ui/button';
import { safeExploreReturn } from '@/domain/project/exploreLocation';
import { namespaceSettingsHref } from '@/domain/settingsLocation';
import { useNewProjectOwner } from '@/hooks/accounts/useNewProjectOwner';
import { usePublicRepository } from '@/hooks/explore/useExploreData';
import { useExploreEditorPicks } from '@/hooks/explore/useExploreEditorPicks';
import { useNewProject } from '@/hooks/projects/useNewProject';
import palette from '@/styles/management-palette.module.css';
import { cn } from '@/utils/cn';
import { NewProjectForm } from './NewProjectForm';
import styles from './NewProjectForm.module.css';
import { ProjectContents } from './ProjectContents';
import { RepositoryMark } from './RepositoryIdentity';
import management from './RepositoryManagement.module.css';

const EMPTY = { owner: '', slug: 'new-project', title: '' };

export function NewRepositoryPage() {
  const params = useParams<{ owner?: string | string[] }>();
  const routeOwner = (Array.isArray(params.owner) ? params.owner[0] : params.owner) || '';
  const router = useRouter();
  // A guest cannot add a project to the account of somebody else, so theirs starts in their own.
  const place = useNewProjectOwner(routeOwner);
  useEffect(() => {
    if (place.foreign) router.replace(`/${place.owner}/new`);
  }, [place.foreign, place.owner, router]);
  const returnTo = safeExploreReturn(useSearchParams()?.get('returnTo'));

  // Someone who comes from a Schema has already chosen what to start with.
  const picks = useExploreEditorPicks('schemas', !returnTo);
  const examples = (picks.data?.items ?? []).flatMap((pick) => {
    if (pick.kind !== 'schema') return [];
    const { canonicalName, displayName } = pick.item.identity;
    const [owner, slug] = canonicalName.split('/');
    return owner && slug ? [{ owner, slug, title: displayName ?? canonicalName }] : [];
  });
  const [example, setExample] = useState(EMPTY);
  const [file, setFile] = useState<File>();
  const picker = useRef<HTMLInputElement>(null);
  const chosen = example !== EMPTY;
  const read = usePublicRepository(example.owner, example.slug, undefined, chosen);
  const use = chosen ? read.data?.use : undefined;
  const failed = chosen && !read.loading && !use;
  const form = useNewProject({
    suggestion: file ? file.name.replace(/\.t3x$/i, '') : example.slug,
    source: use ?? undefined,
    file,
    routeOwner,
  });
  const locked = form.setup.pending || form.setup.started;
  const name = form.name.check.result?.name || form.name.name;
  const content = read.data?.values?.content;

  return (
    <div className={cn(palette.scope, management.shell)}>
      <NamespaceHeader
        owner={form.owner}
        activeTab="repositories"
        settingsHref={namespaceSettingsHref(form.owner, `/${encodeURIComponent(form.owner)}`)}
      />
      <div data-page-scroll className={management.content}>
        <main data-page-frame="form" className={cn(management.scope, styles.page)}>
          <Link href={returnTo ?? `/${routeOwner}`} className={management.backLink}>
            <ArrowLeft aria-hidden="true" className="size-4" />
            {returnTo ? 'Back to the Schema' : 'Back to projects'}
          </Link>
          <div className={styles.sheet}>
            <div className={styles.main}>
              <h1>New project</h1>
              <NewProjectForm
                form={form}
                waiting={chosen && !use}
                onCreated={
                  returnTo
                    ? (project, workspaceId) => {
                        const target = new URL(returnTo, 'http://local');
                        target.searchParams.set('studioTarget', project.project_id);
                        if (workspaceId) target.searchParams.set('workspace', workspaceId);
                        target.searchParams.set('branch', 'main');
                        router.push(`${target.pathname}?${target.searchParams}`);
                      }
                    : undefined
                }
              >
                {returnTo ? null : (
                  <fieldset className={styles.start} disabled={locked}>
                    <legend>Start from</legend>
                    {[EMPTY, ...examples].map((item) => (
                      <button
                        key={`${item.owner}/${item.slug}`}
                        type="button"
                        aria-pressed={
                          !file && item.slug === example.slug && item.owner === example.owner
                        }
                        onClick={() => {
                          setFile(undefined);
                          setExample(item);
                          form.setWithContent(true);
                        }}
                      >
                        {item === EMPTY ? (
                          <span className={styles.plain} aria-hidden="true">
                            <Plus />
                          </span>
                        ) : (
                          <RepositoryMark name={item.title} />
                        )}
                        {item.title || 'Empty'}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-pressed={Boolean(file)}
                      onClick={() => picker.current?.click()}
                    >
                      <span className={styles.plain} aria-hidden="true">
                        <FileUp />
                      </span>
                      {file?.name ?? 'A T3X file'}
                    </button>
                    <input
                      ref={picker}
                      type="file"
                      accept=".t3x"
                      aria-label="Choose a T3X file"
                      hidden
                      onChange={(event) => {
                        const [picked] = event.target.files ?? [];
                        event.target.value = '';
                        if (!picked) return;
                        setExample(EMPTY);
                        setFile(picked);
                      }}
                    />
                    <Link href="/explore">
                      <span className={styles.plain} aria-hidden="true">
                        <Ellipsis />
                      </span>
                      More in Discover
                    </Link>
                  </fieldset>
                )}
              </NewProjectForm>
            </div>
            <aside className={styles.preview} aria-label="Your new project">
              <header>
                <RepositoryMark name={name} />
                <div>
                  <strong>{name || '…'}</strong>
                  <span>
                    {form.visibility === 'public' ? 'Everyone can read it' : 'Only you can see it'}
                  </span>
                </div>
              </header>
              {!chosen ? (
                <div className={styles.blank}>
                  {file ? (
                    <>
                      <strong>Everything in the file</strong>
                      <p>
                        All commits with their authors, branches, schemas, sources and files. Nobody
                        who had access to the old project gets access to this one.
                      </p>
                    </>
                  ) : returnTo ? (
                    <p>It opens your Schema next, so you can add it.</p>
                  ) : (
                    <>
                      <strong>Chat, or add your files</strong>
                      <p>
                        Bring a folder of YAML or JSON files, or describe what you want to keep. No
                        Schema is needed to begin.
                      </p>
                    </>
                  )}
                </div>
              ) : read.loading ? (
                <output className={styles.note}>Opening the example…</output>
              ) : failed ? (
                <div role="alert" className={styles.blank}>
                  <p>{read.error ?? 'This example is not available right now.'}</p>
                  <Button type="button" size="sm" variant="outline" onClick={read.retry}>
                    Try again
                  </Button>
                </div>
              ) : content?.trees.length ? (
                <ProjectContents content={content} empty={!form.withContent} />
              ) : (
                <p className={styles.note}>The structure, with nothing filled in.</p>
              )}
            </aside>
          </div>
        </main>
      </div>
    </div>
  );
}
