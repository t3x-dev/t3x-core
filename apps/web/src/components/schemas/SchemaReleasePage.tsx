'use client';
import type { ExploreSchemaRelease, SchemaCatalogItem } from '@t3x-dev/api-client';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { StateAuthorReadme } from '@/components/project/StateAuthorReadme';
import { AddToStudio } from '@/components/schemas/AddToStudio';
import { CatalogLogo } from '@/components/schemas/CatalogLogo';
import { SchemaDefinitionReader } from '@/components/schemas/SchemaDefinitionReader';
import { UseTemplate } from '@/components/schemas/UseTemplate';
import { Button } from '@/components/ui/button';
import { accountAccessHref } from '@/domain/authCallback';
import type { ExploreViewer } from '@/domain/exploreViewer';
import {
  exploreContentPath,
  exploreProjectHref,
  exploreTagHref,
} from '@/domain/project/exploreLocation';
import { useSchemaIntroduction } from '@/hooks/schemas/useSchemaCatalog';
import { useLibraryProject } from '@/hooks/schemas/useSchemaLibrary';
import styles from './SchemaReleasePage.module.css';

export function SchemaReleasePage({
  release,
  viewer,
  loading,
  error,
  projectId,
  returnTo,
  targetProjectId,
  workspaceId,
  branch,
  onBack,
  backLabel,
  versions = [],
  onVersionChange,
  versionsLoading,
  versionsError,
  onVersionsRetry,
  hasMoreVersions,
  onMoreVersions,
}: {
  release?: ExploreSchemaRelease;
  viewer: ExploreViewer;
  loading: boolean;
  error?: string;
  projectId: string | null;
  targetProjectId?: string;
  workspaceId?: string;
  branch?: string;
  returnTo: string;
  onBack: () => void;
  backLabel?: string;
  versions?: Array<{ version: string; hash: string }>;
  onVersionChange?: (version: string) => void;
  versionsLoading?: boolean;
  versionsError?: string;
  onVersionsRetry?: () => void;
  hasMoreVersions?: boolean;
  onMoreVersions?: () => void;
}) {
  return (
    <div className={styles.root}>
      <header className={styles.topbar}>
        <button className={styles.back} onClick={onBack} type="button">
          <ArrowLeft aria-hidden="true" className="size-4" />
          {backLabel ?? (projectId ? 'Browse schemas' : 'Back to Explore')}
        </button>
      </header>
      <div data-page-scroll className={styles.scroll}>
        {loading && !release ? <output className={styles.feedback}>Loading schema…</output> : null}
        {error && !release ? (
          <p className={styles.feedback} role="alert">
            {error}
          </p>
        ) : null}
        {release ? (
          <ReleaseReading
            release={release}
            viewer={viewer}
            onAdded={onBack}
            projectId={projectId}
            returnTo={returnTo}
            targetProjectId={targetProjectId}
            workspaceId={workspaceId}
            branch={branch}
            versions={versions}
            onVersionChange={onVersionChange}
            versionsLoading={versionsLoading}
            versionsError={versionsError}
            onVersionsRetry={onVersionsRetry}
            hasMoreVersions={hasMoreVersions}
            onMoreVersions={onMoreVersions}
          />
        ) : null}
      </div>
    </div>
  );
}

function ReleaseReading({
  release,
  viewer,
  onAdded,
  projectId,
  returnTo,
  targetProjectId,
  workspaceId,
  branch,
  versions,
  onVersionChange,
  versionsLoading,
  versionsError,
  onVersionsRetry,
  hasMoreVersions,
  onMoreVersions,
}: {
  release: ExploreSchemaRelease;
  viewer: ExploreViewer;
  onAdded: () => void;
  projectId: string | null;
  targetProjectId?: string;
  workspaceId?: string;
  branch?: string;
  versions: Array<{ version: string; hash: string }>;
  onVersionChange?: (version: string) => void;
  versionsLoading?: boolean;
  versionsError?: string;
  onVersionsRetry?: () => void;
  hasMoreVersions?: boolean;
  onMoreVersions?: () => void;
  returnTo: string;
}) {
  const { item, manifest } = release;
  const name = item.identity.displayName || item.identity.canonicalName;
  const destinationProjectId = projectId ?? targetProjectId;
  const importTarget =
    destinationProjectId && workspaceId && branch
      ? { projectId: destinationProjectId, workspaceId, branch }
      : undefined;
  const target = useLibraryProject(viewer === 'member' ? importTarget?.projectId : undefined);
  const reference = viewer === 'member' ? item.presentationRef : null;
  const intro = useSchemaIntroduction(reference);
  const readme = release.readme ? stripLeadingTitle(release.readme, name) : undefined;
  const nodes = readDefinitionNodes(manifest, item.definition.nodes ?? []);
  const examples = readExamples(manifest.starter, nodes);
  const definition = asRecord(manifest.schema) ?? asRecord(manifest.contribution) ?? { nodes: {} };
  const releaseNotes = asRecord(manifest.registry)?.releaseNotes;
  const tags = item.identity.tags.filter((tag) => !tag.startsWith('ecosystem:'));
  const ecosystem = item.identity.tags
    .find((tag) => tag.startsWith('ecosystem:'))
    ?.replace('ecosystem:', '');
  return (
    <div className={styles.layout} data-page-frame>
      <article className={styles.article}>
        <header className={styles.hero}>
          <CatalogLogo
            item={item}
            size={importTarget ? 'library' : 'hero'}
            loadPresentation={viewer === 'member'}
          />
          <div>
            <div className={styles.kicker}>
              <span className={`${styles.pill} ${styles.pillAccent}`}>
                {item.identity.visibility}
              </span>
              <span className={styles.pill}>{item.release.kind}</span>
              {item.license ? <span className={styles.pill}>{item.license}</span> : null}
              {ecosystem ? <span className={styles.pill}>{ecosystem}</span> : null}
            </div>
            <h1 className={styles.title}>{name}</h1>
            <p className={styles.subtitle}>
              {item.identity.canonicalName} · {item.release.version} ·{' '}
              {item.identity.publisher ?? 'Publisher unavailable'}
            </p>
            {item.identity.description ? (
              <p className={styles.description}>{item.identity.description}</p>
            ) : null}
            {onVersionChange ? (
              <div className={styles.versionPicker}>
                <label htmlFor="schema-release-version">Version</label>
                <select
                  id="schema-release-version"
                  onChange={(event) => onVersionChange(event.target.value)}
                  value={item.release.version}
                >
                  {!versions.some((version) => version.version === item.release.version) ? (
                    <option value={item.release.version}>{item.release.version}</option>
                  ) : null}
                  {versions.map((version) => (
                    <option key={`${version.version}:${version.hash}`} value={version.version}>
                      {version.version}
                    </option>
                  ))}
                </select>
                {versionsLoading ? <span>Loading versions…</span> : null}
                {versionsError ? (
                  <button onClick={onVersionsRetry} type="button">
                    Retry versions
                  </button>
                ) : null}
                {hasMoreVersions ? (
                  <button onClick={onMoreVersions} type="button">
                    More versions
                  </button>
                ) : null}
              </div>
            ) : null}
            {tags.length ? (
              <div className={styles.tags}>
                {tags.map((tag) =>
                  item.identity.ownerProjectId ? (
                    <span className={styles.tag} key={tag}>
                      {tag}
                    </span>
                  ) : (
                    <Link className={styles.tag} href={exploreTagHref('schemas', tag)} key={tag}>
                      {tag}
                    </Link>
                  )
                )}
              </div>
            ) : null}
          </div>
        </header>

        {intro.loading ? <output className={styles.lede}>Loading release reading…</output> : null}
        {intro.error ? (
          <p role="alert" className={styles.lede}>
            {intro.error}
          </p>
        ) : null}

        {intro.data ? (
          <section className={styles.section}>
            <h2>About</h2>
            <StateAuthorReadme author={intro.data.document} embedded />
          </section>
        ) : readme ? (
          <section className={styles.section}>
            <h2>About</h2>
            <StateAuthorReadme author={{ readme, resources: [] }} embedded />
          </section>
        ) : null}

        {typeof releaseNotes === 'string' && releaseNotes.trim() ? (
          <section className={styles.section} aria-label="Release notes">
            <h2>Release notes</h2>
            <p className={styles.lede}>{releaseNotes}</p>
          </section>
        ) : null}

        <SchemaDefinitionReader
          definition={definition}
          key={item.release.hash}
          version={item.release.version}
        />

        {examples.length ? (
          <section className={styles.section} aria-label="Example">
            <div>
              <h2>Example</h2>
              <p className={styles.lede}>A published starter, shown as reviewable values.</p>
            </div>
            {examples.map((group) => (
              <div className={styles.exampleGrid} key={group.title}>
                {group.items.map((example) => (
                  <article className={styles.exampleCard} key={`${group.title}:${example.name}`}>
                    <header>
                      <strong>{example.name}</strong>
                      <em>{group.title}</em>
                    </header>
                    <dl>
                      {example.fields.map((field) => (
                        <div key={field.label}>
                          <dt>{field.label}</dt>
                          <dd>{field.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </article>
                ))}
              </div>
            ))}
          </section>
        ) : null}

        {release.contentCases?.length ? (
          <section className={styles.section} aria-label="Public Content examples">
            <h2>Public Content using this version</h2>
            {release.contentCases?.map((example) => (
              <div className={styles.exampleCard} key={example.snapshotId}>
                <Link href={exploreContentPath(example.snapshotId)}>{example.title}</Link>
                <p className={styles.lede}>{example.summary}</p>
                {example.sourceProject ? (
                  <Link href={exploreProjectHref(example.sourceProject.projectId)}>
                    Source repository · {example.sourceProject.name}
                  </Link>
                ) : null}
              </div>
            ))}
          </section>
        ) : null}
      </article>

      <aside className={styles.aside}>
        {!importTarget && viewer === 'member' && !item.identity.ownerProjectId ? (
          <section className={styles.panel} aria-label="Start a project">
            <h2>Start a project</h2>
            <p>Your own copy with its own history. The original stays as it is.</p>
            <UseTemplate
              key={item.release.hash}
              title={name}
              template={{
                name: item.identity.canonicalName,
                version: item.release.version,
                hash: item.release.hash,
              }}
              hasExample={asRecord(manifest.starter) !== undefined}
            />
          </section>
        ) : null}
        <section className={styles.panel}>
          <h2>{importTarget ? 'Import to Workspace' : 'Use this schema'}</h2>
          <p>
            {importTarget ? (
              <>
                Add {item.release.version} to{' '}
                <strong>
                  {target.data?.name || 'this repository'} / {importTarget.branch}
                </strong>
                . Nothing changes until you review it.
              </>
            ) : (
              'Add this version to your schema. Nothing changes until you review it.'
            )}
          </p>
          {viewer === 'guest' ? (
            <Button asChild>
              <Link href={accountAccessHref('login', returnTo)}>Sign in to use this schema</Link>
            </Button>
          ) : (
            <AddToStudio
              key={JSON.stringify([
                importTarget,
                item.identity.ownerProjectId,
                item.release.hash,
                item.identity.canonicalName,
                item.release.version,
              ])}
              importTarget={importTarget}
              secondary={!importTarget && !item.identity.ownerProjectId}
              layout="sheet"
              returnTo={returnTo}
              defaultWorkspaceId={workspaceId}
              branch={branch}
              requireSelection={!projectId}
              onAdded={onAdded}
              defaultProjectId={projectId ?? targetProjectId ?? ''}
              title={name}
              kind={item.release.kind}
              source={{
                ...(item.identity.ownerProjectId
                  ? { sourceProjectId: item.identity.ownerProjectId }
                  : {}),
                canonicalName: item.identity.canonicalName,
                version: item.release.version,
                expectedHash: item.release.hash,
              }}
            />
          )}
        </section>
        <section className={styles.panel}>
          <h2>Release</h2>
          <dl className={styles.meta}>
            <div>
              <dt>Version</dt>
              <dd>{item.release.version}</dd>
            </div>
            <div>
              <dt>Publisher</dt>
              <dd>{item.identity.publisher ?? 'Publisher unavailable'}</dd>
            </div>
            <div>
              <dt>Definition</dt>
              <dd>
                {item.release.kind} · {item.definition.pathCount} paths
              </dd>
            </div>
            <div>
              <dt>License</dt>
              <dd>{item.license ?? 'Not declared'}</dd>
            </div>
            {viewer === 'member' && (
              <div>
                <dt>Source hash</dt>
                <dd>
                  <details>
                    <summary className="cursor-pointer text-[var(--text-secondary)]">
                      Exact source
                    </summary>
                    <p className="mt-2 break-all font-mono text-xs font-normal">
                      {item.release.hash}
                    </p>
                  </details>
                </dd>
              </div>
            )}
          </dl>
          {reference ? (
            <Link
              className={styles.introLink}
              href={`/project/${encodeURIComponent(reference.projectId)}?${new URLSearchParams({ view: 'overview', commit: reference.commitDigest, returnTo, schemaRelease: item.identity.canonicalName, schemaVersion: item.release.version, schemaHash: item.release.hash, studioTarget: projectId ?? targetProjectId ?? '' }).toString()}`}
            >
              Project introduction
            </Link>
          ) : null}
        </section>
      </aside>
    </div>
  );
}

type SlotView = { name: string; type: string; required: boolean; enumValues?: string[] };
type NodeView = { path: string; required: boolean; repeated: boolean; slots: SlotView[] };
type ExampleGroup = {
  title: string;
  items: Array<{ name: string; fields: Array<{ label: string; value: string }> }>;
};

function readDefinitionNodes(
  manifest: Record<string, unknown> | undefined,
  fallback: SchemaCatalogItem['definition']['nodes']
): NodeView[] {
  const contribution = asRecord(manifest?.contribution);
  const schema = asRecord(manifest?.schema);
  const nodes = asRecord(contribution?.nodes) ?? asRecord(schema?.nodes);
  if (nodes) {
    return Object.entries(nodes).map(([path, value]) => {
      const node = asRecord(value) ?? {};
      const slots = asRecord(node.slots) ?? {};
      const requiredSlots = asStringList(node.requiredSlots);
      return {
        path,
        required: node.required === true,
        repeated: node.repeated === true,
        slots: Object.entries(slots).map(([name, slot]) => {
          const spec = asRecord(slot) ?? {};
          return {
            name,
            type: typeof spec.type === 'string' ? spec.type : 'value',
            required: requiredSlots.includes(name),
            enumValues: asStringList(spec.enum),
          };
        }),
      };
    });
  }
  return fallback.map((node) => ({
    path: node.path.split('/').at(-1) || node.path,
    required: false,
    repeated: false,
    slots: node.slots.map((name) => ({ name, type: 'value', required: false })),
  }));
}

function readExamples(starter: unknown, nodes: NodeView[]): ExampleGroup[] {
  const record = asRecord(starter);
  if (!record) return [];
  return Object.entries(record).map(([key, value]) => {
    const node = nodes.find((item) => item.path === key);
    if (node?.repeated && isNamedMap(value)) {
      return {
        title: key,
        items: Object.entries(asRecord(value) ?? {}).map(([name, instance]) => ({
          name,
          fields: flattenFields(instance),
        })),
      };
    }
    return { title: key, items: [{ name: key, fields: flattenFields(value) }] };
  });
}

function flattenFields(value: unknown): Array<{ label: string; value: string }> {
  const record = asRecord(value);
  if (!record) return [{ label: 'value', value: formatValue(value) }];
  return Object.entries(record).map(([label, field]) => ({ label, value: formatValue(field) }));
}

function isNamedMap(value: unknown): boolean {
  const record = asRecord(value);
  if (!record) return false;
  const values = Object.values(record);
  return values.length > 0 && values.every((item) => !!asRecord(item));
}

function formatValue(value: unknown): string {
  if (value == null) return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) return value.map((item) => formatValue(item)).join(', ');
  return JSON.stringify(value);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function stripLeadingTitle(readme: string, title: string): string {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return readme.replace(new RegExp(`^#\\s+${escaped}\\s*\\n+`, 'i'), '').trim();
}
