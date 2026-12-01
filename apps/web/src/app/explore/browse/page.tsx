import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ExploreRoute } from '../ExploreRoute';
import Loading from './loading';

export const metadata: Metadata = { title: 'Browse · Explore · T3X' };

export default function BrowsePage() {
  return (
    <Suspense fallback={<Loading />}>
      <ExploreRoute pageView="browse" />
    </Suspense>
  );
}
