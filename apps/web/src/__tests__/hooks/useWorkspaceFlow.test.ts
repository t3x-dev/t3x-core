// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useWorkspaceFlow } from '@/hooks/workspaces/useWorkspaceFlow';
import type { WorkspaceCandidate } from '@/types/workspaces';

const mocks = vi.hoisted(() => ({
  branches: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
  save: vi.fn(),
}));
vi.mock('@/infrastructure/branches', () => ({
  createBranch: mocks.create,
  listBranches: mocks.branches,
}));
vi.mock('@/queries/workspaces', () => ({
  fetchProjectWorkspaces: mocks.list,
  saveWorkspaceDraft: mocks.save,
}));
const candidate = {
  id: 'source',
  projectId: 'p',
  targetBranch: 'main',
  revision: 3,
  sourceBundle: [],
  schemaBindings: [{ schemaHash: 'uncommitted-schema' }],
  yopsDraft: { id: 'draft', operations: [] },
} as unknown as WorkspaceCandidate;
beforeEach(() => {
  vi.resetAllMocks();
});

it('uses the atomic server-inherited Workspace rather than copying a mutable source Draft', async () => {
  const inherited = {
    id: 'workspace_branch:feature%2Fschema',
    targetBranch: 'feature/schema',
    schemaBindings: [{ schemaHash: 'exact-committed-schema' }],
  };
  mocks.list.mockResolvedValue([inherited]);
  const { result } = renderHook(() => useWorkspaceFlow());
  const next = await result.current.startNextIteration({
    candidate,
    createBranchFrom: 'main',
    parentCommitHash: 'committed',
    targetBranch: 'feature/schema',
  });
  expect(mocks.create).toHaveBeenCalledWith(
    'p',
    'feature/schema',
    'main',
    undefined,
    false,
    'committed'
  );
  expect(next.workspace).toBe(inherited);
  expect(mocks.save).not.toHaveBeenCalled();
});

it('does not overwrite or invent a Workspace if the post-create refresh fails', async () => {
  mocks.list.mockResolvedValue([]);
  const { result } = renderHook(() => useWorkspaceFlow());
  await expect(
    result.current.startNextIteration({
      candidate,
      createBranchFrom: 'main',
      parentCommitHash: 'committed',
      targetBranch: 'feature/schema',
    })
  ).rejects.toThrow('could not be loaded');
  expect(mocks.save).not.toHaveBeenCalled();
});

it('retains the existing same-branch continuation path without creating another branch', async () => {
  mocks.save.mockImplementation(async (_project, _id, workspace) => ({ workspace }));
  const { result } = renderHook(() => useWorkspaceFlow());
  const next = await result.current.startNextIteration({
    candidate,
    parentCommitHash: 'committed',
    targetBranch: 'main',
  });
  expect(mocks.create).not.toHaveBeenCalled();
  expect(next.workspace).toMatchObject({
    id: 'source',
    baseCommitHash: 'committed',
    targetBranch: 'main',
    schemaBindings: candidate.schemaBindings,
  });
});

it('continues the same verified legacy workspace at the new tip, and never overwrites an active draft', async () => {
  const old = { ...candidate, status: 'committed' as const, lastCommitHash: 'old' };
  const tip = { name: 'main', project_id: 'p', head_commit_hash: 'new' };
  mocks.branches.mockResolvedValue({ branches: [tip], limit: 10, offset: 0 });
  mocks.list.mockResolvedValue([old]);
  mocks.save.mockImplementation(async (_p, _ws, next) => ({ workspace: { ...next, revision: 4 } }));
  const { result } = renderHook(() => useWorkspaceFlow());
  const resume = () => result.current.continueAtHead(old, 'new', new AbortController().signal);
  expect(await resume()).toMatchObject({
    revision: 4,
    id: old.id,
    status: 'draft',
    baseCommitHash: 'new',
  });
  expect(mocks.save).toHaveBeenCalledWith(
    'p',
    old.id,
    expect.objectContaining({ revision: 3, baseCommitHash: 'new' })
  );
  mocks.list.mockResolvedValueOnce([old, { ...old, status: 'draft', id: 'other' }]);
  await expect(resume()).rejects.toThrow('existing draft');
  mocks.branches.mockResolvedValueOnce({
    branches: [{ ...tip, head_commit_hash: 'moved' }],
    limit: 10,
    offset: 0,
  });
  await expect(resume()).rejects.toThrow('branch has moved');
  expect(mocks.save).toHaveBeenCalledTimes(1);
});
