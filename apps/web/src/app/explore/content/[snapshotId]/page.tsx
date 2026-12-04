import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ExploreRoute } from '../../ExploreRoute';

export const metadata: Metadata = { title: 'Content snapshot · Explore · T3X' };
export default async function ContentSnapshotPage({
  params,
}: {
  params: Promise<{ snapshotId: string }>;
}) {
  const { snapshotId } = await params;
  if (!/^[a-zA-Z0-9_-]+$/.test(snapshotId)) notFound();
  return (
    <Suspense fallback={<p>Loading snapshot…</p>}>
      <ExploreRoute snapshotId={snapshotId} />
    </Suspense>
  );
}
