import type { PublicProject } from '@t3x-dev/api-client';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { T3XArt } from '@/components/art/T3XArt';
import { commitTitle } from '@/domain/format/formatters';
import type { Project } from '@/types/api';
import styles from './DiscoverPage.module.css';

function Hero({
  title,
  text,
  open,
}: {
  title: string;
  text: string;
  open?: { href: string; name: string };
}) {
  return (
    <section className={styles.hero} aria-label="Start here">
      <T3XArt />
      <div className={styles.words}>
        <h1>{title}</h1>
        <p>{text}</p>
        {open && (
          <Link href={open.href} className={styles.main} draggable={false} prefetch={false}>
            Open {open.name} <ArrowRight aria-hidden="true" size={16} />
          </Link>
        )}
      </div>
    </section>
  );
}

/** A visitor can open a real project at once. */
export function VisitorHero({
  project,
  pick,
}: {
  project?: PublicProject;
  pick?: { reason: string; editor: string };
}) {
  return (
    <Hero
      title="See how good work is put together"
      text={
        pick
          ? `${pick.reason} Picked by ${pick.editor}.`
          : 'Open real projects, read every value and use their structure for your own.'
      }
      open={project?.path ? { href: project.path, name: project.name } : undefined}
    />
  );
}

/** A member goes on where they stopped. */
export function MemberHero({ project, name }: { project: Project; name?: string }) {
  const change = project.last_change && commitTitle(project.last_change.message).split('\n')[0];
  return (
    <Hero
      title={`Welcome back${name ? `, ${name}` : ''}`}
      text={change ? `Last change: ${change}` : 'Go on where you left off.'}
      open={{ href: project.canonical_path!, name: project.name }}
    />
  );
}
