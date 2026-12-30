import type { SchemaCatalogItem } from '@t3x-dev/api-client';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { SchemaMark } from '@/components/icons/SchemaMark';
import { getProjectIdRepoPath, getProjectRepoPath } from '@/domain/project/repoPath';
import { libraryReturnParams } from '@/domain/schemas/schemaNavigation';
import { schemaLink } from '@/domain/schemas/schemaReading';
import { type LibraryScope, useLibraryProject } from '@/hooks/schemas/useSchemaLibrary';
import styles from './SchemaLibrary.module.css';

export function LibraryHeading({
  projectId,
  params,
  scope,
  onChange,
}: {
  projectId: string;
  params: URLSearchParams;
  scope: LibraryScope;
  onChange: (value: LibraryScope) => void;
}) {
  const project = useLibraryProject(projectId);
  const branch = params.get('branch') || 'main';
  const base = project.data ? getProjectRepoPath(project.data) : getProjectIdRepoPath(projectId);
  const back = libraryReturnParams(params);
  return (
    <>
      <div className={styles.heading}>
        <h1>Schema library</h1>
        <Link prefetch={false} href={schemaLink(base, branch, back)}>
          <ArrowLeft size={14} aria-hidden />
          {back.get('schemaMode') === 'read' ? 'Back to definition' : 'Back to editor'}
        </Link>
      </div>
      <div className={styles.toolbar}>
        <fieldset aria-label="Schema source">
          {(
            [
              ['all', 'All'],
              ['mine', 'My schemas'],
              ['official', 'Official'],
            ] as const
          ).map(([id, label]) => (
            <button type="button" key={id} aria-pressed={id === scope} onClick={() => onChange(id)}>
              {label}
            </button>
          ))}
        </fieldset>
        <span>
          {scope === 'mine' ? 'Published from' : 'Destination'} ·{' '}
          <strong>{project.data?.name || 'Current repository'}</strong>
          {scope !== 'mine' && ` / ${branch}`}
        </span>
      </div>
    </>
  );
}

export function LibraryRows({
  items,
  onOpen,
}: {
  items: SchemaCatalogItem[];
  onOpen: (item: SchemaCatalogItem) => void;
}) {
  return items.length ? (
    <div className={styles.list}>
      <div className={styles.columns} aria-hidden>
        <span>Definition</span>
        <span>Source</span>
        <span>Kind</span>
        <span>Version</span>
      </div>
      {items.map((item) => {
        const { identity, release } = item;
        const title = identity.displayName || identity.canonicalName;
        const id = `release-${encodeURIComponent(release.artifactVersionId)}`;
        return (
          <button
            className={styles.columns}
            type="button"
            key={release.artifactVersionId}
            data-browse-focus={`schema-open:${release.artifactVersionId}`}
            onClick={() => onOpen(item)}
            aria-label={`Explore ${title}`}
            aria-describedby={`${id}-title ${id}-source ${id}-kind ${id}-version`}
          >
            <span id={id + '-title'} className={styles.name}>
              <SchemaMark size={16} aria-hidden />
              <span>
                <strong>{title}</strong>
                {title !== identity.canonicalName && <small>{identity.canonicalName}</small>}
              </span>
            </span>
            <span id={id + '-source'}>
              <span className={styles.kind}>{identity.visibility}</span>
              {identity.publisher && <small>{identity.publisher}</small>}
            </span>
            <span id={id + '-kind'} className={styles.kind}>
              {release.kind}
            </span>
            <span id={id + '-version'} className={styles.version}>
              {release.version}
            </span>
            <ChevronRight size={15} aria-hidden />
          </button>
        );
      })}
    </div>
  ) : null;
}
