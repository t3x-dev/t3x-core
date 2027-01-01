import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ExploreRoute } from './ExploreRoute';

export const metadata: Metadata = { title: 'Discover · T3X' };

export default function ExplorePage() {
  return (
    <Suspense fallback={<p>Loading Explore…</p>}>
      <ExploreRoute />
    </Suspense>
  );
}
