'use client';

import type { ContentSnapshotPublication } from '@t3x-dev/api-client';
import { canonicalJson, type YValue } from '@t3x-dev/yops';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { StateSemanticReader, StateValueReader } from '@/components/project/StateValueReader';
import { JsonBlock } from '@/components/shared/JsonView';
import {
  exploreListHref,
  exploreReleasePath,
  exploreTagHref,
} from '@/domain/project/exploreLocation';
import styles from './ContentReading.module.css';

export function ContentReading({
  publication,
  detail = false,
}: {
  publication: ContentSnapshotPublication;
  detail?: boolean;
}) {
  const Title = detail ? 'h1' : 'h2';
  const { title, summary, tags, publisher, schemaRelease, sourceProject } = publication;
  const [copyStatus, setCopyStatus] = useState('');
  // PostgreSQL may return JSON object keys in a different order than the preview.
  const body: ContentSnapshotPublication['body'] = useMemo(
    () => JSON.parse(canonicalJson(publication.body as YValue)),
    [publication.body]
  );
  const rawPayload = useMemo(
    () => JSON.stringify({ ...publication, body }, null, 2),
    [publication, body]
  );
  const schemaHref =
    schemaRelease &&
    (exploreReleasePath(schemaRelease.canonicalName, schemaRelease.version) ??
      exploreListHref(
        'browse',
        new URLSearchParams({
          schemaView: 'release',
          catalogName: schemaRelease.canonicalName,
          catalogVersion: schemaRelease.version,
          catalogHash: schemaRelease.artifactHash,
        })
      ));
  return (
    <article className={styles.reading}>
      <header>
        <Title>{title}</Title>
        <p>
          {detail ? 'Published by' : 'Publishing space'} {publisher.slug}
        </p>
        {summary && <p className={styles.summary}>{summary}</p>}
        {tags.length > 0 && (
          <ul aria-label="Tags" className={styles.tags}>
            {tags.map((tag) => (
              <li key={tag}>
                {detail ? <Link href={exploreTagHref('content', tag)}>{tag}</Link> : tag}
              </li>
            ))}
          </ul>
        )}
      </header>
      <section>
        <h3>Content</h3>
        {body.trees.length ? (
          <StateSemanticReader trees={body.trees} compact />
        ) : (
          <p>No content trees.</p>
        )}
      </section>
      {body.relations.length > 0 && (
        <section>
          <h3>Relations</h3>
          <StateValueReader value={body.relations} compact />
        </section>
      )}
      <section>
        <h3>Version information</h3>
        {schemaRelease && schemaHref ? (
          <p>
            Schema ·{' '}
            <Link href={schemaHref}>
              {schemaRelease.canonicalName} {schemaRelease.version}
            </Link>
          </p>
        ) : (
          <p>
            {
              {
                bound: 'This version used a Schema. A matching public release is unavailable.',
                unbound: 'This version had no Schema binding.',
                unknown: 'The Schema binding for this version could not be established.',
              }[publication.schemaStatus]
            }
          </p>
        )}
        {sourceProject && (
          <p>
            Public project ·{' '}
            <Link href={`/explore/browse?project=${encodeURIComponent(sourceProject.projectId)}`}>
              {sourceProject.name}
            </Link>
          </p>
        )}
        <details>
          <summary>Exact public payload</summary>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(rawPayload);
                setCopyStatus('Copied');
              } catch {
                setCopyStatus('Copy unavailable');
              }
            }}
          >
            Copy JSON
          </button>
          {copyStatus && <output>{copyStatus}</output>}
          <JsonBlock text={rawPayload} copy={false} />
        </details>
      </section>
    </article>
  );
}
