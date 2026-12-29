'use client';
import type { SchemaCatalogItem } from '@t3x-dev/api-client';
import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  exploreContentPath,
  exploreListHref,
  exploreReleasePath,
  templateProjectPath,
} from '@/domain/project/exploreLocation';
import { useContentCatalog } from '@/hooks/explore/useContentSnapshot';
import { useSchemaCatalog } from '@/hooks/schemas/useSchemaCatalog';
import styles from './PublicProjectWorks.module.css';

export function publicReleaseHref(item: SchemaCatalogItem) {
  return (
    templateProjectPath(item.identity) ??
    exploreReleasePath(item.identity.canonicalName, item.release.version) ??
    exploreListHref(
      new URLSearchParams({
        schemaView: 'release',
        catalogName: item.identity.canonicalName,
        catalogVersion: item.release.version,
        catalogHash: item.release.hash,
      })
    )
  );
}

type WorkPage = {
  data?: { items: unknown[]; has_more: boolean };
  loading: boolean;
  error?: string;
  retry: () => void;
  morePending: boolean;
  loadMore: () => Promise<void>;
};

/** Nothing published is not news. Only a list, or a failure to read it, is shown. */
const hasWorks = (page: WorkPage) => !!page.error || !!page.data?.items.length;

function WorksSection({
  id,
  title,
  page,
  children,
}: {
  id: string;
  title: string;
  page: WorkPage;
  children: ReactNode;
}) {
  if (!hasWorks(page)) return null;
  return (
    <section aria-label={title} className={styles.section} id={id}>
      <h3>{title}</h3>
      {page.data && page.data.items.length > 0 && <ul>{children}</ul>}
      {page.error && (
        <div role="alert" className={styles.error}>
          {page.error}
          <button
            type="button"
            onClick={page.data ? page.loadMore : page.retry}
            disabled={page.morePending}
          >
            Try again
          </button>
        </div>
      )}
      {page.data?.has_more && !page.error && (
        <button type="button" onClick={page.loadMore} disabled={page.morePending}>
          {page.morePending ? 'Loading…' : 'Load more'}
        </button>
      )}
    </section>
  );
}

function WorkLink({
  href,
  name,
  detail,
  summary,
}: {
  href: string;
  name: string;
  detail: string;
  summary?: string | null;
}) {
  return (
    <li>
      <Link href={href} className={styles.link} aria-label={`${name} ${detail}`}>
        <span className={styles.name}>{name}</span>
        <span className={styles.meta}>{detail}</span>
        {summary && <span className={styles.summary}>{summary}</span>}
        <ArrowUpRight size={15} aria-hidden />
      </Link>
    </li>
  );
}

/** The first page of Schemas that this project published for everyone. */
export function usePublishedSchemas(projectId: string) {
  return useSchemaCatalog(
    null,
    new URLSearchParams({ publicSourceProjectId: projectId, limit: '6' }).toString(),
    true,
    'guest'
  );
}

export function PublicProjectWorks({ projectId }: { projectId: string }) {
  const schemas = usePublishedSchemas(projectId);
  const content = useContentCatalog(new URLSearchParams({ projectId, limit: '6' }).toString());
  if (!hasWorks(schemas) && !hasWorks(content)) return null;
  return (
    <section className={styles.works} aria-label="Published works">
      <h2>Published works</h2>
      <div className={styles.groups}>
        <WorksSection id="schema-versions" title="Schema versions" page={schemas}>
          {schemas.data?.items.map((item) => (
            <WorkLink
              key={item.release.artifactVersionId}
              href={publicReleaseHref(item)}
              name={item.identity.displayName || item.identity.canonicalName}
              detail={item.release.version}
              summary={item.identity.description}
            />
          ))}
        </WorksSection>
        <WorksSection id="content-snapshots" title="Content snapshots" page={content}>
          {content.data?.items.map((item) => (
            <WorkLink
              key={item.snapshotId}
              href={exploreContentPath(item.snapshotId)}
              name={item.title}
              detail={item.publishedAt.slice(0, 10)}
              summary={item.summary}
            />
          ))}
        </WorksSection>
      </div>
    </section>
  );
}
