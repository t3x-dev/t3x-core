// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectSchemasTab } from '@/components/project/ProjectSchemasTab';

const mocks = vi.hoisted(() => ({
  query: 'tab=schemas',
}));

vi.mock('@/hooks/schemas/useSchemaCatalog', () => ({
  useSchemaCatalog: () => ({ data: { items: [], has_more: false }, loading: false }),
  useSchemaCollections: () => [],
  useSchemaIntroduction: () => ({ loading: false }),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/t3x-dev/test-project/workspaces',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(mocks.query),
}));

vi.mock('@/hooks/workspaces/useProjectWorkspaces', () => ({
  useProjectWorkspaces: () => ({
    workspaces: [],
    loading: false,
    error: null,
    refresh: vi.fn(),
    revalidate: vi.fn(),
  }),
}));

describe('project foundation previews', () => {
  beforeEach(() => {
    mocks.query = 'tab=schemas';
  });

  it('opens Schema in reading mode until editing is requested', () => {
    mocks.query = 'tab=schemas';
    render(<ProjectSchemasTab projectId="proj_other" />);
    expect(screen.getByRole('heading', { name: 'Schema' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Schema' })).toBeNull();
  });

  it('opens the schema editor without applying a definition', () => {
    mocks.query = 'tab=schemas&schemaMode=edit';
    render(<ProjectSchemasTab projectId="proj_other" />);

    expect(screen.getByRole('region', { name: 'Schema' })).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });
});
