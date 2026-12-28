// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ProjectReview } from '@/domain/project/reviews';

const mocks = vi.hoisted(() => ({ commits: vi.fn(), reviews: vi.fn() }));
vi.mock('@/infrastructure/commits', () => ({ listCommits: mocks.commits }));
vi.mock('@/infrastructure/reviews', () => ({ getProjectReviews: mocks.reviews }));

import { useStateActivity } from '@/hooks/commits/useStateActivity';

const section = (key: string) => ({
  content: {
    trees: [{ key: 'document', slots: {}, children: [{ key, slots: {}, children: [] }] }],
  },
});
const review = (over: Partial<ProjectReview>): ProjectReview => ({
  id: 'r',
  kind: 'draft',
  number: '1',
  title: null,
  operation: null,
  status: 'waiting',
  blocked: false,
  change: null,
  branch: 'main',
  source_branch: null,
  workspace_id: null,
  actor_id: null,
  delegator_id: null,
  updated_at: '2026-12-28T00:00:00Z',
  ...over,
});

it('marks the sections of this branch that an open review changes, newest first', async () => {
  mocks.commits.mockResolvedValue([{ committed_at: '2026-12-28T00:00:00Z' }]);
  mocks.reviews.mockResolvedValue({
    reviews: [
      review({ blocked: true, change: { after: section('budget') } }),
      review({ status: 'approved', change: { after: section('budget') } }),
      review({ status: 'approved', change: { before: { title: 'Old' }, after: {} } }),
      review({ branch: 'other', change: { after: section('hotel') } }),
      review({ change: null }),
    ],
  });
  const { result } = renderHook(() => useStateActivity('state-activity-test', 'main', true));
  await waitFor(() => expect(result.current.sections.size).toBeGreaterThan(0));
  expect(result.current.sections.get('budget')).toBe('Blocked');
  expect(result.current.sections.get('title')).toBe('Ready');
  expect(result.current.sections.has('hotel')).toBe(false);
  expect(result.current.times).toEqual(['2026-12-28T00:00:00Z']);
});
