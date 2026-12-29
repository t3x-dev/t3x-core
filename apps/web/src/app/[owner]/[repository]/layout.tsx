import { headers } from 'next/headers';
import { type ReactNode, Suspense } from 'react';
import { PublicRepositoryPage } from '@/components/project/PublicRepositoryPage';
import { RepositoryUnavailable } from '@/components/project/RepositoryUnavailable';
import { PUBLIC_REPOSITORY_HEADER } from '@/domain/project/publicRepository';
import { loadSchemaDocument } from '@/server/schemaDocument';
import RepositoryLayoutClient from './RepositoryLayoutClient';

async function RepositoryDocument({
  params,
  children,
}: {
  params: Promise<{ owner: string; repository: string }>;
  children: ReactNode;
}) {
  const { owner, repository } = await params;
  const requested = await headers();
  if (requested.has(PUBLIC_REPOSITORY_HEADER))
    return <PublicRepositoryPage viewer="guest" unavailable={<RepositoryUnavailable guest />} />;
  const startup = loadSchemaDocument(requested, owner, repository);
  return <RepositoryLayoutClient startup={startup}>{children}</RepositoryLayoutClient>;
}

export default function RepositoryLayout(props: Parameters<typeof RepositoryDocument>[0]) {
  return (
    <Suspense fallback={null}>
      <RepositoryDocument {...props} />
    </Suspense>
  );
}
