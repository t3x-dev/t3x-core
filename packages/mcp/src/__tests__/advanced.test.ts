import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  createProject: vi.fn(),
  createBranch: vi.fn(),
  createPin: vi.fn(),
  deletePin: vi.fn(),
  compareCommittedStates: vi.fn(),
}));
vi.mock('../backend.js', () => ({ getApiClient: () => api }));

import { adminHandler } from '../tools/advanced/admin.js';
import { diffHandler } from '../tools/advanced/diff.js';

afterEach(() => {
  vi.resetAllMocks();
});

const text = (result: { content: Array<{ text: string }> }) => result.content[0].text;

describe('t3x_diff handler', () => {
  it('needs base, target and project', async () => {
    for (const [args, missing] of [
      [{ source: 'sha256:a', target: 'sha256:b' }, '"base" is required'],
      [{ base: 'sha256:a', project_id: 'p' }, '"target" is required'],
      [{ base: 'sha256:a', target: 'sha256:b' }, '"project_id" is required'],
    ] as const) {
      const result = await diffHandler(args);
      expect(result.isError).toBe(true);
      expect(text(result)).toContain(missing);
    }
    expect(api.compareCommittedStates).not.toHaveBeenCalled();
  });

  it('compares two exact Commits of a project', async () => {
    const diff = { kind: 'document', changes: [] };
    api.compareCommittedStates.mockResolvedValue(diff);
    const result = await diffHandler({ base: 'sha256:a', target: 'sha256:b', project_id: 'p' });
    expect(api.compareCommittedStates).toHaveBeenCalledWith({
      base_commit_hash: 'sha256:a',
      target_commit_hash: 'sha256:b',
      project_id: 'p',
    });
    expect(JSON.parse(text(result))).toEqual(diff);
  });
});

describe('t3x_admin handler', () => {
  it.each([
    [{}, 'Missing or invalid "action"'],
    [{ action: 'create_project' }, '"name" is required'],
    [{ action: 'create_branch', name: 'feat' }, '"project_id" is required'],
    [{ action: 'create_branch', project_id: 'p' }, '"name" is required'],
    [{ action: 'create_branch', project_id: 'p', name: 'f', head_commit_hash: '' }, 'nonempty'],
    [{ action: 'create_pin', project_id: 'p', ref_id: 'conv' }, '"type" is required'],
    [{ action: 'create_pin', project_id: 'p', type: 'leaf', ref_id: 'x' }, 'Invalid pin type'],
    [{ action: 'delete_pin' }, '"pin_id" is required'],
  ])('refuses %j', async (args, message) => {
    const result = await adminHandler(args);
    expect(result.isError).toBe(true);
    expect(text(result)).toContain(message);
    for (const call of Object.values(api)) expect(call).not.toHaveBeenCalled();
  });

  it('creates a project', async () => {
    const project = { project_id: 'proj_api1', name: 'API Project' };
    api.createProject.mockResolvedValue(project);
    const result = await adminHandler({ action: 'create_project', name: 'API Project' });
    expect(api.createProject).toHaveBeenCalledWith({ name: 'API Project' });
    expect(JSON.parse(text(result))).toEqual(project);
  });

  it('forwards a pinned Commit and the parent ref verbatim', async () => {
    const input = {
      project_id: 'proj_test1',
      name: 'historical-fork',
      parent_branch: 'main',
      head_commit_hash: 'sha256:historical',
      description: 'Start from a historical Commit',
    };
    api.createBranch.mockResolvedValue({ ...input, branch_id: 'branch_api' });
    const result = await adminHandler({ action: 'create_branch', ...input });
    expect(api.createBranch).toHaveBeenCalledWith(input);
    expect(JSON.parse(text(result))).toMatchObject({ branch_id: 'branch_api' });
  });

  it.each(['conversation', 'conversation_turn', 'import'])('creates a %s pin', async (type) => {
    const input = { type, ref_id: 'ref_abc' };
    api.createPin.mockResolvedValue({ id: 'pin_1', ...input });
    const result = await adminHandler({ action: 'create_pin', project_id: 'p', ...input });
    expect(result.isError).toBeUndefined();
    expect(api.createPin).toHaveBeenCalledWith('p', input);
  });

  it('deletes a pin', async () => {
    api.deletePin.mockResolvedValue({ deleted: true });
    const result = await adminHandler({ action: 'delete_pin', pin_id: 'pin_1' });
    expect(api.deletePin).toHaveBeenCalledWith('pin_1');
    expect(JSON.parse(text(result))).toEqual({ deleted: true });
  });
});
