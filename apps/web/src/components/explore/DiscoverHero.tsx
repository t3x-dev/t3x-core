'use client';
import type { PublicProject } from '@t3x-dev/api-client';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useMemo, useState } from 'react';
import { fieldsLabel } from '@/components/catalog/CatalogCard';
import { ProjectCover } from '@/components/catalog/ProjectCover';
import { commitTitle } from '@/domain/format/formatters';
import { sectionName, valueText } from '@/domain/format/valueText';
import { publicRepositoryRoute } from '@/domain/project/publicRepository';
import { type StateTreeContent, semanticContentToPlain } from '@/domain/project/stateViewModel';
import { usePublicRepository } from '@/hooks/explore/useExploreData';
import type { Project } from '@/types/api';
import styles from './DiscoverPage.module.css';

const VALUES_SHOWN = 3;

function Hero({
  href,
  title,
  seed,
  fields,
  facts,
  children,
}: {
  href: string;
  title: string;
  seed: string;
  fields?: number | null;
  facts: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.hero} aria-label="Start here">
      <div className={styles.words}>{children}</div>
      <Link href={href} className={styles.art} draggable={false} prefetch={false}>
        <ProjectCover seed={seed} fields={fields} width={760} height={500} />
        <span className={styles.peek}>
          <strong>{title}</strong>
          {facts}
        </span>
      </Link>
    </section>
  );
}

/** A project that keeps everything in one document shows what is inside it. */
function topValues(plain: Record<string, unknown>) {
  const entries = Object.entries(plain);
  const only = entries.length === 1 ? entries[0]![1] : undefined;
  const inner =
    only && typeof only === 'object' && !Array.isArray(only) ? Object.entries(only) : [];
  return (inner.length ? inner : entries).slice(0, VALUES_SHOWN);
}

/** What the project really holds, or its description when the owner shares no values. */
function PublicFacts({ project }: { project: PublicProject }) {
  const route = project.path ? publicRepositoryRoute(project.path) : null;
  const { data } = usePublicRepository(
    route?.owner ?? '',
    route?.name ?? '',
    !!route && project.fields !== null
  );
  const content = data?.values?.content as StateTreeContent | null | undefined;
  const values = useMemo(
    () => (content ? topValues(semanticContentToPlain(content)) : []),
    [content]
  );
  return values.length ? (
    <span className={styles.values}>
      {values.map(([key, value]) => {
        const name = sectionName(key, value);
        return (
          <span key={key}>
            <span>{name}</span> <span>{valueText(value, name)}</span>
          </span>
        );
      })}
    </span>
  ) : (
    <span className={styles.about}>
      {project.description?.trim() ||
        [project.namespace, project.fields !== null && fieldsLabel(project.fields)]
          .filter(Boolean)
          .join(' · ')}
    </span>
  );
}

/** A visitor sees a real project before anything else. */
export function VisitorHero({
  projects,
  picks,
}: {
  projects: PublicProject[];
  picks: ReadonlyMap<string, { reason: string; editor: string }>;
}) {
  const [index, setIndex] = useState(0);
  const project = projects[index % projects.length];
  if (!project?.path) return null;
  const pick = picks.get(project.projectId);
  return (
    <Hero
      href={project.path}
      title={project.name}
      seed={project.path}
      fields={project.fields}
      facts={<PublicFacts key={project.projectId} project={project} />}
    >
      <h1>See how good work is put together</h1>
      <p>
        {pick
          ? `${pick.reason} Picked by ${pick.editor}.`
          : 'Open real projects, read every value and use their structure for your own.'}
      </p>
      <div className={styles.actions}>
        <Link href={project.path} className={styles.main} draggable={false} prefetch={false}>
          Open {project.name} <ArrowRight aria-hidden="true" size={16} />
        </Link>
        {projects.length > 1 && (
          <button type="button" className={styles.quiet} onClick={() => setIndex(index + 1)}>
            Show another
          </button>
        )}
      </div>
    </Hero>
  );
}

/** A member goes on where they stopped. */
export function MemberHero({ project, name }: { project: Project; name?: string }) {
  if (!project.canonical_path) return null;
  return (
    <Hero
      href={project.canonical_path}
      title={project.name}
      seed={project.canonical_path}
      fields={project.fields_count}
      facts={
        <span className={styles.about}>
          {project.last_change
            ? commitTitle(project.last_change.message).split('\n')[0]
            : 'No changes yet'}
        </span>
      }
    >
      <h1>Welcome back{name ? `, ${name}` : ''}</h1>
      <p>Go on where you left off.</p>
      <div className={styles.actions}>
        <Link
          href={project.canonical_path}
          className={styles.main}
          draggable={false}
          prefetch={false}
        >
          Open {project.name} <ArrowRight aria-hidden="true" size={16} />
        </Link>
      </div>
    </Hero>
  );
}
