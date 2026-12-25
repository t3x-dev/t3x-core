import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { RepositoryPreview } from './RepositoryPreview';

export const metadata: Metadata = { title: '仓库目录设计预览 · T3X' };

export default function RepositoryPreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return (
    <Suspense>
      <RepositoryPreview />
    </Suspense>
  );
}
