'use client';

import type { PublicRepository } from '@t3x-dev/api-client';
import type { ReactNode } from 'react';
import { ItemList, ItemRow, PageTitle } from '@/components/page/PageLayout';
import { SchemaDefinitionReader } from '@/components/schemas/SchemaDefinitionReader';
import { commitTitle } from '@/domain/format/formatters';
import type { PublicRepositoryView } from '@/domain/project/publicRepository';
import styles from './PublicRepositoryPage.module.css';
import { PublicStateTab } from './PublicStateTab';

export const TABS: { view: PublicRepositoryView; label: string; suffix: string }[] = [
  { view: 'state', label: 'State', suffix: '' },
  { view: 'schemas', label: 'Schema', suffix: '/schemas' },
  { view: 'history', label: 'History', suffix: '/history' },
];

function Page({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section data-page-scroll className={styles.scroll} aria-label={label}>
      <div className={styles.page}>{children}</div>
    </section>
  );
}

export function PublicRepositoryViews({
  data,
  view,
  preview = false,
}: {
  data: PublicRepository;
  view: PublicRepositoryView;
  preview?: boolean;
}) {
  if (!data.values || view === 'state') return <PublicStateTab data={data} preview={preview} />;
  const { schema, commits, moreCommits } = data.values;
  if (view === 'schemas')
    return (
      <Page label="Schema">
        <PageTitle title={schema?.name || 'Schema'} />
        {schema ? (
          <SchemaDefinitionReader
            definition={schema.definition}
            version={schema.version || 'main'}
            audience={preview ? 'preview' : 'public'}
            sourceLabel="Public Schema definition"
          />
        ) : (
          <p className={styles.empty}>No public Schema</p>
        )}
      </Page>
    );
  return (
    <Page label="History">
      <PageTitle title="History" />
      {commits.length ? (
        <>
          <p className={styles.scope}>
            {moreCommits ? 'Latest 30 commits on main' : 'Recent commit summaries on main'}
          </p>
          <ItemList label="Commits" columns={['Commit', 'Changes', 'By', '', 'Time']}>
            {commits.map((commit) => (
              <ItemRow
                key={commit.hash}
                name={commitTitle(commit.message, commit.operations)}
                value={`${commit.operations} change${commit.operations === 1 ? '' : 's'}`}
                who={commit.who ?? undefined}
                time={commit.at}
              />
            ))}
          </ItemList>
        </>
      ) : (
        <p className={styles.empty}>No commits yet</p>
      )}
    </Page>
  );
}
