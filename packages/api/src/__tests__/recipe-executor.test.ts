import { type AnyDB, getRun, insertProject, insertRun, updateRun } from '@t3x-dev/storage';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { executeRecipe } from '../lib/recipe-executor';
import { setupTestDB, testData } from './setup';

type Steps = Parameters<typeof executeRecipe>[0]['steps'];
type Deps = Parameters<typeof executeRecipe>[2];

const hook: Steps[number] = {
  action: 'send_webhook',
  config: { url: 'https://example.com/hook' },
};

function execute(steps: Steps, deps: Deps = {}, projectId = 'proj_1') {
  return executeRecipe(
    { id: 'recipe_1', name: 'Test Recipe', steps },
    { projectId, event: 'merge.completed', payload: { hash: 'abc' } },
    deps
  );
}

describe('Recipe Executor', () => {
  it('sends the event with its recipe and project', async () => {
    const webhookDispatch = vi.fn().mockResolvedValue(undefined);
    expect(await execute([hook], { webhookDispatch })).toEqual([
      { action: 'send_webhook', success: true },
    ]);
    expect(webhookDispatch).toHaveBeenCalledWith('https://example.com/hook', {
      recipe_id: 'recipe_1',
      recipe_name: 'Test Recipe',
      event: 'merge.completed',
      project_id: 'proj_1',
      hash: 'abc',
    });
  });

  it('records a failed step and continues with the next one', async () => {
    const webhookDispatch = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network failure'))
      .mockResolvedValueOnce(undefined);
    expect(await execute([hook, hook], { webhookDispatch })).toEqual([
      { action: 'send_webhook', success: false, error: 'Network failure' },
      { action: 'send_webhook', success: true },
    ]);
  });

  it('refuses retired and unknown steps without a request', async () => {
    const request = vi.spyOn(globalThis, 'fetch');
    const results = await execute([
      { action: 'run_eval', config: { leaf_id: 'leaf_abc' } },
      { action: 'auto_commit_draft', config: { draft_id: 'draft_xyz' } },
      { action: 'unknown_action' as 'send_webhook', config: {} },
    ]);
    expect(results.map(({ success }) => success)).toEqual([false, false, false]);
    expect(results.map(({ error }) => error)).toEqual([
      expect.stringContaining('retired'),
      expect.stringContaining('retired'),
      'Unknown action',
    ]);
    expect(request).not.toHaveBeenCalled();
    request.mockRestore();
  });

  describe('export_report', () => {
    let db: AnyDB;
    let cleanup: () => Promise<void>;
    let own: string;
    const report = (run_id?: string): Steps => [
      { action: 'export_report', config: run_id ? { run_id } : {} },
    ];

    beforeAll(async () => {
      const setup = await setupTestDB();
      db = setup.db;
      cleanup = setup.cleanup;
      own = (await insertProject(db, testData.project({ name: 'Own' }))).projectId;
      const other = (await insertProject(db, testData.project({ name: 'Other' }))).projectId;
      await insertRun(db, { run_id: 'run_own', project_id: own, status: 'completed' });
      await insertRun(db, { run_id: 'run_other', project_id: other, status: 'completed' });
      await insertRun(db, { run_id: 'run_none', project_id: null, status: 'completed' });
    });
    afterAll(() => cleanup());

    it('marks a run of its own project and keeps what a person wrote', async () => {
      await updateRun(db, 'run_own', { description: 'My notes', tags: ['mine'] });
      const [result] = await execute(report('run_own'), { db }, own);
      expect(result).toMatchObject({
        success: true,
        data: { report: { run_id: 'run_own', project_id: own, status: 'completed' } },
      });
      await execute(report('run_own'), { db }, own);
      expect(await getRun(db, 'run_own')).toMatchObject({
        description: 'My notes',
        tags: ['mine', 'recipe:recipe_1', 'exported'],
      });
    });

    it.each([
      'run_other',
      'run_none',
      'run_missing',
    ])('finds no run %s in its project and changes nothing', async (id) => {
      const before = await getRun(db, id);
      expect(await execute(report(id), { db }, own)).toEqual([
        { action: 'export_report', success: false, error: `Run not found in this project: ${id}` },
      ]);
      expect(await getRun(db, id)).toEqual(before);
    });

    it('needs a run id', async () => {
      expect(await execute(report(), { db }, own)).toEqual([
        { action: 'export_report', success: false, error: 'Missing run_id in step config' },
      ]);
    });
  });
});
