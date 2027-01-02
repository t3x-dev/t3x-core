// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StoryRule, useValueStory, ValueStory } from '@/components/changes/ValueStory';
import type { ChangeOrigin } from '@/domain/project/changeOrigin';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';

vi.mock('next/navigation', () => ({ usePathname: () => '/team/trip/reviews/7' }));
vi.mock('@/hooks/accounts/useActorLabel', () => ({
  useActorName: () => () => '@dana',
  useAppNames: () => [],
  usePerson: () => ({}),
}));
vi.mock('@/hooks/projects/useChangeOrigins', () => ({ useApproval: () => undefined }));
vi.mock('@/hooks/workspaces/useWorkspaceCommitChanges', () => ({
  useWorkspaceCommitChanges: () => ({ loading: false }),
}));
afterEach(cleanup);

const field = {
  kind: 'slot',
  path: 'day/plan',
  name: 'plan',
  required: true,
  definition: { type: 'array', items: { type: 'string' } },
} as unknown as SchemaFieldRow;

const originOf = (value: unknown, item?: string) =>
  ({
    kind: 'commit',
    place: { node: 'day', steps: ['plan'], item },
    value,
    merges: [],
    commit: {
      hash: 'sha256:a',
      parents: [],
      project_id: 'p',
      message: 'Plan',
      committed_at: '2026-12-28T01:00:00.000Z',
      author: { type: 'human', id: 'user:dana' },
    },
  }) as unknown as ChangeOrigin;

function Rule({ value, item }: { value: unknown; item?: string }) {
  const origin = originOf(value, item);
  const story = useValueStory({ projectId: 'p', rule: { field } }, origin);
  return <StoryRule story={story} value={story?.rule?.value} />;
}

it('says whether a whole list fits its rule', () => {
  render(<Rule value={['Breakfast', 'Temple']} />);
  expect(screen.getByText(/✓ Fits/)).toBeVisible();
});

it('holds the value of the draft against the rule, not the committed one', () => {
  const card = (drafted?: { after?: unknown }) => (
    <ValueStory
      projectId="p"
      rule={{ field }}
      origin={originOf(['Breakfast', 'Temple'])}
      drafted={drafted}
    />
  );
  const { rerender } = render(card());
  expect(screen.getByText(/✓ Fits/)).toBeVisible();
  rerender(card({ after: 5 }));
  expect(screen.getByText(/✕ Does not fit/)).toBeVisible();
  // A deleted value leaves nothing to check.
  rerender(card({ after: undefined }));
  expect(screen.queryByText(/✓ Fits|✕ Does not fit/)).toBeNull();
});

it('shows the rule without a verdict for one item of a list', () => {
  render(<Rule value="Breakfast" item={'"Breakfast"'} />);
  expect(screen.getByText(/List, required/)).toBeVisible();
  expect(screen.queryByText(/fit/i)).toBeNull();
});
